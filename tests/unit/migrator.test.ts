import { mkdir, mkdtemp, writeFile } from 'node:fs/promises'
import { createHash } from 'node:crypto'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { describe, expect, it } from 'bun:test'
import { drizzle, SpannerDdlError } from '../../src/index.js'
import { migrate } from '../../src/migrator.js'
import { type SpannerDriverRow, type SpannerSqlRequest } from '../../src/index.js'
import { type SpannerDdlRequest } from '../../src/migrator.js'
import { rejectionOf } from '../rejection.js'

// bun:test has no .rejects.toSatisfy(); assert the rejection with a predicate.
async function rejectsMatching<T>(
  promise: Promise<T>,
  predicate: (error: unknown) => boolean
): Promise<void> {
  const rejection = await rejectionOf(promise)
  if (!predicate(rejection)) {
    throw new Error(`rejected value did not match predicate: ${String(rejection)}`)
  }
}

const MIGRATION_1 =
  'CREATE TABLE `a` (\n  `id` STRING(36) NOT NULL\n) PRIMARY KEY (`id`);\n'
const MIGRATION_2 =
  'ALTER TABLE `a` ADD COLUMN `v` INT64;\n--> statement-breakpoint\n' +
  'CREATE INDEX `idx_a_v` ON `a` (`v`);\n'

async function writeMigrations(): Promise<string> {
  const out = await mkdtemp(join(tmpdir(), 'drizzle-spanner-migrator-'))
  await mkdir(join(out, '20260730100000_init'))
  await writeFile(join(out, '20260730100000_init', 'migration.sql'), MIGRATION_1)
  await mkdir(join(out, '20260730110000_evolve'))
  await writeFile(join(out, '20260730110000_evolve', 'migration.sql'), MIGRATION_2)
  return out
}

function hashOf(sql: string): string {
  return createHash('sha256').update(sql).digest('hex')
}

interface FakeOptions {
  appliedHashes?: Array<string>
  /** How the nth migration operation ends; a missing entry succeeds. */
  operations?: Array<FakeOperationResult>
}

interface FakeOperationResult {
  /** Statements that take effect before the operation fails. */
  failAfter?: number
  /** The driver gives up polling once before the operation completes. */
  pollingTimesOut?: boolean
}

interface FakeOperation {
  name: string
  latestResponse: { done: boolean; metadata: { value: unknown } }
  longrunningDescriptor: { metadataDecoder: (value: unknown) => never }
  promise(): Promise<void>
}

function rowOf(cells: Record<string, unknown>): SpannerDriverRow {
  return Object.entries(cells).map(([name, value]) => ({ name, value }))
}

/** A database that holds the migrator's two tables and scripted schema operations. */
function fakeDdlDatabase(options: FakeOptions = {}) {
  const batches: Array<Array<string>> = []
  const operations = new Map<string, FakeOperation>()
  const migrationHashes = [...(options.appliedHashes ?? [])]
  const progress = new Map<string, { operationId: string; applied: Array<string> }>()
  let tablesExist = options.appliedHashes !== undefined

  const run = async ({
    sql,
    params
  }: SpannerSqlRequest): Promise<[Array<SpannerDriverRow>]> => {
    if (sql.includes('INFORMATION_SCHEMA.TABLES')) {
      const names = ['drizzle_migrations', 'drizzle_migration_progress']
      return [tablesExist ? names.map((name) => rowOf({ TABLE_NAME: name })) : []]
    }
    if (sql.startsWith('SELECT `hash`')) {
      const hashes = migrationHashes.filter(
        (hash) => params.hash === undefined || params.hash === hash
      )
      return [hashes.map((hash) => rowOf({ hash }))]
    }
    const name = params.name as string
    if (sql.startsWith('SELECT `operation_id`')) {
      const row = progress.get(name)
      return [
        row ? [rowOf({ operation_id: row.operationId, applied: row.applied })] : []
      ]
    }
    if (sql.startsWith('INSERT INTO `drizzle_migration_progress`')) {
      progress.set(name, { operationId: params.operationId as string, applied: [] })
    } else if (sql.startsWith('UPDATE `drizzle_migration_progress`')) {
      const row = progress.get(name)
      if (row?.operationId === params.operationId) {
        progress.set(name, {
          operationId: params.next as string,
          applied: [...row!.applied, ...(params.applied as Array<string>)]
        })
      }
    } else if (sql.startsWith('INSERT INTO `drizzle_migrations`')) {
      migrationHashes.push(params.hash as string)
    } else if (sql.startsWith('DELETE FROM `drizzle_migration_progress`')) {
      progress.delete(name)
    } else {
      throw new Error(`unexpected statement: ${sql}`)
    }
    return [[]]
  }

  const startOperation = (
    { statements, operationId }: SpannerDdlRequest,
    { failAfter, pollingTimesOut }: FakeOperationResult
  ): FakeOperation => {
    const operation: FakeOperation = {
      name: `db/operations/${operationId}`,
      latestResponse: {
        done: !pollingTimesOut,
        metadata: {
          value: {
            statements,
            commitTimestamps: statements.slice(0, failAfter).map(() => 'ts')
          }
        }
      },
      longrunningDescriptor: { metadataDecoder: (value) => value as never },
      async promise() {
        if (!operation.latestResponse.done) {
          throw Object.assign(new Error('Total timeout exceeded'), { code: 4 })
        }
        if (failAfter !== undefined) {
          throw Object.assign(new Error('backfill failed'), { code: 9 })
        }
      }
    }
    operations.set(operation.name, operation)
    return operation
  }

  const database = {
    formattedName_: 'db',
    parent: {
      parent: {
        getDatabaseAdminClient: () => ({
          async checkUpdateDatabaseDdlProgress(name: string) {
            const operation = operations.get(name)
            if (!operation) {
              throw Object.assign(new Error('Operation not found'), { code: 5 })
            }
            operation.latestResponse.done = true
            return operation
          }
        })
      }
    },
    run,
    async runTransactionAsync<T>(
      runFn: (tx: { run: typeof run; commit(): Promise<void> }) => Promise<T>
    ): Promise<T> {
      return runFn({ run, async commit() {} })
    },
    async updateSchema(input: Array<string> | SpannerDdlRequest) {
      if (Array.isArray(input)) {
        tablesExist = true
        batches.push(input)
        return [{ async promise() {} }]
      }
      if (operations.has(`db/operations/${input.operationId}`)) {
        throw Object.assign(new Error('Operation already exists'), { code: 6 })
      }
      const result = options.operations?.[operations.size] ?? {}
      batches.push(input.statements)
      return [startOperation(input, result)]
    }
  }
  return { database, batches, operations, migrationHashes, progress }
}

const ADD_COLUMN = 'ALTER TABLE `a` ADD COLUMN `v` INT64'
const CREATE_INDEX = 'CREATE INDEX `idx_a_v` ON `a` (`v`)'

describe('migrate (runtime)', () => {
  it('creates its tables, applies each migration as one batch and records it', async () => {
    const out = await writeMigrations()
    const fake = fakeDdlDatabase()
    const result = await migrate(drizzle(fake.database as never), {
      migrationsFolder: out
    })

    expect(fake.batches[0]?.[0]).toContain(
      'CREATE TABLE IF NOT EXISTS `drizzle_migrations`'
    )
    expect(fake.batches[0]?.[1]).toContain(
      'CREATE TABLE IF NOT EXISTS `drizzle_migration_progress`'
    )
    expect(fake.batches.slice(1)).toEqual([
      ['CREATE TABLE `a` (\n  `id` STRING(36) NOT NULL\n) PRIMARY KEY (`id`)'],
      [ADD_COLUMN, CREATE_INDEX]
    ])
    expect(fake.migrationHashes).toEqual([hashOf(MIGRATION_1), hashOf(MIGRATION_2)])
    expect(fake.progress.size).toBe(0)
    expect(result.applied).toEqual(['20260730100000_init', '20260730110000_evolve'])
  })

  it('skips already-applied migrations by hash', async () => {
    const out = await writeMigrations()
    const fake = fakeDdlDatabase({ appliedHashes: [hashOf(MIGRATION_1)] })
    const result = await migrate(drizzle(fake.database as never), {
      migrationsFolder: out
    })
    expect(fake.batches).toEqual([[ADD_COLUMN, CREATE_INDEX]])
    expect(result.applied).toEqual(['20260730110000_evolve'])
  })

  it('applies nothing when every migration is recorded', async () => {
    const out = await writeMigrations()
    const fake = fakeDdlDatabase({
      appliedHashes: [hashOf(MIGRATION_1), hashOf(MIGRATION_2)]
    })
    const result = await migrate(drizzle(fake.database as never), {
      migrationsFolder: out
    })
    expect(fake.batches).toEqual([])
    expect(result.applied).toEqual([])
  })

  it('names the failed statement and runs only the rest next time', async () => {
    const out = await writeMigrations()
    const fake = fakeDdlDatabase({
      appliedHashes: [hashOf(MIGRATION_1)],
      operations: [{ failAfter: 1 }]
    })
    const db = drizzle(fake.database as never)
    await rejectsMatching(
      migrate(db, { migrationsFolder: out }),
      (error: unknown) =>
        error instanceof SpannerDdlError &&
        error.statementIndex === 1 &&
        /20260730110000_evolve.*index 1.*backfill failed/.test(error.message)
    )
    expect(fake.migrationHashes).toEqual([hashOf(MIGRATION_1)])

    const result = await migrate(db, { migrationsFolder: out })
    expect(fake.batches).toEqual([[ADD_COLUMN, CREATE_INDEX], [CREATE_INDEX]])
    expect(result.applied).toEqual(['20260730110000_evolve'])
  })

  it('keeps waiting when the driver stops polling a long backfill', async () => {
    const out = await writeMigrations()
    const fake = fakeDdlDatabase({
      appliedHashes: [hashOf(MIGRATION_1)],
      operations: [{ pollingTimesOut: true }]
    })
    const result = await migrate(drizzle(fake.database as never), {
      migrationsFolder: out
    })
    expect(fake.batches).toHaveLength(1)
    expect(result.applied).toEqual(['20260730110000_evolve'])
  })
})
