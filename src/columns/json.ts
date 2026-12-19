import { type ColumnBuilderBaseConfig } from 'drizzle-orm/column-builder'
import { type ColumnBaseConfig } from 'drizzle-orm/column'
import { entityKind } from 'drizzle-orm/entity'
import { type SpannerTable } from '../table.js'
import { type SpannerTypeHint } from '../type-hints.js'
import { SpannerColumn, SpannerColumnBuilder } from './common.js'

export interface SpannerJsonBuilderConfig extends ColumnBuilderBaseConfig<'object json'> {
  data: unknown
  driverParam: string
}

export class SpannerJsonBuilder extends SpannerColumnBuilder<SpannerJsonBuilderConfig> {
  static override readonly [entityKind]: string = 'SpannerJsonBuilder'

  constructor(name: string) {
    super(name, 'object json', 'SpannerJson')
  }

  /** @internal */
  build(table: SpannerTable): SpannerJson {
    return new SpannerJson(table, this.config)
  }
}

export class SpannerJson extends SpannerColumn<ColumnBaseConfig<'object json'>> {
  static override readonly [entityKind]: string = 'SpannerJson'

  getSQLType(): string {
    return 'JSON'
  }

  typeHint(): SpannerTypeHint {
    return 'json'
  }

  // The driver decodes JSON cells itself, so a stored JSON string arrives as a JS string.
  override mapFromDriverValue = (value: unknown): unknown => value

  // The driver sends a JS string as JSON text, so a bare string must be encoded to stay a JSON string.
  override mapToDriverValue = (value: unknown): unknown =>
    value === null ? null : JSON.stringify(value)
}

/** `JSON`. Refine the value type with `.$type<T>()`. */
export function json(name: string): SpannerJsonBuilder {
  return new SpannerJsonBuilder(name)
}
