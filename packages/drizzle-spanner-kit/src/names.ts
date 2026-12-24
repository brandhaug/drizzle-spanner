/**
 * Snapshot entities name tables, indexes and sequences as Spanner does:
 * `samples` in the default schema and `inventory.samples` in a named one.
 * Spanner identifiers cannot contain a dot, so the form is unambiguous.
 * Constraint and column names are never qualified.
 */

/** The named schema of a qualified name, or undefined for the default schema. */
export function schemaOf(name: string): string | undefined {
  const dot = name.indexOf('.')
  return dot === -1 ? undefined : name.slice(0, dot)
}

/** The name without its schema. */
export function localName(name: string): string {
  return name.slice(name.indexOf('.') + 1)
}

/** `schema.name`, or the bare name in the default schema. */
export function qualify(schema: string | undefined, name: string): string {
  return schema ? `${schema}.${name}` : name
}
