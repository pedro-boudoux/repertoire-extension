/**
 * Cuts a release: checks, tests, builds the production Firefox package, and puts it in releases/
 * with a checksum. Safe to run again for the same version; it overwrites the artifact.
 *
 *   npm run release
 *
 * The result is what an agent (or the owner) installs with about:debugging. It is unsigned, so
 * Firefox only takes it as a temporary add-on: see releases/README.md.
 */

import { execFileSync } from 'node:child_process'
import { createHash } from 'node:crypto'
import { copyFileSync, existsSync, mkdirSync, readFileSync, statSync, writeFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'

const root = join(dirname(fileURLToPath(import.meta.url)), '..')
const version = JSON.parse(readFileSync(join(root, 'package.json'), 'utf8')).version
const name = `repertoire-extension-${version}-firefox.xpi`
const built = join(root, '.output', `repertoire-extension-${version}-firefox.zip`)
const releases = join(root, 'releases')

function run(script) {
  process.stderr.write(`\n> npm run ${script}\n`)
  execFileSync('npm', ['run', '--silent', script], { cwd: root, stdio: 'inherit' })
}

function git(...args) {
  return execFileSync('git', args, { cwd: root, encoding: 'utf8' }).trim()
}

const dirty = git('status', '--porcelain') !== ''
if (dirty) {
  process.stderr.write('\nwarning: the working tree has uncommitted changes; this release will not match any commit\n')
}

run('check')
run('test')
run('build')
run('zip')

if (!existsSync(built)) {
  throw new Error(`expected ${built}; did the version in package.json change?`)
}

mkdirSync(releases, { recursive: true })
const target = join(releases, name)
copyFileSync(built, target)

const digest = createHash('sha256').update(readFileSync(target)).digest('hex')
writeFileSync(join(releases, 'SHA256SUMS'), `${digest}  ${name}\n`)

const manifest = JSON.parse(execFileSync('unzip', ['-p', target, 'manifest.json'], { encoding: 'utf8' }))
const hosts = manifest.host_permissions ?? []
if (hosts.includes('<all_urls>')) throw new Error('refusing to release a build with <all_urls>')
if (manifest.browser_specific_settings?.gecko?.data_collection_permissions === undefined) {
  throw new Error('refusing to release a build without data_collection_permissions')
}

// The test hooks are behind `if (__TEST__)` and should be gone entirely; make sure they are.
const scripts = ['background.js', 'content-scripts/content.js', 'snip.js']
for (const script of scripts) {
  const code = execFileSync('unzip', ['-p', target, script], { encoding: 'utf8' })
  if (code.includes('repertoire-test')) throw new Error(`${script} still carries test hooks`)
}

// A machine-readable pointer, so an agent can find and check the package without reading prose.
writeFileSync(
  join(releases, 'latest.json'),
  `${JSON.stringify(
    {
      name: manifest.name,
      version: manifest.version,
      file: name,
      sha256: digest,
      bytes: statSync(target).size,
      geckoId: manifest.browser_specific_settings.gecko.id,
      site: hosts[0],
      minFirefox: manifest.browser_specific_settings.gecko.strict_min_version,
      signed: false,
      install: 'temporary: about:debugging#/runtime/this-firefox -> Load Temporary Add-on',
    },
    null,
    2,
  )}\n`,
)

process.stderr.write(
  [
    '',
    `released ${name}`,
    `  version   ${manifest.version}`,
    `  commit    ${git('rev-parse', '--short', 'HEAD')}`,
    `  hosts     ${hosts.join(', ')}`,
    `  sha256    ${digest}`,
    '',
  ].join('\n'),
)
