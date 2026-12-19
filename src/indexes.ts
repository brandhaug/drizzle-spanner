import { entityKind, is } from 'drizzle-orm/entity'
import { SQL } from 'drizzle-orm/sql'
import { type SpannerColumn, type SpannerExtraConfigColumn } from './columns/common.js'
import { SpannerInvalidArgumentError } from './errors.js'
import { ForceIndex } from './symbols.js'
import { type AnySpannerTable, type SpannerTable } from './table.js'

export class IndexedColumn {
  static readonly [entityKind]: string = 'SpannerIndexedColumn'

  constructor(
    readonly name: string,
    readonly order: 'asc' | 'desc'
  ) {}
}

export interface IndexConfig {
  name: string
  columns: Array<IndexedColumn | SQL>
  unique: boolean
  nullFiltered: boolean
  storing: Array<SpannerColumn<any> | SpannerExtraConfigColumn>
}

export class IndexBuilderOn {
  static readonly [entityKind]: string = 'SpannerIndexBuilderOn'

  constructor(
    private readonly name: string,
    private readonly unique: boolean
  ) {}

  on(
    ...columns: [
      SpannerExtraConfigColumn | SQL,
      ...Array<SpannerExtraConfigColumn | SQL>
    ]
  ): IndexBuilder {
    return new IndexBuilder(
      this.name,
      columns.map((column) => {
        if (is(column, SQL)) {
          return column
        }
        return new IndexedColumn(column.name, column.indexConfig.order)
      }),
      this.unique
    )
  }
}

export class IndexBuilder {
  static readonly [entityKind]: string = 'SpannerIndexBuilder'

  /** @internal */
  readonly config: IndexConfig

  constructor(name: string, columns: Array<IndexedColumn | SQL>, unique: boolean) {
    this.config = { name, columns, unique, nullFiltered: false, storing: [] }
  }

  /** `NULL_FILTERED` — excludes rows with a NULL key part. */
  nullFiltered(): this {
    this.config.nullFiltered = true
    return this
  }

  /** `STORING (...)` — copies extra columns into the index to avoid base-table joins. */
  storing(
    ...columns: [
      SpannerColumn<any> | SpannerExtraConfigColumn,
      ...Array<SpannerColumn<any> | SpannerExtraConfigColumn>
    ]
  ): this {
    this.config.storing.push(...columns)
    return this
  }

  /** @internal */
  build(table: SpannerTable): Index {
    return new Index(this.config, table)
  }
}

export class Index {
  static readonly [entityKind]: string = 'SpannerIndex'

  readonly config: IndexConfig & { table: SpannerTable }

  constructor(config: IndexConfig, table: SpannerTable) {
    this.config = { ...config, table }
  }
}

/** `CREATE INDEX name ON ...` with Spanner extensions `.nullFiltered()` and `.storing(...)`. */
export function index(name: string): IndexBuilderOn {
  return new IndexBuilderOn(name, false)
}

/** `CREATE UNIQUE INDEX name ON ...`. */
export function uniqueIndex(name: string): IndexBuilderOn {
  return new IndexBuilderOn(name, true)
}

// Spanner index identifiers and the `_BASE_TABLE` directive.
const VALID_FORCE_INDEX = /^[A-Za-z_]\w*$/

/**
 * Attaches a Spanner `@{FORCE_INDEX=...}` table hint for `from()`, joins and
 * `$count()`. Pass `'_BASE_TABLE'` to disable secondary-index selection.
 * Composes in either order with `aliasedTable()`.
 */
export function forceIndex<TTable extends AnySpannerTable>(
  table: TTable,
  indexName: string
): TTable {
  if (!VALID_FORCE_INDEX.test(indexName)) {
    throw new SpannerInvalidArgumentError({
      message: `Invalid FORCE_INDEX name "${indexName}": expected a Spanner index identifier or "_BASE_TABLE"`
    })
  }
  return new Proxy(table, {
    get(target, prop) {
      if (prop === ForceIndex) {
        return indexName
      }
      return (target as Record<PropertyKey, unknown>)[prop]
    }
  })
}
