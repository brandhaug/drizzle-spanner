import { mkdir, rm, writeFile } from 'node:fs/promises'
import { randomUUID } from 'node:crypto'
import { join } from 'node:path'
import { afterAll, beforeAll, describe, expect, it } from 'bun:test'
import { generate, migrate, pull, push } from '../../src/index.js'
import { loadSchemaExports } from '../../src/loader.js'
import { serializeSchema } from '../../src/serializer.js'
import { type KitEmulatorHarness } from './harness.js'
import { startKitEmulator } from './harness.js'

// Fixture modules must live inside the repo so their `drizzle-spanner`
// import resolves through the repo's tsconfig paths / workspace link.
const TMP_ROOT = join(import.meta.dirname, '.tmp')

const SCHEMA_V1 = `
import { sql } from 'drizzle-orm/sql';
import {
  check,
  index,
  int64,
  interleaveInParent,
  primaryKey,
  spannerTable,
  string,
  timestamp,
} from 'drizzle-spanner';

export const singers = spannerTable('singers', {
  id: string('id', { length: 36 }).notNull().defaultGenerateUuid().primaryKey(),
  name: string('name', { length: 'max' }).notNull(),
  updatedAt: timestamp('updated_at', { allowCommitTimestamp: true }),
});

export const albums = spannerTable(
  'albums',
  {
    id: string('id', { length: 36 }).notNull(),
    albumId: string('album_id', { length: 36 }).notNull(),
    title: string('title', { length: 1024 }),
    plays: int64('plays'),
  },
  (t) => [
    primaryKey({ columns: [t.id, t.albumId] }),
    interleaveInParent(singers, { onDelete: 'cascade' }),
    index('idx_albums_title').on(t.title).nullFiltered().storing(t.plays),
    check('positive_plays', sql\`plays >= 0\`),
  ],
);
`

const SCHEMA_V2 = `${SCHEMA_V1}
export const venues = spannerTable('venues', {
  id: string('id', { length: 36 }).notNull().defaultGenerateUuid().primaryKey(),
  name: string('name', { length: 'max' }).notNull(),
  capacity: int64('capacity'),
});
`

let harness: KitEmulatorHarness
let workDir: string

beforeAll(async () => {
  harness = await startKitEmulator()
  workDir = join(TMP_ROOT, randomUUID().slice(0, 8))
  await mkdir(workDir, { recursive: true })
}, 180_000)

afterAll(async () => {
  await harness?.cleanup()
  await rm(workDir, { recursive: true, force: true })
})

describe('generate -> migrate', () => {
  it('applies a two-step migration sequence and is idempotent', async () => {
    const out = join(workDir, 'migrations')
    const schemaV1 = join(workDir, 'schema-v1.ts')
    await writeFile(schemaV1, SCHEMA_V1)

    const first = await generate(
      { schema: [schemaV1], out },
      { name: 'init', now: new Date('2026-07-30T10:00:00Z') }
    )
    expect(first.folder).not.toBeNull()

    const { config } = await harness.createDatabase('kit-migrate')
    const applied = await migrate({ out, database: config })
    expect(applied.applied).toEqual(['20260730100000_init'])

    // Evolve: a new table on top of the first migration.
    const schemaV2 = join(workDir, 'schema-v2.ts')
    await writeFile(schemaV2, SCHEMA_V2)
    const second = await generate(
      { schema: [schemaV2], out },
      { name: 'evolve', now: new Date('2026-07-30T11:00:00Z') }
    )
    expect(
      second.statements.some((statement) => statement.includes('CREATE TABLE `venues`'))
    ).toBe(true)

    const appliedSecond = await migrate({ out, database: config })
    expect(appliedSecond.applied).toEqual(['20260730110000_evolve'])

    // Idempotency: a re-run applies nothing.
    const third = await migrate({ out, database: config })
    expect(third.applied).toEqual([])
  })

  it('round-trips pull: pull -> generate produces an empty diff', async () => {
    const { config } = await harness.createDatabase('kit-pull')
    const out = join(workDir, 'pull-setup')
    const schemaV1 = join(workDir, 'schema-pull.ts')
    await writeFile(schemaV1, SCHEMA_V1)
    await generate({ schema: [schemaV1], out }, { name: 'init' })
    await migrate({ out, database: config })

    const pulledOut = join(workDir, 'pulled')
    const result = await pull({ out: pulledOut, database: config })
    const emitted = serializeSchema(await loadSchemaExports([result.schemaFile]))
    expect(
      emitted.find(
        (entity) => entity.entityType === 'tables' && entity.name === 'albums'
      )
    ).toMatchObject({ interleave: { parent: 'singers', onDelete: 'cascade' } })
    expect(result.tables).toBe(2)

    const regenerate = await generate({ schema: [result.schemaFile], out: pulledOut })
    expect(regenerate.folder).toBeNull()
    expect(regenerate.statements).toEqual([])
  })

  it('pulls a table with a full-text search index, which the kit does not model', async () => {
    const { config, database } = await harness.createDatabase('kit-pull-search')
    const [operation] = await database.updateSchema([
      `CREATE TABLE documents (
        id STRING(36) NOT NULL,
        title STRING(MAX),
        title_tokens TOKENLIST AS (TOKENIZE_FULLTEXT(title)) HIDDEN
      ) PRIMARY KEY (id)`,
      'CREATE INDEX documents_by_title ON documents(title)',
      'CREATE SEARCH INDEX documents_search ON documents(title_tokens)'
    ])
    await operation.promise()

    const pulledOut = join(workDir, 'pulled-search')
    const result = await pull({ out: pulledOut, database: config })
    const indexes = serializeSchema(
      await loadSchemaExports([result.schemaFile])
    ).filter((entity) => entity.entityType === 'indexes')
    expect(indexes.map((entity) => entity.name)).toEqual(['documents_by_title'])
  })
})

describe('push', () => {
  it('prints the plan without applying, then applies with yes', async () => {
    const { config } = await harness.createDatabase('kit-push')
    const schemaV1 = join(workDir, 'schema-push.ts')
    await writeFile(schemaV1, SCHEMA_V1)

    const dryRun = await push({ schema: [schemaV1], database: config })
    expect(dryRun.applied).toBe(false)
    expect(
      dryRun.statements.some((statement) =>
        statement.includes('CREATE TABLE `singers`')
      )
    ).toBe(true)

    const applied = await push({ schema: [schemaV1], database: config }, { yes: true })
    expect(applied.applied).toBe(true)

    const noop = await push({ schema: [schemaV1], database: config }, { yes: true })
    expect(noop.statements).toEqual([])
    expect(noop.applied).toBe(false)
  })
})

const NAMED_SCHEMA = `
import {
  check, foreignKey, index, int64, interleaveInParent, primaryKey, sequence, spannerTable, string
} from 'drizzle-spanner';
import { sql } from 'drizzle-orm/sql';

export const plainItems = spannerTable('items', { id: int64('id').notNull().primaryKey() });
export const stock = sequence('inventory.stock');
export const items = spannerTable(
  'inventory.items',
  {
    id: int64('id').notNull().default(stock.nextValue()).primaryKey(),
    name: string('name', { length: 'max' }),
    plainId: int64('plain_id'),
  },
  (t) => [
    index('items_by_name').on(t.name).storing(t.plainId),
    check('named', sql\`name != ''\`),
    foreignKey({ name: 'fk_plain', columns: [t.plainId], foreignColumns: [plainItems.id] }),
  ],
);
export const parts = spannerTable(
  'inventory.parts',
  { id: int64('id').notNull(), part: int64('part').notNull() },
  (t) => [
    primaryKey({ columns: [t.id, t.part] }),
    interleaveInParent(items, { onDelete: 'cascade' }),
    foreignKey({ name: 'fk_item', columns: [t.part], foreignColumns: [items.id] }),
  ],
);
`

describe('named schemas', () => {
  it('generates, migrates, pulls and pushes them without a leftover diff', async () => {
    const { config } = await harness.createDatabase('kit-named')
    const out = join(workDir, 'named')
    const schema = [join(workDir, 'schema-named.ts')]
    await writeFile(schema[0]!, NAMED_SCHEMA)
    await generate({ schema, out }, { name: 'init' })
    await migrate({ out, database: config })
    const unchanged = await push({ schema, database: config })
    expect(unchanged.statements).toEqual([])

    const pulledOut = join(workDir, 'named-pulled')
    const result = await pull({
      out: pulledOut,
      database: config,
      schemaFilter: ['inventory']
    })
    expect(result.tables).toBe(3)
    const again = await generate({ schema: [result.schemaFile], out: pulledOut })
    expect(again.statements).toEqual([])
  })

  it('leaves a schema it was not given alone, and drops it when it was', async () => {
    const { config, database } = await harness.createDatabase('kit-foreign')
    const [operation] = await database.updateSchema([
      'CREATE SCHEMA `elsewhere`',
      'CREATE TABLE `elsewhere`.`kept` (`id` INT64) PRIMARY KEY (`id`)'
    ])
    await operation.promise()
    const schema = [join(workDir, 'schema-foreign.ts')]
    await writeFile(schema[0]!, 'export {}')

    const unlisted = await push({ schema, database: config })
    expect(unlisted.statements).toEqual([])
    const listed = { schema, database: config, schemaFilter: ['elsewhere'] }
    const plan = await push(listed, { yes: true })
    expect(plan.statements).toEqual([
      'DROP TABLE `elsewhere`.`kept`',
      'DROP SCHEMA `elsewhere`'
    ])
    const after = await push(listed)
    expect(after.statements).toEqual([])
  })
})
