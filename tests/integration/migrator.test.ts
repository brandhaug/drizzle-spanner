import { mkdir, mkdtemp, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'bun:test'
import { SpannerDdlError } from '../../src/index.js'
import { applyDdlStatements, migrate } from '../../src/migrator.js'
import { rejectionOf } from '../rejection.js'
import { type EmulatorHarness } from './harness.js'
import { startEmulator } from './harness.js'

const BREAKPOINT = '\n--> statement-breakpoint\n'
const SETUP = 'CREATE TABLE `t` (`id` INT64, `v` INT64) PRIMARY KEY (`id`);'
const ADD_W = 'ALTER TABLE `t` ADD COLUMN `w` INT64;'
// Two rows share a value, so Spanner accepts the batch and fails while it backfills this index.
const UNIQUE_V = 'CREATE UNIQUE INDEX `t_v` ON `t` (`v`);'
const ADD_Z = 'ALTER TABLE `t` ADD COLUMN `z` INT64;'

let harness: EmulatorHarness
let folder: string
const folders: Array<string> = []

async function writeMigration(name: string, statements: Array<string>): Promise<void> {
  await mkdir(join(folder, name), { recursive: true })
  await writeFile(join(folder, name, 'migration.sql'), statements.join(BREAKPOINT))
}

async function columnsOfT(): Promise<Array<string>> {
  const [rows] = await harness.database.run({
    sql: "SELECT COLUMN_NAME FROM INFORMATION_SCHEMA.COLUMNS WHERE TABLE_SCHEMA = '' AND TABLE_NAME = 't' ORDER BY ORDINAL_POSITION",
    json: true
  })
  return (rows as Array<{ COLUMN_NAME: string }>).map((row) => row.COLUMN_NAME)
}

async function recordedNames(): Promise<Array<string>> {
  const [rows] = await harness.database.run({
    sql: 'SELECT `name` FROM `drizzle_migrations` ORDER BY `name`',
    json: true
  })
  return (rows as Array<{ name: string }>).map((row) => row.name)
}

async function progressRows(): Promise<Array<unknown>> {
  const [rows] = await harness.database.run({
    sql: 'SELECT * FROM `drizzle_migration_progress`',
    json: true
  })
  return rows as Array<unknown>
}

/** Applies the setup migration, then a second one whose index backfill fails after `w` is added. */
async function failPartially(): Promise<unknown> {
  await writeMigration('20260101000000_setup', [SETUP])
  await migrate(harness.db, { migrationsFolder: folder })
  await harness.database.table('t').insert([
    { id: 1, v: 1 },
    { id: 2, v: 1 }
  ])
  await writeMigration('20260102000000_evolve', [ADD_W, UNIQUE_V, ADD_Z])
  return rejectionOf(migrate(harness.db, { migrationsFolder: folder }))
}

describe('migrate on Spanner', () => {
  beforeAll(async () => {
    harness = await startEmulator([])
  }, 180_000)

  afterAll(async () => {
    await harness?.cleanup()
    await Promise.all(folders.map((path) => rm(path, { recursive: true, force: true })))
  })

  beforeEach(async () => {
    folder = await mkdtemp(join(tmpdir(), 'drizzle-spanner-migrate-'))
    folders.push(folder)
    const [tables] = await harness.database.run({
      sql: "SELECT TABLE_NAME FROM INFORMATION_SCHEMA.TABLES WHERE TABLE_SCHEMA = '' AND TABLE_TYPE = 'BASE TABLE'",
      json: true
    })
    const drops = (tables as Array<{ TABLE_NAME: string }>).flatMap(
      ({ TABLE_NAME: name }) =>
        name === 't'
          ? ['DROP INDEX IF EXISTS `t_v`', 'DROP TABLE `t`']
          : [`DROP TABLE \`${name}\``]
    )
    if (drops.length > 0) {
      const [operation] = await harness.database.updateSchema(drops)
      await operation.promise()
    }
  })

  it('names the statement that failed after earlier ones were applied', async () => {
    const error = await failPartially()
    expect(error).toBeInstanceOf(SpannerDdlError)
    expect((error as SpannerDdlError).statementIndex).toBe(1)
    expect((error as SpannerDdlError).message).toContain('t_v')
    expect(await columnsOfT()).toEqual(['id', 'v', 'w'])
    expect(await recordedNames()).toEqual(['20260101000000_setup'])
  })

  it('continues after the applied statements once the data is fixed', async () => {
    await failPartially()
    await harness.database.table('t').update({ id: 2, v: 2 })
    const result = await migrate(harness.db, { migrationsFolder: folder })
    expect(result.applied).toEqual(['20260102000000_evolve'])
    expect(await columnsOfT()).toEqual(['id', 'v', 'w', 'z'])
    expect(await progressRows()).toEqual([])
    const again = await migrate(harness.db, { migrationsFolder: folder })
    expect(again.applied).toEqual([])
  })

  it('continues when the statement that failed is edited', async () => {
    await failPartially()
    await writeMigration('20260102000000_evolve', [
      ADD_W,
      'CREATE INDEX `t_v` ON `t` (`v`);',
      ADD_Z
    ])
    const result = await migrate(harness.db, { migrationsFolder: folder })
    expect(result.applied).toEqual(['20260102000000_evolve'])
    expect(await columnsOfT()).toEqual(['id', 'v', 'w', 'z'])
  })

  it('refuses to continue when an applied statement was edited', async () => {
    await failPartially()
    await writeMigration('20260102000000_evolve', [
      'ALTER TABLE `t` ADD COLUMN `renamed` INT64;',
      ADD_Z
    ])
    const error = await rejectionOf(migrate(harness.db, { migrationsFolder: folder }))
    expect(error).toBeInstanceOf(SpannerDdlError)
    expect((error as SpannerDdlError).statementIndex).toBe(0)
    expect((error as SpannerDdlError).message).toContain('already applied')
    expect(await columnsOfT()).toEqual(['id', 'v', 'w'])
  })

  it('applies each migration once when several processes start together', async () => {
    await writeMigration('20260101000000_setup', [SETUP])
    await writeMigration('20260102000000_evolve', [ADD_W, ADD_Z])
    const results = await Promise.all(
      Array.from({ length: 4 }, () => migrate(harness.db, { migrationsFolder: folder }))
    )
    expect(results.flatMap((result) => result.applied).toSorted()).toEqual([
      '20260101000000_setup',
      '20260102000000_evolve'
    ])
    expect(await recordedNames()).toEqual([
      '20260101000000_setup',
      '20260102000000_evolve'
    ])
    expect(await columnsOfT()).toEqual(['id', 'v', 'w', 'z'])
  })

  it('takes over a schema change whose process died before recording it', async () => {
    await writeMigration('20260101000000_setup', [SETUP])
    await migrate(harness.db, { migrationsFolder: folder })
    await writeMigration('20260102000000_evolve', [ADD_W, ADD_Z])
    // What a process leaves behind when it stops between starting the change and recording it.
    await harness.database.runTransactionAsync(async (transaction) => {
      await transaction.runUpdate(
        "INSERT INTO `drizzle_migration_progress` (`name`, `operation_id`, `applied`) VALUES ('20260102000000_evolve', 'drizzle_died', [])"
      )
      await transaction.commit()
    })
    const [operation] = await harness.database.updateSchema({
      statements: [ADD_W, ADD_Z].map((statement) => statement.replace(/;$/, '')),
      operationId: 'drizzle_died'
    })
    await operation.promise()
    const result = await migrate(harness.db, { migrationsFolder: folder })
    expect(result.applied).toEqual(['20260102000000_evolve'])
    expect(await columnsOfT()).toEqual(['id', 'v', 'w', 'z'])
  })

  it('reports the failed statement of a push plan', async () => {
    await failPartially()
    const error = await rejectionOf(
      applyDdlStatements(
        harness.database,
        [
          'ALTER TABLE `t` ADD COLUMN `p` INT64',
          'CREATE UNIQUE INDEX `t_v` ON `t` (`v`)'
        ],
        'push failed'
      )
    )
    expect((error as SpannerDdlError).statementIndex).toBe(1)
  })
})
