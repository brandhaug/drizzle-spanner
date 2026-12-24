import { entityKind } from 'drizzle-orm/entity'
import { type Query, type SQL } from 'drizzle-orm/sql'
import { type SpannerDialect } from '../dialect.js'
import {
  type SpannerPreparedQuery,
  type SpannerQueryMetadata,
  type SpannerRequestOptions,
  type SpannerSession
} from '../session.js'
import { type SpannerStaleness } from '../staleness.js'
import { toTimestampBounds } from '../staleness.js'
import { SpannerStatement } from './query-base.js'

/**
 * Raw SQL inside a transaction. It has no `withSignal` or `withStaleness`: the
 * driver may retry the whole callback, and the transaction sets the timestamp.
 */
export interface SpannerTransactionRaw<TResult> extends Promise<TResult> {
  withRequestOptions(options: SpannerRequestOptions): this
  toSQL(): Query
  execute(): Promise<TResult>
}

/**
 * `db.execute(sql)`, the raw-SQL escape hatch. Rows arrive as the driver's
 * `toJSON()` objects. On the database a raw INSERT, UPDATE or DELETE runs in
 * its own read-write transaction, like the DML builders.
 */
export class SpannerRaw<TResult> extends SpannerStatement<TResult> {
  static override readonly [entityKind]: string = 'SpannerRaw'

  constructor(
    private readonly query: SQL,
    session: SpannerSession,
    dialect: SpannerDialect
  ) {
    super(session, dialect, undefined)
  }

  /**
   * Cancels a raw read when the signal aborts; it rejects with the signal's
   * reason. Raw DML refuses a signal, because it could commit after the abort.
   */
  withSignal(signal: AbortSignal): this {
    return this.setRequestState({ signal })
  }

  /** Runs a raw read as a single-use bounded read. Raw DML refuses a staleness. */
  withStaleness(staleness: SpannerStaleness): this {
    return this.setRequestState({ staleness: toTimestampBounds(staleness) })
  }

  /** @internal */
  getSQL(): SQL {
    return this.query
  }

  protected prepareOn(
    session: SpannerSession,
    metadata: SpannerQueryMetadata
  ): SpannerPreparedQuery<TResult> {
    return session.prepareQuery<TResult>(
      this.dialect.sqlToQuery(this.query),
      undefined,
      undefined,
      metadata
    )
  }
}
