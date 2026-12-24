# 0003: Migrations resume after a partial failure and share one operation

## Status

Accepted (2026-12-24).

## Context

Spanner applies the statements of one `updateSchema` call in order and does
not roll back. If the third of five fails, for example while a unique index
backfills over duplicate rows, the first two stay applied.

The migrator recorded a migration only once all of it had succeeded. After a
partial failure the next run started again at the first statement and failed
with `Duplicate column name`, and someone had to repair the database by hand.
Two processes that migrated at the same time, as applications that migrate at
startup do, both started every statement.

## Decision

A second table, `drizzle_migration_progress`, holds one row per migration that
has started and not completed: its folder name, the hashes of the statements
that took effect, and the ID of the schema operation to run next.

1. A run reads or creates the row in a read-write transaction, so concurrent
   runs read the same operation ID.
2. It starts the remaining statements under that ID. Spanner refuses a second
   operation with the same ID, and a run that is refused waits for the first
   one instead.
3. When the operation ends, the run adds the statements that took effect and
   sets a new operation ID. When none are left, one transaction inserts the
   `drizzle_migrations` row and deletes the progress row.

The operation ID is random and stored, not derived from the migration. Spanner
remembers finished operations for days, so a derived ID would match an old
operation after someone deletes a `drizzle_migrations` row to run a migration
again.

Applied statements are matched by hash. A statement that failed, or comes
after it, can be edited before the next run. If an applied statement changed,
the migrator refuses to continue.

## Consequences

- `drizzle_migrations` keeps its shape. Databases migrated by earlier versions
  need no change, and the progress table is created with the next pending
  migration.
- A migration that an earlier version left half applied has no progress row, so
  that one still needs repair by hand.
- An older version of the migrator ignores the progress table. Do not run one
  against the same database while a migration is in progress.
- Joining an operation needs `getDatabaseAdminClient` and the driver's raw
  operation. Both uses are in `src/spanner-driver.ts`.
