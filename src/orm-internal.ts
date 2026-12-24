import { type Column } from 'drizzle-orm/column'
import { type DriverValueEncoder } from 'drizzle-orm/sql'
import { SQL } from 'drizzle-orm/sql'
import * as utils from 'drizzle-orm/utils'

/**
 * drizzle-orm exports these helpers at runtime but strips them from the
 * published .d.ts as @internal. Re-export them with the types the runtime
 * actually implements (verified in the dialect-internals research and spike).
 */

interface SelectedFieldsOrderedItem {
  path: Array<string>
  field: Column<any> | SQL | SQL.Aliased
  fieldType: 'Column' | 'SQL' | 'SQL.Aliased' | 'Subquery'
}

export type SelectedFieldsOrdered = Array<SelectedFieldsOrderedItem>

type SelectedFields = Record<string, unknown>

interface InternalUtils {
  // Arrow-property signatures, not method signatures: these are plain
  // utility functions re-exported unbound (drizzle-orm's utils are
  // `this`-less), and the method syntax would trip unbound-method on the
  // re-export below.
  orderSelectedFields: (
    fields: SelectedFields,
    pathPrefix?: Array<string>
  ) => SelectedFieldsOrdered
  /** The selection paths of nullable joined tables, which read as null when all their columns are. */
  resolveNullableObjectPaths: (
    columns: SelectedFieldsOrdered,
    joinsNotNullableMap: Record<string, boolean> | undefined
  ) => Array<string> | undefined
  makeDefaultQueryMapper: <TResult>(
    columns: SelectedFieldsOrdered,
    nullableObjectPaths: Array<string> | undefined
  ) => (rows: Array<Array<unknown>>) => Array<TResult>
}

const internal = utils as unknown as InternalUtils

export const orderSelectedFields = internal.orderSelectedFields
export const makeDefaultQueryMapper = internal.makeDefaultQueryMapper
export const resolveNullableObjectPaths = internal.resolveNullableObjectPaths

type CollectBoundValue = (
  this: SQL,
  value: unknown,
  encoder: DriverValueEncoder<unknown, unknown>,
  ...rest: Array<unknown>
) => void

/**
 * drizzle-orm's private per-value hook: `collectSQL` calls it on the root SQL
 * with the encoder of every bound parameter right before `escapeParam`. It is
 * not part of the published types; `tests/unit/sql-compiler.test.ts` guards it
 * across drizzle-orm updates.
 */
export const collectBoundValue = (
  SQL.prototype as unknown as { collectBoundValue?: CollectBoundValue }
).collectBoundValue
