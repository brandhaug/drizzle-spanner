import { entityKind, is } from 'drizzle-orm/entity'
import { QueryPromise } from 'drizzle-orm/query-promise'
import { type Query, type SQLWrapper } from 'drizzle-orm/sql'
import { Param, SQL } from 'drizzle-orm/sql'
import { type SpannerDialect } from '../dialect.js'
import { type SelectedFieldsOrdered } from '../orm-internal.js'
import { orderSelectedFields } from '../orm-internal.js'
import { SpannerInvalidArgumentError } from '../errors.js'
import { type SpannerMutationSink } from '../mutations.js'
import {
  MUTATION_MODE_READ_MESSAGE,
  MUTATION_MODE_RETURNING_MESSAGE
} from '../mutations.js'
import {
  type SpannerPreparedQuery,
  type SpannerQueryMetadata,
  type SpannerRequestOptions,
  type SpannerRunOptions,
  type SpannerSession
} from '../session.js'
import { NO_CLIENT_MESSAGE } from '../session.js'
import { type SpannerColumns, type SpannerTable } from '../table.js'
import { TableColumns } from '../symbols.js'
import { type SpannerSelectedFields } from './select-fields.js'

/** Wraps plain values in `Param` bound to their table column; SQL passes through. */
export function mapRowToParams(
  columns: SpannerColumns,
  row: Record<string, unknown>
): Record<string, Param | SQL> {
  const mapped: Record<string, Param | SQL> = {}
  for (const [key, value] of Object.entries(row)) {
    if (value === undefined) {
      continue
    }
    mapped[key] = is(value, SQL) ? value : new Param(value, columns[key])
  }
  return mapped
}

/** How a statement runs besides its SQL. A set operation runs with its first select's. */
export interface SpannerRequestState extends SpannerRunOptions {
  /** Set by `withRequestOptions`. */
  requestOptions?: SpannerRequestOptions
}

/**
 * Everything that runs on the session: the builders, relational queries and raw
 * SQL. The request options live here, so every kind of statement sends them.
 */
export abstract class SpannerStatement<TResult>
  extends QueryPromise<TResult>
  implements SQLWrapper
{
  static override readonly [entityKind]: string = 'SpannerStatement'

  declare readonly _: { readonly dialect: 'spanner'; readonly result: TResult }

  constructor(
    protected readonly session: SpannerSession | undefined,
    protected readonly dialect: SpannerDialect,
    /** Undefined for raw SQL, whose kind the session reads from its text. */
    private readonly queryType: SpannerQueryMetadata['type'],
    protected requestState: SpannerRequestState = {}
  ) {
    super()
  }

  /**
   * Spanner request options for this statement: a `requestTag` that names it in
   * Spanner's query statistics, and the CPU scheduling `priority`.
   */
  withRequestOptions(options: SpannerRequestOptions): this {
    return this.setRequestState({ requestOptions: options })
  }

  protected setRequestState(state: SpannerRequestState): this {
    this.requestState = { ...this.requestState, ...state }
    return this
  }

  /** @internal */
  abstract getSQL(): SQL

  /** Compiles the statement and says how its rows map. */
  protected abstract prepareOn(
    session: SpannerSession,
    metadata: SpannerQueryMetadata
  ): SpannerPreparedQuery<TResult>

  toSQL(): Query {
    const { sql, params } = this.dialect.sqlToQuery(this.getSQL())
    return { sql, params }
  }

  /** @internal */
  _prepare(): SpannerPreparedQuery<TResult> {
    if (!this.session) {
      throw new Error(NO_CLIENT_MESSAGE)
    }
    return this.prepareOn(this.session, { type: this.queryType, ...this.requestState })
  }

  override execute(): Promise<TResult> {
    return this._prepare().execute()
  }
}

/** Shared shape of the four builders: a selection of columns, or a mutation. */
export abstract class SpannerQueryBase<TResult> extends SpannerStatement<TResult> {
  static override readonly [entityKind]: string = 'SpannerQueryBase'

  /** The selection rows map through; undefined for DML without `.returning()`. */
  protected abstract selection(): SelectedFieldsOrdered | undefined

  /** Maps rows of `fields` when the default mapping does not fit; a join's nullable tables need one. */
  protected rowsMapper(
    _fields: SelectedFieldsOrdered
  ): ((rows: Array<Array<unknown>>) => TResult) | undefined {
    return undefined
  }

  protected prepareOn(
    session: SpannerSession,
    metadata: SpannerQueryMetadata
  ): SpannerPreparedQuery<TResult> {
    const fields = this.selection()
    return session.prepareQuery<TResult>(
      this.dialect.sqlToQuery(this.getSQL()),
      fields,
      fields ? this.rowsMapper(fields) : () => undefined as TResult,
      metadata
    )
  }

  /**
   * Buffers this query as a Spanner mutation. The DML builders override it;
   * the default covers reads, which have no mutation form.
   */
  protected writeMutation(_sink: SpannerMutationSink): void {
    throw new SpannerInvalidArgumentError({ message: MUTATION_MODE_READ_MESSAGE })
  }

  override execute(): Promise<TResult> {
    const sink = this.session?.mutationSink
    if (sink) {
      this.writeMutation(sink)
      return Promise.resolve(undefined as TResult)
    }
    return super.execute()
  }
}

/** Config shape the three DML builders share; each adds its own value fields. */
export interface SpannerDmlConfig {
  table: SpannerTable
  returning?: SelectedFieldsOrdered
}

/**
 * Shared DML shape: `returning()` selection handling and the mutation-mode
 * `.returning()` guard live here; the builders keep only their typed
 * `returning()` overloads and their mutation compilation.
 */
export abstract class SpannerDmlBase<TResult> extends SpannerQueryBase<TResult> {
  static override readonly [entityKind]: string = 'SpannerDmlBase'

  protected abstract readonly config: SpannerDmlConfig

  /** Shared body of the builders' `returning()` overloads. */
  protected setReturning(
    fields: SpannerSelectedFields = this.config.table[TableColumns]
  ): this {
    this.config.returning = orderSelectedFields(fields)
    return this
  }

  protected selection(): SelectedFieldsOrdered | undefined {
    return this.config.returning
  }

  /** Runtime backstop for `.returning()` inside a bufferedMutations transaction. */
  protected assertNoReturningInMutation(): void {
    if (this.config.returning) {
      throw new SpannerInvalidArgumentError({
        message: MUTATION_MODE_RETURNING_MESSAGE
      })
    }
  }
}

/** DML that takes a WHERE clause: update and delete. */
export abstract class SpannerFilteredDmlBase<TResult> extends SpannerDmlBase<TResult> {
  static override readonly [entityKind]: string = 'SpannerFilteredDmlBase'

  protected abstract override readonly config: SpannerDmlConfig & { where?: SQL }

  where(where: SQL | undefined): this {
    this.config.where = where
    return this
  }
}
