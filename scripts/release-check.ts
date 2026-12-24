// Both packages release in lockstep from a single v<version> tag. The
// release workflow runs this before publishing so a tag can never
// ship a version that package.json or the shared changelog disagree with.
import { readFileSync } from 'node:fs'
import { join } from 'node:path'

export interface ReleasePackage {
  name: string
  version: string
  /** The drizzle-spanner version the kit accepts; it must be the one released with it. */
  adapterPeer?: string
  changelog: string
}

export function findReleaseIssues(
  tag: string,
  packages: Array<ReleasePackage>
): Array<string> {
  const match = /^v(\d+\.\d+\.\d+(?:-[0-9A-Za-z.-]+)?)$/.exec(tag)
  if (!match) {
    return [`tag '${tag}' is not of the form v<semver>`]
  }
  const version = match[1]
  const issues: Array<string> = []
  for (const pkg of packages) {
    if (pkg.version !== version) {
      issues.push(`${pkg.name} is at ${pkg.version} but the tag says ${version}`)
    }
    if (pkg.adapterPeer !== undefined && pkg.adapterPeer !== version) {
      issues.push(
        `${pkg.name} accepts drizzle-spanner ${pkg.adapterPeer} but the tag says ${version}`
      )
    }
    if (
      pkg.version === version &&
      !pkg.changelog
        .split('\n')
        .some(
          (line) =>
            line === `## ${version}` ||
            line.startsWith(`## ${version} `) ||
            line.startsWith(`## [${version}]`)
        )
    ) {
      issues.push(`${pkg.name}'s CHANGELOG.md has no '## ${version}' entry`)
    }
  }
  return issues
}

function loadPackage(dir: string): ReleasePackage {
  const manifest = JSON.parse(readFileSync(join(dir, 'package.json'), 'utf8')) as {
    name: string
    version: string
    peerDependencies?: Record<string, string>
  }
  return {
    name: manifest.name,
    version: manifest.version,
    adapterPeer: manifest.peerDependencies?.['drizzle-spanner'],
    changelog: readFileSync(join(import.meta.dirname, '..', 'CHANGELOG.md'), 'utf8')
  }
}

function main(tag: string | undefined): void {
  if (!tag) {
    console.error('usage: node scripts/release-check.ts <tag>')
    process.exit(1)
  }
  const root = join(import.meta.dirname, '..')
  const issues = findReleaseIssues(tag, [
    loadPackage(root),
    loadPackage(join(root, 'packages/drizzle-spanner-kit'))
  ])
  if (issues.length > 0) {
    for (const issue of issues) {
      console.error(`release check: ${issue}`)
    }
    process.exit(1)
  }
  console.log(`release check: ${tag} is consistent across both packages`)
}

if (process.argv[1] && import.meta.url === new URL(`file://${process.argv[1]}`).href) {
  main(process.argv[2])
}
