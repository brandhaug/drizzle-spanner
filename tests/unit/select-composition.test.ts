import { describe, expect, it } from 'bun:test'
import { type ServerHttp2Stream, createServer } from 'node:http2'
import { once } from 'node:events'
import { PassThrough } from 'node:stream'
import { Spanner } from '@google-cloud/spanner'
import { aliasedTable } from 'drizzle-orm/alias'
import { desc, eq, isNotNull } from 'drizzle-orm/sql/expressions'
import { sql } from 'drizzle-orm/sql'
import {
  bool,
  drizzle,
  forceIndex,
  inUnnest,
  int64,
  search,
  SpannerInvalidArgumentError,
  spannerTable,
  string,
  timestamp,
  tokenlist
} from '../../src/index.js'
import {
  type SpannerDriverDatabase,
  type SpannerDriverRow,
  type SpannerSqlRequest
} from '../../src/index.js'
import { rejectionOf } from '../rejection.js'

const current = spannerTable('current_entities', {
  id: string('id', { length: 'max' }).primaryKey(),
  isStale: bool('is_stale'),
  syncedAt: timestamp('synced_at'),
  tokens: tokenlist('tokens')
})

const legacy = spannerTable('legacy_entities', {
  id: string('id', { length: 'max' }).primaryKey(),
  isStale: bool('is_stale'),
  syncedAt: timestamp('synced_at'),
  tokens: tokenlist('tokens')
})

const db = drizzle.mock()

describe('grouping', () => {
  it('renders group by and having after where', () => {
    const query = db
      .select({ id: current.id, latest: sql<Date>`max(${current.syncedAt})` })
      .from(current)
      .where(isNotNull(current.syncedAt))
      .groupBy(current.id)
      .having(sql`count(*) > ${1}`)
      .toSQL()
    expect(query.sql).toBe(
      'select `current_entities`.`id`, max(`current_entities`.`synced_at`) from `current_entities` where (`current_entities`.`synced_at` is not null) group by `current_entities`.`id` having count(*) > @p0'
    )
    expect(query.params).toEqual([1])
  })
})

describe('set operations', () => {
  const copies = (table: typeof current | typeof legacy, rank: number) =>
    db
      .select({
        id: table.id,
        isStale: table.isStale,
        rank: sql<number>`${sql.raw(String(rank))}`.as('rank')
      })
      .from(table)
      .where(eq(table.id, 'E1'))

  it('names ALL or DISTINCT and orders the combined rows by output column', () => {
    const query = copies(current, 0)
      .unionAll(copies(legacy, 1))
      .orderBy(current.id, sql`rank`, desc(current.isStale))
      .limit(10)
      .toSQL()
    expect(query.sql).toBe(
      '(select `current_entities`.`id`, `current_entities`.`is_stale`, 0 as `rank` from `current_entities` where `current_entities`.`id` = @p0)' +
        ' union all ' +
        '(select `legacy_entities`.`id`, `legacy_entities`.`is_stale`, 1 as `rank` from `legacy_entities` where `legacy_entities`.`id` = @p1)' +
        ' order by `id`, rank, `is_stale` desc limit @p2'
    )
    expect(query.params).toEqual(['E1', 'E1', 10])
  })

  it('renders bare union as UNION DISTINCT, which GoogleSQL requires', () => {
    const query = copies(current, 0)
      .union(copies(legacy, 1))
      .union(copies(legacy, 2))
      .toSQL()
    expect(query.sql).toMatch(
      /^\(select [^)]*\) union distinct \(select [^)]*\) union distinct \(select [^)]*\)$/
    )
  })

  it('parenthesises the rows so far when the set operator changes, as GoogleSQL requires', () => {
    const query = copies(current, 0)
      .unionAll(copies(legacy, 1))
      .except(copies(legacy, 2))
      .toSQL()
    expect(query.sql).toMatch(
      /^\(\(select [^)]*\) union all \(select [^)]*\)\) except distinct \(select [^)]*\)$/
    )
  })

  it('leaves a set operation unchanged when another is chained onto it', () => {
    const both = copies(current, 0).unionAll(copies(legacy, 1))
    const fewer = both.except(copies(legacy, 2))
    expect(both.toSQL().sql).not.toContain('except')
    expect(fewer.toSQL().sql).toContain(') except distinct (')
  })

  it('names the output column of a column nested in an ORDER BY expression', () => {
    const query = copies(current, 0)
      .unionAll(copies(legacy, 1))
      .orderBy(desc(sql`lower(${current.id})`))
      .toSQL()
    expect(query.sql).toEndWith(' order by lower(`id`) desc')
  })
})

describe('subqueries', () => {
  it('selects from an aliased select, qualified by the alias', () => {
    const copies = db
      .select({ id: current.id, latest: sql<Date>`${current.syncedAt}`.as('latest') })
      .from(current)
      .as('copies')
    const query = db.select().from(copies).where(eq(copies.id, 'E1')).toSQL()
    expect(query.sql).toBe(
      'select `copies`.`id`, `copies`.`latest` from (select `current_entities`.`id`, `current_entities`.`synced_at` as `latest` from `current_entities`) `copies` where `copies`.`id` = @p0'
    )
  })
})

describe('Spanner expressions', () => {
  it('binds inUnnest values as one ARRAY parameter typed by the column', () => {
    const query = db.dialect.sqlToQuery(
      db
        .select({ id: current.id })
        .from(current)
        .where(inUnnest(current.id, ['a', 'b']))
        .getSQL()
    )
    expect(query.sql).toBe(
      'select `current_entities`.`id` from `current_entities` where `current_entities`.`id` in unnest(@p0)'
    )
    expect(query.params).toEqual([['a', 'b']])
    expect(query.typings).toEqual(['array:string'])
    expect(query.paramColumns).toEqual(['id'])
  })

  it('keeps the same SQL text for any number of values', () => {
    const text = (ids: Array<string>) =>
      db
        .select({ id: current.id })
        .from(current)
        .where(inUnnest(current.id, ids))
        .toSQL().sql
    expect(text([])).toBe(text(['a', 'b', 'c']))
  })

  it('renders SEARCH over a tokenlist column', () => {
    const query = db
      .select({ id: current.id })
      .from(current)
      .where(search(current.tokens, 'a OR b'))
      .toSQL()
    expect(query.sql).toBe(
      'select `current_entities`.`id` from `current_entities` where search(`current_entities`.`tokens`, @p0)'
    )
    expect(query.params).toEqual(['a OR b'])
  })

  it('binds a scalar value against an ARRAY column in inUnnest(value, arrayColumn)', () => {
    type TeamId = string & { readonly __brand: 'TeamId' }
    const messages = spannerTable('in_app_messages', {
      id: string('id', { length: 36 }).primaryKey(),
      targetTeams: string('target_team_ids', { length: 'max' }).$type<TeamId>().array(),
      milestones: int64('milestones', { mode: 'bigint' }).array()
    })
    const teamId = 'team-1' as TeamId
    const teamQuery = db.dialect.sqlToQuery(
      db
        .select({ id: messages.id })
        .from(messages)
        .where(inUnnest(teamId, messages.targetTeams))
        .getSQL()
    )
    expect(teamQuery.sql).toBe(
      'select `in_app_messages`.`id` from `in_app_messages` where @p0 in unnest(`in_app_messages`.`target_team_ids`)'
    )
    expect(teamQuery.params).toEqual(['team-1'])
    expect(teamQuery.typings).toEqual(['string'])
    expect(teamQuery.paramColumns).toEqual(['target_team_ids'])

    const bigintQuery = db.dialect.sqlToQuery(
      db
        .select({ id: messages.id })
        .from(messages)
        .where(inUnnest(9_007_199_254_740_993n, messages.milestones))
        .getSQL()
    )
    expect(bigintQuery.params).toEqual(['9007199254740993'])
    expect(bigintQuery.typings).toEqual(['int64'])
  })
})

describe('table aliases and forceIndex hints', () => {
  const authUsers = spannerTable('auth.users', {
    id: string('id', { length: 36 }).primaryKey(),
    managerId: string('manager_id', { length: 36 })
  })

  it('renders aliasedTable in from, self-joins and $count, including named schemas', () => {
    const u = aliasedTable(authUsers, 'u')
    expect(db.select().from(u).toSQL().sql).toBe(
      'select `u`.`id`, `u`.`manager_id` from `auth`.`users` as `u`'
    )

    const manager = aliasedTable(authUsers, 'manager')
    expect(
      db
        .select({ userId: authUsers.id, managerId: manager.id })
        .from(authUsers)
        .leftJoin(manager, eq(manager.id, authUsers.managerId))
        .toSQL().sql
    ).toBe(
      'select `users`.`id`, `manager`.`id` from `auth`.`users` left join `auth`.`users` as `manager` on `manager`.`id` = `users`.`manager_id`'
    )

    expect(db.dialect.buildCountQuery(u, eq(u.id, 'u1'))).toBeDefined()
    expect(
      db.dialect.sqlToQuery(db.dialect.buildCountQuery(u, eq(u.id, 'u1'))).sql
    ).toBe('select count(*) as `count` from `auth`.`users` as `u` where `u`.`id` = @p0')
  })

  it('renders @{FORCE_INDEX=...} and _BASE_TABLE, composing in either order with aliasedTable', () => {
    expect(
      db
        .select({ id: current.id })
        .from(forceIndex(current, 'idx_current_synced'))
        .toSQL().sql
    ).toBe(
      'select `current_entities`.`id` from `current_entities`@{FORCE_INDEX=idx_current_synced}'
    )

    expect(
      db.select({ id: authUsers.id }).from(forceIndex(authUsers, '_BASE_TABLE')).toSQL()
        .sql
    ).toBe('select `users`.`id` from `auth`.`users`@{FORCE_INDEX=_BASE_TABLE}')

    const hintThenAlias = aliasedTable(forceIndex(authUsers, 'idx_users_mgr'), 'm1')
    const aliasThenHint = forceIndex(aliasedTable(authUsers, 'm2'), 'idx_users_mgr')
    expect(db.select({ id: hintThenAlias.id }).from(hintThenAlias).toSQL().sql).toBe(
      'select `m1`.`id` from `auth`.`users`@{FORCE_INDEX=idx_users_mgr} as `m1`'
    )
    expect(
      db
        .select({ id: authUsers.id, m2Id: aliasThenHint.id })
        .from(authUsers)
        .innerJoin(aliasThenHint, eq(aliasThenHint.id, authUsers.managerId))
        .toSQL().sql
    ).toBe(
      'select `users`.`id`, `m2`.`id` from `auth`.`users` inner join `auth`.`users`@{FORCE_INDEX=idx_users_mgr} as `m2` on `m2`.`id` = `users`.`manager_id`'
    )
  })

  it('rejects malformed forceIndex names', () => {
    for (const bad of ['', ' ', '1idx', 'idx-name', 'idx`drop', 'idx;drop']) {
      expect(() => forceIndex(current, bad)).toThrow(SpannerInvalidArgumentError)
    }
  })
})

function row(id: string): SpannerDriverRow {
  return [{ name: 'id', value: id }]
}

const QUERY_OPTIONS = { optimizerVersion: '7' }

/**
 * A driver database. With `sessions: 'multiplexed'` it has the session factory
 * of a driver whose sessions are multiplexed (9.1 and later always are);
 * `'pooled'` has a factory whose sessions come from a pool; `'none'` has no
 * factory, like driver 7.
 */
function fakeDatabase({
  sessions = 'multiplexed'
}: { sessions?: 'multiplexed' | 'pooled' | 'none' } = {}) {
  const requests: Array<SpannerSqlRequest> = []
  const streams: Array<PassThrough> = []
  const snapshots = { opened: 0, ended: 0, begun: 0 }
  const singleUseOptions: Array<{ bounds: unknown; queryOptions: unknown }> = []
  let sessionsRequested = 0
  let sessionError: Error | undefined
  let sessionGate: Promise<unknown> = Promise.resolve()
  const snapshot = () => ({
    async run(): Promise<never> {
      throw new Error('not used')
    },
    runStream(request: SpannerSqlRequest) {
      requests.push(request)
      const stream = new PassThrough({ objectMode: true })
      streams.push(stream)
      return stream
    },
    end() {
      snapshots.ended += 1
    }
  })
  const database: SpannerDriverDatabase = {
    queryOptions_: QUERY_OPTIONS,
    async run(request) {
      requests.push(request)
      return [[row('ran')]]
    },
    async runTransactionAsync() {
      throw new Error('not used')
    },
    async getSnapshot() {
      snapshots.opened += 1
      snapshots.begun += 1
      return [snapshot()] as const
    }
  }
  if (sessions !== 'none') {
    database.sessionFactory_ = {
      isMultiplexedEnabled: () => sessions === 'multiplexed',
      getSession(callback) {
        sessionsRequested += 1
        const deliver = async (): Promise<void> => {
          await sessionGate
          if (sessionError) {
            callback(sessionError)
            return
          }
          callback(null, {
            snapshot(bounds, queryOptions) {
              snapshots.opened += 1
              singleUseOptions.push({ bounds, queryOptions })
              return snapshot()
            }
          })
        }
        void deliver()
      }
    }
  }
  return {
    database,
    requests,
    streams,
    snapshots,
    singleUseOptions,
    sessionsRequested: () => sessionsRequested,
    failSessions(error: Error) {
      sessionError = error
    },
    holdSessions(gate: Promise<unknown>) {
      sessionGate = gate
    }
  }
}

// Until the read has opened its snapshot and asked for the stream.
const streamOpened = () =>
  new Promise<void>((resolve) => {
    setImmediate(resolve)
  })

describe('request options and cancellation', () => {
  it('keeps the options and signal set on the select a set operation starts from', async () => {
    const fake = fakeDatabase()
    const read = drizzle(fake.database)
      .select({ id: current.id })
      .from(current)
      .withRequestOptions({ requestTag: 'entity_read' })
      .withSignal(new AbortController().signal)
      .unionAll(drizzle(fake.database).select({ id: legacy.id }).from(legacy))
      .execute()
    await streamOpened()
    fake.streams[0]!.end(row('streamed'))
    expect(await read).toEqual([{ id: 'streamed' }])
    expect(fake.requests[0]?.requestOptions).toEqual({ requestTag: 'entity_read' })
  })

  it('sends the request tag and priority with the request', async () => {
    const fake = fakeDatabase()
    await drizzle(fake.database)
      .select({ id: current.id })
      .from(current)
      .withRequestOptions({ requestTag: 'entity_read', priority: 'low' })
    expect(fake.requests[0]?.requestOptions).toEqual({
      requestTag: 'entity_read',
      priority: 'PRIORITY_LOW'
    })
  })
})

describe('cancellable reads on a multiplexed session', () => {
  it('stream single-use, with no BeginTransaction, and end the snapshot', async () => {
    const fake = fakeDatabase()
    const read = drizzle(fake.database)
      .select({ id: current.id })
      .from(current)
      .withSignal(new AbortController().signal)
      .execute()
    await streamOpened()
    fake.streams[0]!.end(row('streamed'))
    expect(await read).toEqual([{ id: 'streamed' }])
    expect(fake.snapshots).toEqual({ opened: 1, ended: 1, begun: 0 })
    expect(fake.singleUseOptions).toEqual([
      { bounds: undefined, queryOptions: QUERY_OPTIONS }
    ])
  })

  it('take the single-use bounds maxStaleness and minReadTimestamp', async () => {
    const fake = fakeDatabase()
    const read = drizzle(fake.database)
      .select({ id: current.id })
      .from(current)
      .withStaleness({ maxStaleness: '10s' })
      .withSignal(new AbortController().signal)
      .execute()
    await streamOpened()
    fake.streams[0]!.end()
    expect(await read).toEqual([])
    expect(fake.singleUseOptions[0]?.bounds).toEqual({ maxStaleness: 10_000 })
  })

  it('destroy the stream, end the snapshot and reject with the reason when the signal aborts', async () => {
    const fake = fakeDatabase()
    const controller = new AbortController()
    const read = drizzle(fake.database)
      .select({ id: current.id })
      .from(current)
      .withSignal(controller.signal)
      .execute()
    await streamOpened()
    const reason = new Error('client went away')
    controller.abort(reason)
    expect(await rejectionOf(read)).toBe(reason)
    expect(fake.streams[0]!.destroyed).toBe(true)
    expect(fake.snapshots).toEqual({ opened: 1, ended: 1, begun: 0 })
  })

  it('reject as soon as the signal aborts while the session is pending, and never run the query', async () => {
    const fake = fakeDatabase()
    const gate = Promise.withResolvers<undefined>()
    fake.holdSessions(gate.promise)
    const controller = new AbortController()
    const read = drizzle(fake.database)
      .select({ id: current.id })
      .from(current)
      .withSignal(controller.signal)
      .execute()
    await streamOpened()
    controller.abort(new Error('deadline'))
    expect(await rejectionOf(read)).toEqual(new Error('deadline'))
    gate.resolve(undefined)
    await streamOpened()
    expect(fake.requests).toHaveLength(0)
    expect(fake.snapshots.opened).toBe(0)
  })

  it('reject at once for a signal that already aborted, without asking for a session', async () => {
    const fake = fakeDatabase()
    const controller = new AbortController()
    controller.abort(new Error('gone'))
    const read = drizzle(fake.database)
      .select({ id: current.id })
      .from(current)
      .withSignal(controller.signal)
      .execute()
    expect(await rejectionOf(read)).toEqual(new Error('gone'))
    expect(fake.sessionsRequested()).toBe(0)
  })

  it('reject with the driver error when no session can be had', async () => {
    const fake = fakeDatabase()
    fake.failSessions(Object.assign(new Error('no session'), { code: 14 }))
    const read = drizzle(fake.database)
      .select({ id: current.id })
      .from(current)
      .withSignal(new AbortController().signal)
      .execute()
    const error = await rejectionOf(read)
    expect(error).toBeInstanceOf(Error)
    expect((error as Error).message).toContain('no session')
    expect(fake.snapshots.opened).toBe(0)
  })

  it('reject with the driver error and end the snapshot when the stream fails', async () => {
    const fake = fakeDatabase()
    const read = drizzle(fake.database)
      .select({ id: current.id })
      .from(current)
      .withSignal(new AbortController().signal)
      .execute()
    await streamOpened()
    fake.streams[0]!.destroy(Object.assign(new Error('stream broke'), { code: 13 }))
    const error = await rejectionOf(read)
    expect((error as Error).message).toContain('stream broke')
    expect(fake.snapshots).toEqual({ opened: 1, ended: 1, begun: 0 })
  })
})

describe.each(['pooled', 'none'] as const)(
  'cancellable reads without multiplexed sessions (%s)',
  (sessions) => {
    it("read through a read-only snapshot's row stream, and end the snapshot", async () => {
      const fake = fakeDatabase({ sessions })
      const read = drizzle(fake.database)
        .select({ id: current.id })
        .from(current)
        .withSignal(new AbortController().signal)
        .execute()
      await streamOpened()
      fake.streams[0]!.end(row('streamed'))
      expect(await read).toEqual([{ id: 'streamed' }])
      expect(fake.snapshots).toEqual({ opened: 1, ended: 1, begun: 1 })
      expect(fake.sessionsRequested()).toBe(0)
    })

    it('reject as soon as the signal aborts while the snapshot is opening, and end it once open', async () => {
      const fake = fakeDatabase({ sessions })
      const opening = Promise.withResolvers<undefined>()
      const open = fake.database.getSnapshot.bind(fake.database)
      fake.database.getSnapshot = async (bounds) => {
        await opening.promise
        return open(bounds)
      }
      const controller = new AbortController()
      const read = drizzle(fake.database)
        .select({ id: current.id })
        .from(current)
        .withSignal(controller.signal)
        .execute()
      await streamOpened()
      controller.abort(new Error('deadline'))
      expect(await rejectionOf(read)).toEqual(new Error('deadline'))
      expect(fake.snapshots.opened).toBe(0)
      opening.resolve(undefined)
      await streamOpened()
      expect(fake.snapshots).toEqual({ opened: 1, ended: 1, begun: 1 })
      expect(fake.requests).toHaveLength(0)
    })

    it('refuse a single-use staleness bound', async () => {
      const fake = fakeDatabase({ sessions })
      const read = drizzle(fake.database)
        .select({ id: current.id })
        .from(current)
        .withStaleness({ maxStaleness: '10s' })
        .withSignal(new AbortController().signal)
        .execute()
      expect(String(await rejectionOf(read))).toContain(
        'maxStaleness and minReadTimestamp are single-use bounds'
      )
      expect(fake.snapshots.opened).toBe(0)
    })
  }
)

describe('DML', () => {
  it('offers no signal on DML', () => {
    const fake = fakeDatabase()
    const write = drizzle(fake.database)
      .delete(current)
      .where(eq(current.id, 'E1'))
      .withRequestOptions({ requestTag: 'cleanup' })
    expect('withSignal' in write).toBe(false)
  })
})

describe('cancellable stream retry cap', () => {
  it('bounds retries without progress to 10 resumes (11 RPCs) on trailers-only errors', async () => {
    let executeStreamingCalls = 0
    const server = createServer()
    server.on('stream', (rawStream, headers) => {
      const stream = rawStream as ServerHttp2Stream
      const path = String(headers[':path'])
      stream.on('error', () => undefined)
      stream.resume()
      stream.on('end', () => {
        if (path.endsWith('/CreateSession')) {
          // Minimal protobuf string field 1 ("name"): tag 0x0a + len + ascii bytes.
          const sessionName = Buffer.from(
            'projects/p/instances/i/databases/d/sessions/s1',
            'utf8'
          )
          const body = Buffer.concat([
            Buffer.from([0x0a, sessionName.length]),
            sessionName
          ])
          const frame = Buffer.alloc(5 + body.length)
          frame.writeUInt8(0, 0)
          frame.writeUInt32BE(body.length, 1)
          body.copy(frame, 5)
          stream.respond(
            { ':status': 200, 'content-type': 'application/grpc' },
            { waitForTrailers: true }
          )
          stream.on('wantTrailers', () => {
            stream.sendTrailers({ 'grpc-status': '0' })
          })
          stream.end(frame)
          return
        }
        if (path.endsWith('/ExecuteStreamingSql')) {
          executeStreamingCalls += 1
          // Trailers-only HTTP/2 response (triggers RST_STREAM retry loop in partialResultStream).
          stream.respond({
            ':status': 200,
            'content-type': 'application/grpc',
            'grpc-status': '14',
            'grpc-message': 'unavailable'
          })
          stream.end()
          return
        }
        stream.respond({
          ':status': 200,
          'content-type': 'application/grpc',
          'grpc-status': '0'
        })
        stream.end()
      })
    })
    server.listen(0, '127.0.0.1')
    await once(server, 'listening')
    const address = server.address()
    if (!address || typeof address === 'string') {
      throw new Error('expected tcp address')
    }
    const previousHost = process.env.SPANNER_EMULATOR_HOST
    process.env.SPANNER_EMULATOR_HOST = `127.0.0.1:${address.port}`
    const spanner = new Spanner({
      projectId: 'p',
      universeDomain: 'googleapis.com'
    })
    const database = spanner.instance('i').database('d')
    try {
      const clientDb = drizzle(database)
      const controller = new AbortController()
      const error = await rejectionOf(
        clientDb
          .select({ id: current.id })
          .from(current)
          .withSignal(controller.signal)
          .execute()
      )
      expect(error).toBeInstanceOf(Error)
      expect(executeStreamingCalls).toBe(11)
    } finally {
      if (previousHost === undefined) {
        delete process.env.SPANNER_EMULATOR_HOST
      } else {
        process.env.SPANNER_EMULATOR_HOST = previousHost
      }
      await database.close()
      await spanner.close()
      server.close()
    }
  })
})
