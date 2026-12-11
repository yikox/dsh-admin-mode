import { execFileSync } from 'node:child_process'
import { globSync, lstatSync, mkdtempSync, readFileSync, realpathSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { dirname, join, resolve, sep } from 'node:path'
import { fileURLToPath } from 'node:url'

const repository = realpathSync(fileURLToPath(new URL('../', import.meta.url)))
const name = 'dsh-admin-mode'
const registry = 'https://registry.npmjs.org/'
const args = process.argv.slice(2)
const publish = args.length === 1 && args[0] === '--publish'
if (args.length && !publish) throw new Error('Usage: node scripts/release-npm.mjs [--publish]')

const manifest = JSON.parse(readFileSync(join(repository, 'package.json'), 'utf8'))
const { version } = manifest
if (manifest.name !== name || manifest.private) throw new Error(`Expected the public ${name} manifest`)
const forbiddenField = ['scripts', 'dependencies', 'devDependencies', 'optionalDependencies',
  'peerDependencies', 'bundleDependencies', 'bundledDependencies', 'workspaces']
  .find(field => Object.hasOwn(manifest, field))
if (forbiddenField) throw new Error(`Release manifest must not declare ${forbiddenField}`)
if (manifest.publishConfig?.tag !== undefined) throw new Error('Release manifest must not set a publish tag')

function stableVersionParts(value) {
  if (typeof value !== 'string' || !/^(0|[1-9]\d*)\.(0|[1-9]\d*)\.(0|[1-9]\d*)$/.test(value)) {
    throw new Error(`Expected a stable major.minor.patch version, got ${JSON.stringify(value)}`)
  }
  return value.split('.').map(BigInt)
}

const versionParts = stableVersionParts(version)
function isBelow(otherVersion) {
  const other = stableVersionParts(otherVersion)
  const firstChange = versionParts.findIndex((part, index) => part !== other[index])
  return firstChange !== -1 && versionParts[firstChange] < other[firstChange]
}

async function shouldPublish() {
  const before = process.env.PREVIOUS_COMMIT ?? ''
  if (process.env.GITHUB_REPOSITORY !== `yikox/${name}` || process.env.GITHUB_REF !== 'refs/heads/main'
    || process.env.GITHUB_EVENT_NAME !== 'push' || !/^[0-9a-f]{40}$/.test(before)) {
    throw new Error(`Publish only on a push to main of yikox/${name}`)
  }
  if (/^0+$/.test(before)) {
    console.log('Initial push; the first release is performed separately by the npm maintainer.')
    return false
  }

  const previous = JSON.parse(execFileSync('git', ['show', `${before}:package.json`], { cwd: repository, encoding: 'utf8' }))
  if (previous.version === version) {
    console.log(`Version unchanged (${version}); no release.`)
    return false
  }
  if (isBelow(previous.version)) throw new Error(`Version decreased from ${previous.version} to ${version}`)

  const response = await fetch(new URL(name, registry), {
    headers: { accept: 'application/vnd.npm.install-v1+json', 'cache-control': 'no-cache' },
    redirect: 'error',
    signal: AbortSignal.timeout(15_000),
  })
  if (response.status === 404) throw new Error(`${name} has not been published; the npm maintainer must perform the first release`)
  if (!response.ok) throw new Error(`Unable to check published versions (HTTP ${response.status})`)
  const listing = await response.json()
  const versions = listing?.versions
  const latest = listing?.['dist-tags']?.latest
  if (listing?.name !== name || !versions || typeof versions !== 'object' || Array.isArray(versions)
    || typeof latest !== 'string' || !Object.hasOwn(versions, latest)) {
    throw new Error('Invalid npm version listing')
  }
  if (Object.hasOwn(versions, version)) {
    console.log(`${name}@${version} is already public; no release.`)
    return false
  }
  if (isBelow(latest)) throw new Error(`Version ${version} is below npm latest (${latest})`)
  return true
}

function expectedFiles() {
  if (!Array.isArray(manifest.files) || !manifest.files.length) throw new Error('Expected an explicit npm files list')
  const files = new Set(['package.json', 'README.md', 'LICENSE'])
  for (const pattern of manifest.files) {
    const matches = globSync(pattern, { cwd: repository })
    if (!matches.length) throw new Error(`No release files match ${pattern}`)
    for (const match of matches) files.add(match)
  }
  for (const file of files) {
    const path = resolve(repository, file)
    if (!path.startsWith(`${repository}${sep}`) || !lstatSync(path).isFile() || realpathSync(path) !== path) {
      throw new Error(`Invalid release file: ${file}`)
    }
  }
  return [...files].sort()
}

function pack() {
  const files = expectedFiles()
  const tempRoot = realpathSync(tmpdir())
  if (tempRoot === repository || tempRoot.startsWith(`${repository}${sep}`)) throw new Error('Use a temporary directory outside the repository')
  const staging = mkdtempSync(join(tempRoot, `${name}-npm-`))
  try {
    const npmOptions = ['--ignore-scripts', '--registry', registry, '--cache', join(staging, 'npm-cache')]
    const [packed, ...extra] = JSON.parse(execFileSync('npm', ['pack', repository, '--pack-destination', staging, '--json', ...npmOptions], {
      cwd: staging, encoding: 'utf8', timeout: 60_000,
    }))
    const filename = `${name}-${version}.tgz`
    if (extra.length || packed?.name !== name || packed.version !== version || packed.filename !== filename
      || JSON.stringify(packed.files?.map(file => file.path).sort()) !== JSON.stringify(files)) {
      throw new Error('npm packed an unexpected name, version, or file list')
    }
    console.log(JSON.stringify({ package: packed.id, integrity: packed.integrity, files }, null, 2))
    if (publish) {
      // An implicit tag also lets npm reject a concurrent move of latest to a lower version.
      execFileSync('npm', ['publish', join(staging, filename), '--access', 'public', ...npmOptions], {
        cwd: staging, stdio: 'inherit', timeout: 90_000,
      })
    } else console.log('Package validated without publishing.')
  } finally {
    if (dirname(staging) !== tempRoot || realpathSync(staging) !== staging) throw new Error('Unexpected temporary release directory')
    rmSync(staging, { recursive: true })
  }
}

if (!publish || await shouldPublish()) pack()
