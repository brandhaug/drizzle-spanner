import { describe, expect, it } from 'bun:test'

import {
  renderTestedVersionsTable,
  replacePeerRanges,
  replaceTestedVersions,
  testedPeerRanges
} from '../../scripts/sync-tested-versions.js'

// The README's tested-versions table and the peer ranges are generated from the
// same file that drives the CI matrices (.github/tested-versions.json). These tests pin the
// rendered shape so the --check mode in CI fails when either side drifts.
const VERSIONS = {
  'drizzle-orm': ['1.0.0-rc.6', '1.0.0-rc.7'],
  '@google-cloud/spanner': ['8.6.0', '9.1.1'],
  node: ['22', '24'],
  bun: true
}

describe('renderTestedVersionsTable', () => {
  it('renders one row per drizzle-orm version with the drivers and runtimes', () => {
    expect(renderTestedVersionsTable(VERSIONS)).toBe(
      [
        '',
        '| drizzle-orm  | @google-cloud/spanner | Runtimes              |',
        '| ------------ | --------------------- | --------------------- |',
        '| `1.0.0-rc.6` | `8.6.0`, `9.1.1`      | Node 22, Node 24, Bun |',
        '| `1.0.0-rc.7` | `8.6.0`, `9.1.1`      | Node 22, Node 24, Bun |',
        ''
      ].join('\n')
    )
  })

  it('omits Bun when disabled', () => {
    expect(renderTestedVersionsTable({ ...VERSIONS, bun: false })).not.toContain('Bun')
  })
})

describe('peer ranges', () => {
  it('match tested drizzle-orm prereleases only, and the tested driver majors', () => {
    expect(testedPeerRanges(VERSIONS)).toEqual({
      'drizzle-orm': '1.0.0-rc.6 || 1.0.0-rc.7',
      '@google-cloud/spanner': '>=8.6.0 <10.0.0'
    })
  })

  it('replace only the peers they name', () => {
    const manifest = `${JSON.stringify({ name: 'x', peerDependencies: { a: '1', b: '2' } }, null, 2)}\n`
    expect(JSON.parse(replacePeerRanges(manifest, { a: '3' }))).toEqual({
      name: 'x',
      peerDependencies: { a: '3', b: '2' }
    })
  })
})

describe('replaceTestedVersions', () => {
  const markers = (body: string) =>
    `before\n\n<!-- tested-versions:start -->\n${body}\n<!-- tested-versions:end -->\n\nafter\n`

  it('replaces the content between the markers', () => {
    const updated = replaceTestedVersions(markers('| stale |'), '| fresh |')
    expect(updated).toBe(markers('| fresh |'))
  })

  it('is idempotent', () => {
    const once = replaceTestedVersions(markers('| stale |'), '| fresh |')
    expect(replaceTestedVersions(once, '| fresh |')).toBe(once)
  })

  it('throws when the markers are missing', () => {
    expect(() => replaceTestedVersions('no markers here', '| x |')).toThrow(
      /tested-versions/
    )
  })
})
