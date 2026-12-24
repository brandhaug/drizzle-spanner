import { PassThrough } from 'node:stream'
import { setTimeout } from 'node:timers/promises'
import { GrpcStatus, SpannerInvalidArgumentError } from './errors.js'
import { type SpannerDriverRow, type SpannerSqlRequest } from './session.js'
import { type SpannerTimestampBounds } from './staleness.js'

/*
 * Every use of `@google-cloud/spanner` beyond its documented API lives in this
 * file: `sessionFactory_`, `queryOptions_`, `formattedName_`, `parent`,
 * `Snapshot.requestStream` and the raw long-running operation. CI runs the
 * integration suite on each driver version in `.github/tested-versions.json`,
 * so a driver release that moves one of them fails there.
 */

/**
 * Structural view of the parts of `@google-cloud/spanner` this adapter uses.
 * `drizzle()` takes the real `Database`; these types keep the runtime free of
 * a hard import so unit tests and `drizzle.mock()` need no driver install.
 */
export interface SpannerDriverTransaction {
  run(request: SpannerSqlRequest): Promise<[Array<SpannerDriverRow>, ...Array<unknown>]>
  commit(): Promise<unknown>
  rollback(): Promise<unknown>
  /** Mutation buffer used by the bufferedMutations transaction mode. */
  insert(table: string, rows: Array<Record<string, unknown>>): void
  update(table: string, rows: Array<Record<string, unknown>>): void
  upsert(table: string, rows: Array<Record<string, unknown>>): void
  deleteRows(table: string, keys: Array<Array<unknown>>): void
}

/** Options the driver's transaction runner accepts (`RunTransactionOptions`). */
export interface SpannerDriverRunTransactionOptions {
  timeout?: number
}

/** A read-only snapshot from `database.getSnapshot`. */
export interface SpannerDriverSnapshot {
  run(request: SpannerSqlRequest): Promise<[Array<SpannerDriverRow>, ...Array<unknown>]>
  /** Used for reads given a signal: destroying the stream cancels the gRPC call. */
  runStream(request: SpannerSqlRequest): SpannerDriverRowStream
  end(): void
}

/** The driver's row stream (`PartialResultStream`): async-iterable and destroyable. */
export interface SpannerDriverRowStream extends AsyncIterable<SpannerDriverRow> {
  destroy(error?: Error): unknown
  on(event: 'error', listener: (error: Error) => void): unknown
}

/** A driver session (`Session`). A snapshot made on it and never begun reads single-use. */
export interface SpannerDriverSession {
  snapshot(
    bounds?: SpannerTimestampBounds,
    queryOptions?: unknown
  ): SpannerDriverSnapshot
}

/** The driver's session source, `database.sessionFactory_` (driver 8 and later). */
export interface SpannerDriverSessionFactory {
  getSession(
    callback: (error: Error | null, session?: SpannerDriverSession | null) => void
  ): void
  /** True when `getSession` hands out the shared multiplexed session, which is never released. */
  isMultiplexedEnabled?(): boolean
}

export interface SpannerDriverDatabase {
  /** Database-level query options the driver sends with every read. */
  queryOptions_?: unknown
  sessionFactory_?: SpannerDriverSessionFactory
  run(
    request: SpannerSqlRequest,
    bounds?: SpannerTimestampBounds
  ): Promise<[Array<SpannerDriverRow>, ...Array<unknown>]>
  runTransactionAsync<T>(
    runFn: (transaction: SpannerDriverTransaction) => Promise<T>
  ): Promise<T>
  runTransactionAsync<T>(
    options: SpannerDriverRunTransactionOptions,
    runFn: (transaction: SpannerDriverTransaction) => Promise<T>
  ): Promise<T>
  getSnapshot(
    bounds?: SpannerTimestampBounds
  ): Promise<readonly [SpannerDriverSnapshot, ...Array<unknown>]>
}

/** Matches `@google-cloud/spanner`'s `Snapshot._run` default retry cap when no timeout is set. */
const MAX_STREAM_RESUMES = 10

interface DriverRequestStreamConfig {
  reqOpts?: { resumeToken?: Uint8Array | string }
}

interface DriverGrpcStream {
  on(event: 'error', listener: (error: Error) => void): unknown
}

function resumeTokenKey(rawToken: Uint8Array | string | undefined): string {
  if (typeof rawToken === 'string') {
    return rawToken
  }
  if (rawToken && rawToken.length > 0) {
    return Buffer.from(rawToken).toString('base64')
  }
  return ''
}

/**
 * `@google-cloud/spanner` 9.x bounds `Snapshot._run` (`database.run`) to 10
 * stream resumes without progress, whereas `partialResultStream` ignores
 * `maxResumeRetries` and retries transient or trailers-only stream errors
 * indefinitely. Cap consecutive attempts at the same resume token to match
 * `database.run`.
 */
function boundedRunStream(
  snapshot: SpannerDriverSnapshot,
  request: SpannerSqlRequest
): SpannerDriverRowStream {
  const internalSnapshot = snapshot as SpannerDriverSnapshot & {
    requestStream?: (config: DriverRequestStreamConfig) => DriverGrpcStream
  }
  const rawRequestStream = internalSnapshot.requestStream
  if (typeof rawRequestStream !== 'function') {
    return snapshot.runStream(request)
  }

  let attemptsAtToken = 0
  let lastToken = ''
  let lastError: Error | undefined

  internalSnapshot.requestStream = function wrappedRequestStream(
    config: DriverRequestStreamConfig
  ): DriverGrpcStream {
    const tokenKey = resumeTokenKey(config.reqOpts?.resumeToken)
    if (tokenKey !== '' && tokenKey !== lastToken) {
      lastToken = tokenKey
      attemptsAtToken = 0
    }
    attemptsAtToken += 1
    if (attemptsAtToken > MAX_STREAM_RESUMES + 1) {
      const terminal = lastError ?? new Error('Spanner stream retries exhausted')
      setImmediate(() => {
        resultStream.destroy(terminal)
      })
      return new PassThrough()
    }
    const stream = rawRequestStream.call(this, config)
    stream.on('error', (error: Error) => {
      lastError = error
    })
    return stream
  }

  const resultStream = snapshot.runStream(request)
  return resultStream
}

/**
 * A cancellable read. It streams from a driver snapshot because destroying a
 * snapshot's row stream cancels its gRPC call; the stream `database.runStream`
 * returns is a proxy whose destruction leaves the call running.
 */
export async function readCancellable(
  database: SpannerDriverDatabase,
  request: SpannerSqlRequest,
  staleness: SpannerTimestampBounds | undefined,
  signal: AbortSignal
): Promise<Array<SpannerDriverRow>> {
  const snapshot = await openCancellableSnapshot(database, staleness, signal)
  try {
    return await readStream(boundedRunStream(snapshot, request), signal)
  } finally {
    snapshot.end()
  }
}

/**
 * On a multiplexed session (always, from driver 9.1) the snapshot is never
 * begun, so the read is single-use, as `database.run` reads: no BeginTransaction
 * round trip, and every staleness bound applies. A pooled session would have to
 * go back to the driver's pool, which it does not expose, so without
 * multiplexing the read runs on `database.getSnapshot`: a read-only transaction
 * that costs one BeginTransaction and takes no single-use bound.
 */
async function openCancellableSnapshot(
  database: SpannerDriverDatabase,
  staleness: SpannerTimestampBounds | undefined,
  signal: AbortSignal
): Promise<SpannerDriverSnapshot> {
  const sessions = database.sessionFactory_
  if (sessions?.isMultiplexedEnabled?.()) {
    const session = await untilAborted(multiplexedSession(sessions), signal)
    return session.snapshot(staleness, database.queryOptions_)
  }
  if (
    staleness?.maxStaleness !== undefined ||
    staleness?.minReadTimestamp !== undefined
  ) {
    throw new SpannerInvalidArgumentError({
      message:
        'withSignal reads on a read-only snapshot unless the driver uses multiplexed sessions; a snapshot takes an exact staleness or a read timestamp, and maxStaleness and minReadTimestamp are single-use bounds'
    })
  }
  const opening = database.getSnapshot(staleness).then(([snapshot]) => snapshot)
  return untilAborted(opening, signal, (late) => late.end())
}

function multiplexedSession(
  sessions: SpannerDriverSessionFactory
): Promise<SpannerDriverSession> {
  const { promise, resolve, reject } = Promise.withResolvers<SpannerDriverSession>()
  sessions.getSession((error, session) => {
    if (error || !session) {
      reject(error ?? new Error('The driver returned no session'))
      return
    }
    resolve(session)
  })
  return promise
}

/**
 * `pending`, or the signal's reason as soon as it aborts. `release` disposes of
 * a value that arrives after the abort.
 */
async function untilAborted<T>(
  pending: Promise<T>,
  signal: AbortSignal,
  release?: (late: T) => void
): Promise<T> {
  const { promise: aborted, reject } = Promise.withResolvers<never>()
  const onAbort = (): void => {
    reject(signal.reason)
    pending.then(release).catch(() => undefined)
  }
  signal.addEventListener('abort', onAbort, { once: true })
  try {
    return await Promise.race([pending, aborted])
  } finally {
    signal.removeEventListener('abort', onAbort)
  }
}

/** Collects a row stream; aborting the signal destroys it. */
async function readStream(
  stream: SpannerDriverRowStream,
  signal: AbortSignal
): Promise<Array<SpannerDriverRow>> {
  // An error the stream emits before iteration attaches its own listener must not go unhandled.
  stream.on('error', () => undefined)
  const cancel = (): void => {
    stream.destroy(
      signal.reason instanceof Error ? signal.reason : new Error('aborted')
    )
  }
  if (signal.aborted) {
    cancel()
  }
  signal.addEventListener('abort', cancel, { once: true })
  try {
    return await Array.fromAsync(stream)
  } finally {
    signal.removeEventListener('abort', cancel)
  }
}

/** One `updateSchema` request; the operation ID makes starting it twice an error. */
export interface SpannerDdlRequest {
  statements: Array<string>
  operationId?: string
}

/** The part of the driver's `Database` that changes the schema. */
export interface SpannerDdlClient {
  updateSchema(
    statements: Array<string> | SpannerDdlRequest
  ): Promise<[{ promise(): Promise<unknown> }, ...Array<unknown>]>
}

/**
 * The driver's long-running operation. Its `metadata` property is null once the
 * operation fails, so progress is decoded from the raw response instead.
 */
interface DriverDdlOperation {
  name?: string | null
  promise(): Promise<unknown>
  latestResponse?: { done?: boolean | null; metadata?: { value?: unknown } | null }
  longrunningDescriptor?: {
    metadataDecoder?: (value: unknown) => {
      statements?: Array<string> | null
      commitTimestamps?: Array<unknown> | null
    }
  }
}

interface DriverDatabaseAdmin {
  checkUpdateDatabaseDdlProgress?(name: string): Promise<DriverDdlOperation>
}

interface DriverDatabaseInternals {
  formattedName_?: string
  parent?: { parent?: { getDatabaseAdminClient?(): DriverDatabaseAdmin } }
}

/** How a schema change ended. */
export interface SchemaChangeOutcome {
  /** The statements that took effect, in order; undefined when the driver does not say. */
  applied: Array<string> | undefined
  /** False when the operation never started or may still be running. */
  finished: boolean
  /** Why the change failed; absent when every statement took effect. */
  failure?: { cause: unknown }
}

const CONCURRENT_SCHEMA_CHANGE = /concurrent schema change/i
const SCHEMA_CHANGE_ATTEMPTS = 60
const SCHEMA_CHANGE_RETRY_MS = 250

function grpcCode(error: unknown): number | undefined {
  const code = (error as { code?: unknown } | null | undefined)?.code
  return typeof code === 'number' ? code : undefined
}

/** The operation with this resource name, or undefined when Spanner has none. */
async function findDdlOperation(
  client: SpannerDdlClient,
  name: string
): Promise<DriverDdlOperation | undefined> {
  const admin = (
    client as DriverDatabaseInternals
  ).parent?.parent?.getDatabaseAdminClient?.()
  if (!admin?.checkUpdateDatabaseDdlProgress) {
    return undefined
  }
  try {
    return await admin.checkUpdateDatabaseDdlProgress(name)
  } catch (error) {
    if (grpcCode(error) === GrpcStatus.NOT_FOUND) {
      return undefined
    }
    throw error
  }
}

/**
 * Starts the change, or joins the operation that already has this ID. The
 * emulator refuses a change while another runs, where Spanner queues it, so
 * that refusal is retried.
 */
async function startOrJoin(
  client: SpannerDdlClient,
  request: SpannerDdlRequest
): Promise<{ operation: DriverDdlOperation; joined: boolean }> {
  const { formattedName_: database } = client as DriverDatabaseInternals
  for (let attempt = 1; ; attempt += 1) {
    try {
      const [operation] = await client.updateSchema(
        request.operationId === undefined ? request.statements : request
      )
      return { operation, joined: false }
    } catch (error) {
      if (request.operationId !== undefined && database !== undefined) {
        const operation = await findDdlOperation(
          client,
          `${database}/operations/${request.operationId}`
        )
        if (operation) {
          return { operation, joined: true }
        }
      }
      const busy =
        error instanceof Error && CONCURRENT_SCHEMA_CHANGE.test(error.message)
      if (!busy || attempt === SCHEMA_CHANGE_ATTEMPTS) {
        throw error
      }
      await setTimeout(SCHEMA_CHANGE_RETRY_MS)
    }
  }
}

/** The operation's statements and how many of them took effect. */
function ddlProgress(
  operation: DriverDdlOperation
): { statements: Array<string>; applied: number } | undefined {
  const value = operation.latestResponse?.metadata?.value
  const decode = operation.longrunningDescriptor?.metadataDecoder
  if (value === undefined || value === null || !decode) {
    return undefined
  }
  const { statements, commitTimestamps } = decode(value)
  return { statements: statements ?? [], applied: commitTimestamps?.length ?? 0 }
}

/**
 * Runs DDL statements as one schema change and waits for it. Spanner applies
 * them in order and keeps the ones before a failure, so the outcome says which
 * took effect. With an operation ID, a second caller waits for the first
 * caller's change instead of starting another.
 */
export async function runSchemaChange(
  client: SpannerDdlClient,
  request: SpannerDdlRequest
): Promise<SchemaChangeOutcome> {
  let operation: DriverDdlOperation
  let joined: boolean
  try {
    ;({ operation, joined } = await startOrJoin(client, request))
  } catch (error) {
    return { applied: [], finished: false, failure: { cause: error } }
  }
  while (true) {
    try {
      await operation.promise()
      return {
        applied: joined ? ddlProgress(operation)?.statements : request.statements,
        finished: true
      }
    } catch (error) {
      const finished = operation.latestResponse?.done ?? false
      // The driver stops polling after its own deadline; a large backfill outlives it.
      if (!finished && grpcCode(error) === GrpcStatus.DEADLINE_EXCEEDED) {
        const running =
          operation.name && (await findDdlOperation(client, operation.name))
        if (running) {
          operation = running
          continue
        }
      }
      const progress = ddlProgress(operation)
      return {
        applied: progress?.statements.slice(0, progress.applied),
        finished,
        failure: { cause: error }
      }
    }
  }
}
