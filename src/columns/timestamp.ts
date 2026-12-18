import { type ColumnBuilderBaseConfig } from 'drizzle-orm/column-builder'
import { type ColumnBaseConfig } from 'drizzle-orm/column'
import { entityKind } from 'drizzle-orm/entity'
import { type SpannerTable } from '../table.js'
import { type SpannerTypeHint } from '../type-hints.js'
import { SpannerColumn, SpannerColumnBuilder } from './common.js'

export interface SpannerTimestampConfig {
  /** Use RFC 3339 strings to preserve fractional seconds beyond milliseconds. */
  mode?: 'date' | 'string'
  /** Declares `OPTIONS (allow_commit_timestamp = true)` in DDL; pairs with the `commitTimestamp()` sentinel. */
  allowCommitTimestamp?: boolean
}

export interface SpannerTimestampBuilderConfig extends ColumnBuilderBaseConfig<'object date'> {
  data: Date
  driverParam: string
}

export class SpannerTimestampBuilder extends SpannerColumnBuilder<
  SpannerTimestampBuilderConfig,
  { allowCommitTimestamp: boolean }
> {
  static override readonly [entityKind]: string = 'SpannerTimestampBuilder'

  constructor(
    name: string,
    config?: Pick<SpannerTimestampConfig, 'allowCommitTimestamp'>
  ) {
    super(name, 'object date', 'SpannerTimestamp')
    this.config.allowCommitTimestamp = config?.allowCommitTimestamp ?? false
  }

  /** @internal */
  build(table: SpannerTable): SpannerTimestamp {
    return new SpannerTimestamp(table, this.config)
  }
}

abstract class TimestampColumn<
  T extends 'object date' | 'string timestamp'
> extends SpannerColumn<ColumnBaseConfig<T>, { allowCommitTimestamp: boolean }> {
  get allowCommitTimestamp(): boolean {
    return this.config.allowCommitTimestamp
  }

  getSQLType(): string {
    return 'TIMESTAMP'
  }

  typeHint(): SpannerTypeHint {
    return 'timestamp'
  }
}

export class SpannerTimestamp extends TimestampColumn<'object date'> {
  static override readonly [entityKind]: string = 'SpannerTimestamp'

  override mapFromDriverValue = (value: unknown): Date | null => {
    if (value === null) {
      return null
    }
    // The driver decodes TIMESTAMP to PreciseDate (extends Date); re-wrap to
    // a plain Date so equality against user-constructed dates behaves.
    return value instanceof Date ? new Date(value.getTime()) : new Date(String(value))
  }

  override mapToDriverValue = (value: unknown): Date => {
    return value as Date
  }
}

export interface SpannerTimestampStringBuilderConfig extends ColumnBuilderBaseConfig<'string timestamp'> {
  data: string
  driverParam: string
}

export class SpannerTimestampStringBuilder extends SpannerColumnBuilder<
  SpannerTimestampStringBuilderConfig,
  { allowCommitTimestamp: boolean }
> {
  static override readonly [entityKind]: string = 'SpannerTimestampStringBuilder'

  constructor(
    name: string,
    config?: Pick<SpannerTimestampConfig, 'allowCommitTimestamp'>
  ) {
    super(name, 'string timestamp', 'SpannerTimestampString')
    this.config.allowCommitTimestamp = config?.allowCommitTimestamp ?? false
  }

  /** @internal */
  build(table: SpannerTable): SpannerTimestampString {
    return new SpannerTimestampString(table, this.config)
  }
}

export class SpannerTimestampString extends TimestampColumn<'string timestamp'> {
  static override readonly [entityKind]: string = 'SpannerTimestampString'

  override mapFromDriverValue = (value: unknown): string | null => {
    if (value === null) {
      return null
    }
    // PreciseDate overrides toISOString() to retain all nine fractional digits.
    return value instanceof Date ? value.toISOString() : String(value)
  }
}

/** TIMESTAMP decodes to a plain Date by default, or an RFC 3339 string. */
export function timestamp(
  name: string,
  config?: SpannerTimestampConfig & { mode?: 'date' }
): SpannerTimestampBuilder
export function timestamp(
  name: string,
  config: SpannerTimestampConfig & { mode: 'string' }
): SpannerTimestampStringBuilder
export function timestamp(
  name: string,
  config: SpannerTimestampConfig
): SpannerTimestampBuilder | SpannerTimestampStringBuilder
export function timestamp(
  name: string,
  config?: SpannerTimestampConfig
): SpannerTimestampBuilder | SpannerTimestampStringBuilder {
  return config?.mode === 'string'
    ? new SpannerTimestampStringBuilder(name, config)
    : new SpannerTimestampBuilder(name, config)
}
