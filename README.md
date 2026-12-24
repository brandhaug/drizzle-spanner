# drizzle-spanner

`drizzle-spanner` connects [Drizzle ORM v1 beta](https://orm.drizzle.team) to
[Google Cloud Spanner](https://cloud.google.com/spanner) using the GoogleSQL
dialect. It ships as two packages: `drizzle-spanner` (the ORM adapter) and
`drizzle-spanner-kit` (the migration CLI). The full design is in
[docs/spec/drizzle-spanner.md](docs/spec/drizzle-spanner.md).

<!-- prettier-ignore -->
> [!NOTE]
> This adapter targets Drizzle ORM v1 beta and is itself pre-release.

## Installation

Install the adapter next to `drizzle-orm` and the Spanner driver:

```bash
npm install drizzle-spanner drizzle-orm@1.0.0-rc.6 @google-cloud/spanner
```

`@google-cloud/spanner` is an optional peer dependency: the adapter takes the
driver's `Database` structurally and never imports the package itself, so
`drizzle.mock()` and pure SQL generation work without a driver install.

### Tested versions

CI runs the integration suite against each entry in this matrix. The
`drizzle-orm` peer range names exactly the prereleases listed here, because the
adapter needs private APIs that any prerelease can change. The driver range
starts at the oldest version listed.

<!-- tested-versions:start -->

| drizzle-orm  | @google-cloud/spanner | Runtimes              |
| ------------ | --------------------- | --------------------- |
| `1.0.0-rc.6` | `8.6.0`, `9.1.1`      | Node 22, Node 24, Bun |

<!-- tested-versions:end -->

This table and both packages' peer ranges are generated from
[`.github/tested-versions.json`](.github/tested-versions.json) by
`node scripts/sync-tested-versions.ts`; CI fails when they drift.

### Runtime support

| Runtime       | Status                                                                                      |
| ------------- | ------------------------------------------------------------------------------------------- |
| Node          | First-class. `engines` requires >= 22; CI tests the current LTS set.                        |
| Bun           | Supported; the integration suite runs under Bun in CI (gRPC over `node:http2`).             |
| Edge runtimes | **Unsupported.** `@google-cloud/spanner` requires gRPC, which edge runtimes do not provide. |

`drizzle-spanner-kit` needs Node >= 22.18 (it loads TypeScript config files
through the runtime's native TS support) or Bun.

## Quickstart

Define a schema, hand `drizzle()` the driver's `Database`, and query. Spanner
requires a primary key on every table and has no auto-increment; the
recommended default is a `STRING(36)` UUID key:

```ts
import { Spanner } from '@google-cloud/spanner'
import { drizzle, spannerTable, string, timestamp } from 'drizzle-spanner'

export const singers = spannerTable('singers', {
  id: string('id', { length: 36 }).primaryKey().defaultGenerateUuid(),
  name: string('name', { length: 'max' }).notNull(),
  updatedAt: timestamp('updated_at', { allowCommitTimestamp: true })
})

const spanner = new Spanner({ projectId: 'my-project' })
const database = spanner.instance('my-instance').database('my-database')
const db = drizzle(database)

const rows = await db.select().from(singers)
```

### Named schemas and timestamps

Use `schema.table` for a table in a named schema. Each part is quoted
separately. The default `timestamp()` maps to a JavaScript Date with millisecond
precision. Choose string mode for RFC 3339 values with up to nine fractional digits.

```ts
const samples = spannerTable('inventory.samples', {
  id: string('id', { length: 36 }).primaryKey(),
  observedAt: timestamp('observed_at', { mode: 'string' }).notNull()
})

await db.insert(samples).values({
  id: 'sample-1',
  observedAt: '2026-01-02T03:04:05.123456789Z'
})
```

Queries, buffered mutations, `sequence('inventory.stock')` and
drizzle-spanner-kit support named schemas. The kit creates a schema with its
first table or sequence and puts an index in the schema of its table.

### Primary keys

Spanner has no auto-increment, and monotonically increasing keys hotspot its
range-sharded storage. The adapter exposes three alternatives, in order of
preference:

1. **UUID string keys** — `string('id', { length: 36 }).primaryKey().defaultGenerateUuid()`.
   The default choice.
2. **Bit-reversed identity** — `int64('id').primaryKey().generatedAsIdentity()`.
3. **Sequences** — the `sequence()` helper, for keys shared across tables.

## Composing selects

Selects join tables and subqueries, take `groupBy` and `having`, combine with
set operators, and nest as subqueries:

```ts
import { aliasedTable, max } from 'drizzle-orm'
import { forceIndex, inUnnest, search } from 'drizzle-spanner'

// One ARRAY parameter instead of one parameter per id: the SQL text is the
// same for any list length, so Spanner reuses one cached plan.
const byId = db.select().from(singers).where(inUnnest(singers.id, ids))

// Reverse direction: test whether an ARRAY<T> column contains a scalar value.
const tagged = db.select().from(singers).where(inUnnest('rock', singers.tags))

// Force a secondary index (or pass '_BASE_TABLE'); composes with aliasedTable.
const hinted = aliasedTable(forceIndex(singers, 'idx_singers_name'), 's')
const byName = db.select().from(hinted).where(eq(hinted.name, 'Ada'))

// GoogleSQL has no bare UNION: union() is UNION DISTINCT, unionAll() is
// UNION ALL. orderBy/limit after a set operator apply to the combined rows.
const both = db
  .select({ id: singers.id })
  .from(singers)
  .unionAll(db.select({ id: retired.id }).from(retired))
  .orderBy(singers.id)

const latest = db
  .select({
    singerId: albums.singerId,
    released: max(albums.releasedAt).as('released')
  })
  .from(albums)
  .groupBy(albums.singerId)
  .as('latest')
const rows = await db.select().from(latest).where(eq(latest.singerId, id))

// innerJoin, leftJoin, rightJoin, fullJoin and crossJoin. Without named
// fields each row holds one object per table; a table the join can leave
// without a row reads as null and is typed `| null`.
const withAlbums = await db
  .select()
  .from(singers)
  .leftJoin(albums, eq(albums.singerId, singers.id))
// Array<{ singers: Singer; albums: Album | null }>
// The condition can also be a callback over the joined selection:
// .leftJoin(albums, (t) => eq(t.albums.singerId, t.singers.id))

// Full-text search over a TOKENLIST column.
const found = await db
  .select()
  .from(singers)
  .where(search(singers.nameTokens, 'ada OR grace'))
```

## Request options and cancellation

`withRequestOptions` sets Spanner's request tag, which names the statement in
query statistics, and its CPU priority. `withSignal` makes a read on the
database cancellable: aborting the signal cancels the gRPC stream and the
query rejects with the signal's reason. On multiplexed sessions, which
`@google-cloud/spanner` always uses from 9.1, a cancellable read is single-use
like any other read and takes every staleness bound. With pooled sessions it
runs on a read-only snapshot instead, which costs one BeginTransaction round
trip and takes an exact staleness or a read timestamp, not `maxStaleness` or
`minReadTimestamp`. Inside a transaction the driver may retry the whole callback, so `withSignal`
is not offered there.

Give cancellable reads a deadline, for example with
`AbortSignal.any([request.signal, AbortSignal.timeout(5_000)])`. Cancellable
streams cap consecutive retries without a new resume token at 10 (matching
`database.run`), and a deadline bounds total wall-clock wait as well.

```ts
const rows = await db
  .select()
  .from(singers)
  .where(inUnnest(singers.id, ids))
  .withRequestOptions({ requestTag: 'singer_page', priority: 'low' })
  .withSignal(AbortSignal.timeout(5_000))
```

## Interleaving and relational queries

Interleaving is physical layout; relations are query semantics. The adapter
derives nothing from one to the other, so the canonical parent-child setup
declares both — `interleaveInParent` in the table's extra config and the
relation through `defineRelations`:

Spanner matches the interleave prefix by column **name**: the child's
primary key must start with the parent's key columns under the same names,
so the parent key here is `singer_id`, not `id`. The types reject a child
that omits a parent key column, declares it with a different type, or puts
it in the wrong key position; `spannerTable` enforces the full rule at
definition time, including the key orders the types cannot read.

```ts
import { defineRelations } from 'drizzle-orm/relations'
import {
  index,
  interleaveInParent,
  primaryKey,
  spannerTable,
  string
} from 'drizzle-spanner'

const singers = spannerTable('singers', {
  singerId: string('singer_id', { length: 36 }).primaryKey().defaultGenerateUuid(),
  name: string('name', { length: 'max' }).notNull()
})

const albums = spannerTable(
  'albums',
  {
    singerId: string('singer_id', { length: 36 }).notNull(),
    albumId: string('album_id', { length: 36 }).notNull(),
    title: string('title', { length: 1024 })
  },
  (t) => [
    primaryKey({ columns: [t.singerId, t.albumId] }),
    interleaveInParent(singers, { onDelete: 'cascade' }),
    index('idx_albums_title').on(t.title).nullFiltered()
  ]
)

const relations = defineRelations({ singers, albums }, (r) => ({
  singers: {
    albums: r.many.albums()
  },
  albums: {
    singer: r.one.singers({
      from: r.albums.singerId,
      to: r.singers.singerId
    })
  }
}))

const db = drizzle(database, { relations })
const withAlbums = await db.query.singers.findMany({
  with: { albums: true }
})
```

Nested collections compile to correlated `ARRAY(SELECT AS STRUCT ...)`
subqueries — one round trip, and Spanner's most efficient read path for
interleaved children. They take the same `withRequestOptions`, `withSignal` and
`withStaleness` as a select.

## Transactions

`db.transaction` runs a read-write transaction through the driver's retry
loop. A resolved callback commits, including one that returns an error value
such as `Result.err(...)`. Throw inside the callback to roll back and translate
the exception back into a domain error outside the transaction.

```ts
await db.transaction(
  async (tx) => {
    const [singer] = await tx.select().from(singers).limit(1)
    await tx.update(singers).set({ name: 'Ada' })
  },
  { maxRetries: 3, timeout: 60_000 }
)
```

<!-- prettier-ignore -->
> [!WARNING]
> The transaction callback must be free of external side effects. Spanner
> aborts read-write transactions under contention and the driver re-executes
> the whole callback, possibly several times. Anything that isn't a query —
> sending an email, writing a file, incrementing an in-memory counter — runs
> once per attempt, not once per transaction.

### Read-only transactions and stale reads

Read-only transactions run on a snapshot and accept a staleness bound
(`strong`, `exactStaleness`, or `readTimestamp`):

```ts
await db.transaction(
  async (tx) => {
    return tx.select().from(singers)
  },
  { readOnly: true, staleness: { exactStaleness: '15s' } }
)
```

Single-use bounded reads support two additional bounds, `maxStaleness` and
`minReadTimestamp`, which Spanner accepts on single-use reads only:

```ts
const rows = await db.select().from(singers).withStaleness({ maxStaleness: '10s' })
```

### Buffered mutations

`{ mode: 'bufferedMutations' }` compiles inserts, updates, and deletes to
Spanner mutations buffered until commit — the cheapest write path for bulk
writes that don't read. Reads and `.returning()` throw typed errors in this
mode.

```ts
await db.transaction(
  async (tx) => {
    await tx.insert(events).values(batch)
  },
  { mode: 'bufferedMutations' }
)
```

### Caller-managed transactions and snapshots

When another layer already owns `database.runTransactionAsync` or
`database.getSnapshot`, bind a Drizzle scope to the open driver handle with
`db.withTransaction` or `db.withSnapshot`. Commit, rollback, and `snapshot.end()`
stay with the caller:

```ts
await database.runTransactionAsync(async (rawTx) => {
  const tx = db.withTransaction(rawTx)
  await tx.update(singers).set({ name: 'Ada' }).where(eq(singers.id, id))

  const mutations = db.withTransaction(rawTx, { mode: 'bufferedMutations' })
  await mutations.insert(events).values(batch)

  await rawTx.commit()
})

const [snapshot] = await database.getSnapshot({ exactStaleness: 15 })
try {
  const ro = db.withSnapshot(snapshot)
  await ro.select().from(singers)
} finally {
  snapshot.end()
}
```

### Counting, raw SQL, and a client-less database

The standard drizzle idioms ship with the runtime: `db.$count` is a
`COUNT(*)` convenience, `db.execute(sql)` is the raw-SQL escape hatch, and
`drizzle.mock()` builds a database with no driver at all — SQL generation
and tests need no `@google-cloud/spanner` install:

```ts
const total = await db.$count(singers, eq(singers.name, 'Ada'))
const rows = await db.execute(sql`SELECT 1 AS one`)

const mockDb = drizzle.mock()
const { sql: text, params } = mockDb.select().from(singers).toSQL()
```

Raw SQL takes the same request options as the builders, and a raw read takes a
signal and a staleness bound. Raw DML refuses both: it could commit after the
abort, and it always runs at the current timestamp.

```ts
const page = await db
  .execute<Array<{ id: string }>>(sql`SELECT id FROM singers`)
  .withRequestOptions({ requestTag: 'singer_ids' })
  .withSignal(AbortSignal.timeout(5_000))
```

## Upsert

Spanner has no `ON CONFLICT`. `.orUpdate()` and `.orIgnore()` compile to
GoogleSQL's `INSERT OR UPDATE` / `INSERT OR IGNORE`, and `.returning()`
composes with both:

```ts
await db.insert(singers).values({ id, name: 'Ada' }).orUpdate().returning()
```

<!-- prettier-ignore -->
> [!IMPORTANT]
> On conflict, `INSERT OR UPDATE` replaces every column listed in the
> statement with the inserted value. There is no `onConflictDoUpdate`-style
> clause: you cannot update a different column set than you insert, and you
> cannot compute the update from the existing row (`SET x = x + 1`). See
> [ADR 0002](docs/adr/0002-upsert-via-insert-or-update.md).

## Migrations

`drizzle-spanner-kit` provides `generate`, `migrate`, `pull`, and `push`.
Configure it with a `drizzle-spanner.config.ts`:

```ts
import { defineConfig } from 'drizzle-spanner-kit'

export default defineConfig({
  schema: './src/schema.ts',
  out: './drizzle',
  database: {
    project: 'my-project',
    instance: 'my-instance',
    database: 'my-database'
  }
})
```

Generate a migration from your schema changes, then apply it:

```bash
npx drizzle-spanner-kit generate
npx drizzle-spanner-kit migrate
```

Applications that migrate at startup use the runtime migrator instead of the
CLI:

```ts
import { migrate } from 'drizzle-spanner/migrator'

await migrate(db, { migrationsFolder: './drizzle' })
```

Applied migrations are recorded in a `drizzle_migrations` bookkeeping table
(UUID primary key and a sha256 hash per migration), so re-running is a no-op.

Spanner keeps the statements before one that fails. The migrator records them in
`drizzle_migration_progress`, so after you fix the data or edit the failed
statement, the next run continues from there. Several processes can migrate at
once: they share one schema operation per migration and wait for it. See
[ADR 0003](docs/adr/0003-resumable-migrations.md).

Two more commands round out the workflow: `pull` introspects an existing
database (`INFORMATION_SCHEMA` — tables, columns, interleaving, indexes,
sequences, foreign keys, check constraints) into schema files and a baseline
snapshot, and `push` diffs the schema against the live database directly —
useful against the emulator during development:

```bash
npx drizzle-spanner-kit pull
npx drizzle-spanner-kit push
```

When a schema diff requires DDL Spanner cannot express (a primary-key or
interleave change), `generate` refuses with a diagnostic that explains the
manual path — it never emits a silent `DROP` + `CREATE`. `push` shares the
differ, prints the full DDL plan, and asks for confirmation before applying.
The full diagnostics catalogue is in the
[kit README](packages/drizzle-spanner-kit/README.md).

## Local development

The Spanner emulator covers the integration test suite and the dev loop:

```bash
npm run emulator:up
npm run test:integration
```

See [docs/emulator.md](docs/emulator.md) for the emulator's limits.

## Examples

Two runnable examples live in [examples/](examples/), verified against the
emulator in CI: [basic-crud](examples/basic-crud/) (schema, `migrate`, CRUD,
a read-write transaction) and [interleaved-rqb](examples/interleaved-rqb/)
(interleaved singers/albums, relational queries, buffered mutations, a stale
read, schema applied via `push`).

## References

- [Specification](docs/spec/drizzle-spanner.md)
- [ADR 0001 — UPDATE/DELETE without WHERE](docs/adr/0001-update-delete-without-where.md)
- [ADR 0002 — Upsert via INSERT OR UPDATE](docs/adr/0002-upsert-via-insert-or-update.md)
- [ADR 0003 — Resumable migrations](docs/adr/0003-resumable-migrations.md)
- [Drizzle discussion #2439 — Spanner support](https://github.com/drizzle-team/drizzle-orm/discussions/2439)
