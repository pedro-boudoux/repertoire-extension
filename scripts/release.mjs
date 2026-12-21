/**
 * Cuts a release: checks, tests, builds both browsers, and puts the packages in releases/ with a
 * checksum. Safe to run again for the same version; it overwrites the artifacts.
 *
 *   npm run release
 *
 * The Firefox package is what an agent (or the owner) loads with about:debugging. The Chrome one is
 * a zip to unpack and load through chrome://extensions. See releases/README.md.
 */

import { execFileSync } from 'node:child_process'
import { createHash } from 'node:crypto'
import { copyFileSync, existsSync, mkdirSync, readFileSync, statSync, writeFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'

const root = join(dirname(fileURLToPath(import.meta.url)), '..')
const version = JSON.parse(readFileSync(join(root, 'package.json'), 'utf8')).version
const releases = join(root, 'releases')

const targets = [
  {
    browser: 'firefox',
    out: `repertoire-extension-${version}-firefox.xpi`,
    built: join(root, '.output', `repertoire-extension-${version}-firefox.zip`),
    scripts: ['build', 'zip'],
  },
  {
    browser: 'chrome',
    out: `repertoire-extension-${version}-chrome.zip`,
    built: join(root, '.output', `repertoire-extension-${version}-chrome.zip`),
    scripts: ['build:chrome', 'zip:chrome'],
  },
]

function run(script) {
  process.stderr.write(`\n> npm run ${script}\n`)
  execFileSync('npm', ['run', '--silent', script], { cwd: root, stdio: 'inherit' })
}

function git(...args) {
  return execFileSync('git', args, { cwd: root, encoding: 'utf8' }).trim()
}

function unzip(file, entry) {
  return execFileSync('unzip', ['-p', file, entry], { encoding: 'utf8' })
}

if (git('status', '--porcelain') !== '') {
  process.stderr.write('\nwarning: the working tree has uncommitted changes; this release will not match any commit\n')
}

run('check')
run('test')
for (const script of ['build', 'build:chrome', 'zip', 'zip:chrome']) run(script)

mkdirSync(releases, { recursive: true })
const artifacts = []

for (const target of targets) {
  if (!existsSync(target.built)) throw new Error(`expected ${target.built}; did the version in package.json change?`)
  const file = join(releases, target.out)
  copyFileSync(target.built, file)

  const manifest = JSON.parse(unzip(file, 'manifest.json'))
  const hosts = manifest.host_permissions ?? []
  if (hosts.includes('<all_urls>')) throw new Error(`${target.browser}: refusing to release a build with <all_urls>`)

  // The test hooks are behind `if (__TEST__)` and should be gone entirely; make sure they are.
  const scripts = manifest.background.service_worker
    ? [manifest.background.service_worker]
    : manifest.background.scripts
  for (const extra of manifest.content_scripts.flatMap((entry) => entry.js ?? [])) scripts.push(extra)
  scripts.push('snip.js')
  for (const script of new Set(scripts)) {
    if (unzip(file, script).includes('repertoire-test')) throw new Error(`${target.browser}: ${script} still carries test hooks`)
  }

  const gecko = manifest.browser_specific_settings?.gecko
  if (target.browser === 'firefox') {
    if (!gecko?.data_collection_permissions) throw new Error('firefox: no data_collection_permissions')
    if (manifest.background.service_worker) throw new Error('firefox: a service worker instead of a background script')
  } else {
    if (gecko) throw new Error('chrome: the manifest still carries gecko settings')
    if (!manifest.background.service_worker) throw new Error('chrome: no service worker')
  }

  artifacts.push({
    browser: target.browser,
    file: target.out,
    sha256: createHash('sha256').update(readFileSync(file)).digest('hex'),
    bytes: statSync(file).size,
    version: manifest.version,
    site: hosts[0] ?? null,
    ...(gecko ? { geckoId: gecko.id, minFirefox: gecko.strict_min_version } : {}),
    ...(manifest.minimum_chrome_version ? { minChrome: manifest.minimum_chrome_version } : {}),
  })
}

writeFileSync(
  join(releases, 'SHA256SUMS'),
  artifacts.map((artifact) => `${artifact.sha256}  ${artifact.file}\n`).join(''),
)

// A machine-readable pointer, so an agent can find and check the packages without reading prose.
writeFileSync(
  join(releases, 'latest.json'),
  `${JSON.stringify(
    {
      name: 'Repertoire',
      version,
      commit: git('rev-parse', '--short', 'HEAD'),
      signed: false,
      artifacts: artifacts.map((artifact) => ({
        ...artifact,
        install:
          artifact.browser === 'firefox'
            ? 'temporary: about:debugging#/runtime/this-firefox -> Load Temporary Add-on'
            : 'unpack, then chrome://extensions -> Developer mode -> Load unpacked',
      })),
    },
    null,
    2,
  )}\n`,
)

process.stderr.write(
  [
    '',
    `released ${version} from ${git('rev-parse', '--short', 'HEAD')}`,
    ...artifacts.map(
      (artifact) =>
        `  ${artifact.browser.padEnd(7)} ${artifact.file}\n          sha256 ${artifact.sha256}  (${artifact.bytes} bytes)`,
    ),
    '',
  ].join('\n'),
)
