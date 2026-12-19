import { type ColumnBaseConfig } from 'drizzle-orm/column'
import { type ColumnType } from 'drizzle-orm/column-builder'
import { entityKind, is } from 'drizzle-orm/entity'
import { type DriverValueEncoder, Param, type SQL, sql } from 'drizzle-orm/sql'
import { SpannerArray, SpannerColumn } from './columns/common.js'
import { type SpannerTokenlist } from './columns/tokenlist.js'
import { SpannerInvalidArgumentError } from './errors.js'
import { type SpannerTypeHint, arrayTypeHint } from './type-hints.js'

/**
 * Binds an array of a column's values as one parameter: each element goes
 * through the column's encoder, and the parameter carries the column's
 * element type as an ARRAY type hint, so an empty array still binds.
 */
export class SpannerArrayParamEncoder implements DriverValueEncoder<
  Array<unknown>,
  Array<unknown>
> {
  static readonly [entityKind]: string = 'SpannerArrayParamEncoder'

  constructor(readonly column: SpannerColumn<any>) {}

  typeHint(): SpannerTypeHint {
    return arrayTypeHint(this.column.typeHint())
  }

  mapToDriverValue = (values: Array<unknown>): Array<unknown> =>
    values.map((value) => (value === null ? null : this.column.mapToDriverValue(value)))
}

type SpannerArrayElement<TColumn extends SpannerColumn<ColumnBaseConfig<'array'>>> =
  TColumn['_']['data'] extends ReadonlyArray<infer TElement>
    ? NonNullable<TElement>
    : never

/**
 * `left IN UNNEST(right)` in GoogleSQL:
 *
 * - `inUnnest(column, values)` compiles to `column IN UNNEST(@p)` with `values`
 *   bound as one `ARRAY` parameter, so the SQL text stays fixed for any list
 *   length and Spanner's 950-parameter cap does not apply.
 * - `inUnnest(value, arrayColumn)` compiles to `@p IN UNNEST(arrayColumn)` with
 *   `value` bound and type-hinted through the array column's element definition.
 */
export function inUnnest<
  TColumn extends SpannerColumn<ColumnBaseConfig<Exclude<ColumnType, 'array'>>>
>(column: TColumn, values: ReadonlyArray<TColumn['_']['data']>): SQL<boolean>
export function inUnnest<TColumn extends SpannerColumn<ColumnBaseConfig<'array'>>>(
  value: SpannerArrayElement<TColumn>,
  column: TColumn
): SQL<boolean>
export function inUnnest(first: unknown, second: unknown): SQL<boolean> {
  if (is(first, SpannerColumn)) {
    if (is(first, SpannerArray)) {
      throw new SpannerInvalidArgumentError({
        message:
          'inUnnest(column, values) takes a scalar column; to test whether an ARRAY column contains a value, pass inUnnest(value, arrayColumn)'
      })
    }
    const values = second as ReadonlyArray<unknown>
    return sql<boolean>`${first} in unnest(${new Param([...values], new SpannerArrayParamEncoder(first))})`
  }
  if (is(second, SpannerArray)) {
    return sql<boolean>`${new Param(first, second.baseColumn)} in unnest(${second})`
  }
  throw new SpannerInvalidArgumentError({
    message: 'inUnnest expects (scalarColumn, values) or (value, arrayColumn)'
  })
}

/** Spanner full-text search: `SEARCH(tokens, @query)` over a TOKENLIST column. */
export function search(tokens: SpannerTokenlist, query: string): SQL<boolean> {
  return sql<boolean>`search(${tokens}, ${query})`
}
