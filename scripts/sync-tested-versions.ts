// Single source of truth for the tested-versions story:
// .github/tested-versions.json drives the CI matrices (via fromJSON in
// ci.yml) and this script renders the same file into the README table
// between the tested-versions markers and into both packages' peer ranges.
// CI runs `--check` so they can never drift; a new drizzle-orm prerelease or
// driver version is added to the JSON file only.
import { readFileSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'

export interface TestedVersions {
  'drizzle-orm': Array<string>
  '@google-cloud/spanner': Array<string>
  node: Array<string>
  bun: boolean
}

const START_MARKER = '<!-- tested-versions:start -->'
const END_MARKER = '<!-- tested-versions:end -->'

// Columns are padded to the widest cell and the table is wrapped in blank
// lines: that is the shape oxfmt normalises markdown tables to, so `--check`
// here and `oxfmt --check` agree on the same README.
export function renderTestedVersionsTable(versions: TestedVersions): string {
  const runtimes = [
    ...versions.node.map((v) => `Node ${v}`),
    ...(versions.bun ? ['Bun'] : [])
  ].join(', ')
  const rows = [
    ['drizzle-orm', '@google-cloud/spanner', 'Runtimes'],
    ...versions['drizzle-orm'].map((v) => [
      `\`${v}\``,
      versions['@google-cloud/spanner'].map((driver) => `\`${driver}\``).join(', '),
      runtimes
    ])
  ]
  const widths = rows[0]!.map((_, column) =>
    Math.max(...rows.map((row) => row[column]!.length))
  )
  const line = (cells: Array<string>) =>
    `| ${cells.map((cell, i) => cell.padEnd(widths[i]!)).join(' | ')} |`
  const [header, ...body] = rows
  return [
    '',
    line(header!),
    line(widths.map((width) => '-'.repeat(width))),
    ...body.map(line),
    ''
  ].join('\n')
}

/**
 * The peer ranges the tested versions allow. Drizzle prereleases change private
 * APIs this adapter needs, so only the tested ones match. The driver follows
 * semver: every release from the oldest tested one to the end of the newest
 * tested major matches.
 */
export function testedPeerRanges(
  versions: TestedVersions
): Record<'drizzle-orm' | '@google-cloud/spanner', string> {
  const drivers = versions['@google-cloud/spanner']
  const newestMajor = Math.max(
    ...drivers.map((version) => Number.parseInt(version, 10))
  )
  return {
    'drizzle-orm': versions['drizzle-orm'].join(' || '),
    '@google-cloud/spanner': `>=${drivers[0]} <${newestMajor + 1}.0.0`
  }
}

/** A package.json with its peer ranges replaced and everything else as it was. */
export function replacePeerRanges(
  manifest: string,
  ranges: Record<string, string>
): string {
  const parsed = JSON.parse(manifest) as { peerDependencies: Record<string, string> }
  Object.assign(parsed.peerDependencies, ranges)
  return `${JSON.stringify(parsed, null, 2)}\n`
}

export function replaceTestedVersions(readme: string, table: string): string {
  const start = readme.indexOf(START_MARKER)
  const end = readme.indexOf(END_MARKER)
  if (start === -1 || end === -1 || end < start) {
    throw new Error(
      `README is missing the ${START_MARKER} / ${END_MARKER} tested-versions markers`
    )
  }
  return `${readme.slice(0, start + START_MARKER.length)}\n${table}\n${readme.slice(
    end
  )}`
}

function main(check: boolean): void {
  const root = join(import.meta.dirname, '..')
  const versions = JSON.parse(
    readFileSync(join(root, '.github/tested-versions.json'), 'utf8')
  ) as TestedVersions
  const ranges = testedPeerRanges(versions)
  const table = renderTestedVersionsTable(versions)
  const targets = [
    { path: 'README.md', update: (text: string) => replaceTestedVersions(text, table) },
    ...['package.json', 'packages/drizzle-spanner-kit/package.json'].map((path) => ({
      path,
      update: (text: string) => replacePeerRanges(text, ranges)
    }))
  ]
  let stale = false
  for (const { path, update } of targets) {
    const current = readFileSync(join(root, path), 'utf8')
    const updated = update(current)
    if (updated === current) {
      continue
    }
    if (check) {
      stale = true
      console.error(`${path} is out of sync with .github/tested-versions.json`)
    } else {
      writeFileSync(join(root, path), updated)
    }
  }
  if (stale) {
    console.error('Run: node scripts/sync-tested-versions.ts')
    process.exit(1)
  }
}

if (process.argv[1] && import.meta.url === new URL(`file://${process.argv[1]}`).href) {
  main(process.argv.includes('--check'))
}
