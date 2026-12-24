import { createHash, randomUUID } from 'node:crypto'
import { type MigrationConfig, type MigrationMeta } from 'drizzle-orm/migrator'
import { type AnyRelations } from 'drizzle-orm/relations'
import { readMigrationFiles } from 'drizzle-orm/migrator'
import { type SpannerDatabase } from './db.js'
import { SpannerDdlError } from './errors.js'
import { type SpannerSqlRequest } from './session.js'
import { driverRowToObject } from './session.js'
import {
  type SchemaChangeOutcome,
  type SpannerDdlClient,
  type SpannerDriverDatabase,
  type SpannerDriverTransaction
} from './spanner-driver.js'
import { runSchemaChange } from './spanner-driver.js'

export type { SpannerDdlClient, SpannerDdlRequest } from './spanner-driver.js'

export interface SpannerMigrationConfig {
  migrationsFolder: string
}

export interface SpannerMigrationResult {
  /** Folder names applied by this run, in order. */
  applied: Array<string>
}

/** The driver's `Database` with its DDL method, which `migrate` needs. */
export interface SpannerDriverDatabaseWithDdl
  extends SpannerDriverDatabase, SpannerDdlClient {}

/**
 * One row per completed migration. Spanner table names cannot start with an
 * underscore, so drizzle-kit's `__drizzle_migrations` name is not usable.
 */
const MIGRATIONS_TABLE = 'drizzle_migrations'

/** One row per migration that has started and not completed (ADR 0003). */
const PROGRESS_TABLE = 'drizzle_migration_progress'

/** The tables the migrator owns; the kit leaves them out of introspection. */
export const MIGRATOR_TABLES: ReadonlyArray<string> = [MIGRATIONS_TABLE, PROGRESS_TABLE]

const CREATE_MIGRATOR_TABLES = [
  `CREATE TABLE IF NOT EXISTS \`${MIGRATIONS_TABLE}\` (\n` +
    '  `id` STRING(36) NOT NULL DEFAULT (GENERATE_UUID()),\n' +
    '  `hash` STRING(64) NOT NULL,\n' +
    '  `name` STRING(MAX),\n' +
    '  `created_at` INT64 NOT NULL\n' +
    ') PRIMARY KEY (`id`)',
  `CREATE TABLE IF NOT EXISTS \`${PROGRESS_TABLE}\` (\n` +
    '  `name` STRING(1024) NOT NULL,\n' +
    '  `operation_id` STRING(64) NOT NULL,\n' +
    '  `applied` ARRAY<STRING(64)> NOT NULL\n' +
    ') PRIMARY KEY (`name`)'
]

/** A migration that has started: the operation to run or join next, and what is done. */
interface MigrationProgress {
  operationId: string
  /** Hashes of the statements that took effect, in file order. */
  applied: Array<string>
}

/** readMigrationFiles keeps raw chunk text; updateSchema wants bare statements. */
function toStatements(sqlChunks: Array<string>): Array<string> {
  return sqlChunks
    .map((chunk) => chunk.trim().replace(/;$/, ''))
    .filter((chunk) => chunk.length > 0)
}

function hashStatement(statement: string): string {
  return createHash('sha256').update(statement.trim()).digest('hex')
}

/** Spanner operation IDs match `[a-z][a-z0-9_]*`. */
function newOperationId(): string {
  return `drizzle_${randomUUID().replaceAll('-', '_')}`
}

function request(
  sql: string,
  params: Record<string, unknown> = {},
  types: Record<string, unknown> = {}
): SpannerSqlRequest {
  return { sql, params, types }
}

type ReadClient = Pick<SpannerDriverTransaction, 'run'>

async function readRows(
  client: ReadClient,
  query: SpannerSqlRequest
): Promise<Array<Record<string, unknown>>> {
  const [rows] = await client.run(query)
  return rows.map(driverRowToObject)
}

async function readColumn(
  client: ReadClient,
  sql: string,
  column: string
): Promise<Array<string>> {
  const rows = await readRows(client, request(sql))
  return rows.map((row) => String(row[column]))
}

function ddlError(
  messageContext: string,
  { failure, finished }: SchemaChangeOutcome,
  failed?: { index: number; statement: string | undefined }
): SpannerDdlError {
  const cause = failure?.cause
  const at =
    finished && failed?.statement !== undefined
      ? `; failed statement (index ${failed.index}): ${failed.statement}`
      : ''
  const reason = cause instanceof Error ? `: ${cause.message}` : ''
  return new SpannerDdlError({
    message: `${messageContext}${at}${reason}`,
    code: (cause as { code?: number } | undefined)?.code,
    cause,
    statementIndex: at === '' ? undefined : failed?.index
  })
}

/**
 * Applies one batched `updateSchema` DDL operation. On failure it throws
 * `SpannerDdlError`, naming the statement that failed when Spanner had already
 * applied the ones before it.
 */
export async function applyDdlStatements(
  client: SpannerDdlClient,
  statements: Array<string>,
  messageContext: string
): Promise<void> {
  const outcome = await runSchemaChange(client, { statements })
  if (outcome.failure) {
    const index = outcome.applied?.length
    throw ddlError(
      messageContext,
      outcome,
      index === undefined ? undefined : { index, statement: statements[index] }
    )
  }
}

/** Runs `work` in a read-write transaction, which the driver retries on ABORTED. */
function inTransaction<T>(
  client: SpannerDriverDatabase,
  work: (transaction: SpannerDriverTransaction) => Promise<T>
): Promise<T> {
  return client.runTransactionAsync(async (transaction) => {
    const result = await work(transaction)
    await transaction.commit()
    return result
  })
}

async function isRecorded(client: ReadClient, hash: string): Promise<boolean> {
  const rows = await readRows(
    client,
    request(`SELECT \`hash\` FROM \`${MIGRATIONS_TABLE}\` WHERE \`hash\` = @hash`, {
      hash
    })
  )
  return rows.length > 0
}

async function readProgress(
  client: ReadClient,
  name: string
): Promise<MigrationProgress | undefined> {
  const [row] = await readRows(
    client,
    request(
      `SELECT \`operation_id\`, \`applied\` FROM \`${PROGRESS_TABLE}\` WHERE \`name\` = @name`,
      { name }
    )
  )
  return (
    row && {
      operationId: String(row['operation_id']),
      applied: (row['applied'] as Array<unknown>).map(String)
    }
  )
}

/**
 * The migration's progress, started now if no run has. Undefined once a run has
 * completed it. Every process that reaches this reads the same operation ID.
 */
function claim(
  client: SpannerDriverDatabase,
  migration: MigrationMeta
): Promise<MigrationProgress | undefined> {
  return inTransaction(client, async (transaction) => {
    if (await isRecorded(transaction, migration.hash)) {
      return
    }
    const existing = await readProgress(transaction, migration.name)
    if (existing) {
      return existing
    }
    const started: MigrationProgress = { operationId: newOperationId(), applied: [] }
    await transaction.run(
      request(
        `INSERT INTO \`${PROGRESS_TABLE}\` (\`name\`, \`operation_id\`, \`applied\`) VALUES (@name, @operationId, [])`,
        { name: migration.name, operationId: started.operationId }
      )
    )
    return started
  })
}

/** Adds an operation's applied statements, unless another process already has. */
function saveProgress(
  client: SpannerDriverDatabase,
  migration: MigrationMeta,
  operationId: string,
  applied: Array<string>
): Promise<void> {
  return inTransaction(client, async (transaction) => {
    await transaction.run(
      request(
        `UPDATE \`${PROGRESS_TABLE}\` SET \`applied\` = ARRAY_CONCAT(\`applied\`, @applied), \`operation_id\` = @next WHERE \`name\` = @name AND \`operation_id\` = @operationId`,
        {
          applied: applied.map(hashStatement),
          next: newOperationId(),
          name: migration.name,
          operationId
        },
        { applied: { type: 'array', child: 'string' } }
      )
    )
  })
}

/** Records the migration as complete; false when another process already had. */
function complete(
  client: SpannerDriverDatabase,
  migration: MigrationMeta
): Promise<boolean> {
  return inTransaction(client, async (transaction) => {
    if (await isRecorded(transaction, migration.hash)) {
      return false
    }
    await transaction.run(
      request(
        `INSERT INTO \`${MIGRATIONS_TABLE}\` (\`hash\`, \`name\`, \`created_at\`) VALUES (@hash, @name, @createdAt)`,
        {
          hash: migration.hash,
          name: migration.name,
          createdAt: String(migration.folderMillis)
        },
        { createdAt: 'int64' }
      )
    )
    await transaction.run(
      request(`DELETE FROM \`${PROGRESS_TABLE}\` WHERE \`name\` = @name`, {
        name: migration.name
      })
    )
    return true
  })
}

/** Refuses a file whose already applied statements changed since they ran. */
function assertAppliedUnchanged(
  migration: MigrationMeta,
  statements: Array<string>,
  applied: Array<string>
): void {
  const changed = applied.findIndex((hash, i) => {
    const statement = statements[i]
    return statement === undefined || hashStatement(statement) !== hash
  })
  if (changed !== -1) {
    throw new SpannerDdlError({
      message: `Migration ${migration.name} cannot continue: an earlier run failed after statement ${changed} was already applied, and that statement has changed since. Restore it and edit only statements from index ${applied.length} on`,
      statementIndex: changed
    })
  }
}

/**
 * Runs what is left of one migration and records it. Returns whether this
 * process recorded it, which is false when another one got there first.
 */
async function applyMigration(
  client: SpannerDriverDatabaseWithDdl,
  migration: MigrationMeta
): Promise<boolean> {
  const statements = toStatements(migration.sql)
  while (true) {
    const progress = await claim(client, migration)
    if (!progress) {
      return false
    }
    const { applied, operationId } = progress
    assertAppliedUnchanged(migration, statements, applied)
    if (applied.length === statements.length) {
      return complete(client, migration)
    }
    const outcome = await runSchemaChange(client, {
      statements: statements.slice(applied.length),
      operationId
    })
    // An operation that may still run keeps its ID, so the next run joins it.
    if (outcome.finished && outcome.applied) {
      await saveProgress(client, migration, operationId, outcome.applied)
    }
    if (outcome.failure || !outcome.applied) {
      const index = outcome.applied && applied.length + outcome.applied.length
      throw ddlError(
        `Migration ${migration.name} failed to apply`,
        outcome,
        index === undefined ? undefined : { index, statement: statements[index] }
      )
    }
  }
}

/**
 * Applies pending migrations from a drizzle-spanner-kit migrations folder. Each
 * migration's statements run through `updateSchema` as one batched long-running
 * operation, and its sha256 hash is recorded once every statement has taken
 * effect. Recorded migrations are skipped, so re-running is a no-op.
 *
 * Spanner keeps the statements before one that fails. The migrator records
 * those too, so the next run continues with the statement that failed. Several
 * processes may migrate at once: they share one operation per migration and
 * wait for it (ADR 0003).
 */
export async function migrate(
  db: SpannerDatabase<AnyRelations>,
  config: SpannerMigrationConfig
): Promise<SpannerMigrationResult> {
  const client = db.$client as SpannerDriverDatabaseWithDdl | undefined
  if (!client) {
    throw new Error(
      'migrate: the database has no client attached (drizzle.mock cannot migrate)'
    )
  }
  if (typeof client.updateSchema !== 'function') {
    throw new TypeError(
      'migrate: the attached client has no updateSchema (pass the driver Database)'
    )
  }
  const migrations = readMigrationFiles({
    migrationsFolder: config.migrationsFolder
  } satisfies MigrationConfig)

  const tables = await readColumn(
    client,
    `SELECT TABLE_NAME FROM INFORMATION_SCHEMA.TABLES WHERE TABLE_SCHEMA = '' AND TABLE_NAME IN ('${MIGRATIONS_TABLE}', '${PROGRESS_TABLE}')`,
    'TABLE_NAME'
  )
  const recorded = new Set(
    tables.includes(MIGRATIONS_TABLE)
      ? await readColumn(client, `SELECT \`hash\` FROM \`${MIGRATIONS_TABLE}\``, 'hash')
      : []
  )
  const pending = migrations.filter((migration) => !recorded.has(migration.hash))
  if (pending.length > 0 && tables.length < MIGRATOR_TABLES.length) {
    await applyDdlStatements(
      client,
      CREATE_MIGRATOR_TABLES,
      'Could not create the migration tables'
    )
  }

  const applied: Array<string> = []
  for (const migration of pending) {
    if (await applyMigration(client, migration)) {
      applied.push(migration.name)
    }
  }
  return { applied }
}
