#!/usr/bin/env node
// Collects the signed bundles of the last `tauri build` into release/v<version>/ and writes (or
// extends) the updater manifest latest.json there. Run it on every OS you ship for, in the same
// output folder: each run adds its own platform to latest.json.
//
//   node scripts/make-latest-json.mjs [--repo owner/name] [--notes "text"] [--bundle <dir>] [--out <dir>]
//
// Needs a build made with the signing key (build.cmd does it): every bundle must have its `.sig`.
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..')
const args = Object.fromEntries(
  process.argv.slice(2).reduce((acc, a, i, all) => (a.startsWith('--') ? [...acc, [a.slice(2), all[i + 1]]] : acc), []),
)
const conf = JSON.parse(fs.readFileSync(path.join(root, 'src-tauri', 'tauri.conf.json'), 'utf8'))
const pkg = JSON.parse(fs.readFileSync(path.join(root, 'package.json'), 'utf8'))
const version = conf.version
const repo = args.repo || process.env.MADDY_RELEASES_REPO || 'atlantidezign/maddy'
const bundleDir = path.resolve(args.bundle || path.join(root, 'src-tauri', 'target', 'release', 'bundle'))
const outDir = path.resolve(args.out || path.join(root, 'release', `v${version}`))
const arch = { x64: 'x86_64', arm64: 'aarch64', ia32: 'i686' }[os.arch()] || os.arch()

if (version !== pkg.version) console.warn(`warning: tauri.conf.json (${version}) and package.json (${pkg.version}) differ`)

const list = (dir, test) => (fs.existsSync(dir) ? fs.readdirSync(dir).filter(test).map((f) => path.join(dir, f)) : [])
// The file each platform downloads and installs (its signature sits next to it as <file>.sig).
const updaters = {
  [`windows-${arch}`]: list(path.join(bundleDir, 'nsis'), (f) => f.endsWith('-setup.exe')),
  [`linux-${arch}`]: list(path.join(bundleDir, 'appimage'), (f) => f.endsWith('.AppImage')),
  [`darwin-${arch}`]: list(path.join(bundleDir, 'macos'), (f) => f.endsWith('.app.tar.gz')),
}
// Other installers worth attaching to the release (not used by the updater).
const extras = [
  ...list(path.join(bundleDir, 'msi'), (f) => f.endsWith('.msi')),
  ...list(path.join(bundleDir, 'deb'), (f) => f.endsWith('.deb')),
  ...list(path.join(bundleDir, 'rpm'), (f) => f.endsWith('.rpm')),
  ...list(path.join(bundleDir, 'dmg'), (f) => f.endsWith('.dmg')),
]

fs.mkdirSync(outDir, { recursive: true })
const manifestPath = path.join(outDir, 'latest.json')
let manifest = { version, notes: '', pub_date: new Date().toISOString(), platforms: {} }
if (fs.existsSync(manifestPath)) {
  const previous = JSON.parse(fs.readFileSync(manifestPath, 'utf8'))
  if (previous.version === version) manifest = { ...previous, pub_date: manifest.pub_date }
}
if (args.notes) manifest.notes = args.notes

let found = 0
for (const [platform, files] of Object.entries(updaters)) {
  const file = files[0]
  if (!file) continue
  const sig = `${file}.sig`
  if (!fs.existsSync(sig)) {
    console.error(`missing signature ${path.basename(sig)}: build with the signing key (TAURI_SIGNING_PRIVATE_KEY) and --config src-tauri/tauri.updater.conf.json`)
    process.exit(1)
  }
  const name = path.basename(file)
  fs.copyFileSync(file, path.join(outDir, name))
  fs.copyFileSync(sig, path.join(outDir, `${name}.sig`))
  manifest.platforms[platform] = {
    signature: fs.readFileSync(sig, 'utf8').trim(),
    url: `https://github.com/${repo}/releases/download/v${version}/${encodeURIComponent(name)}`,
  }
  console.log(`${platform}: ${name}`)
  found++
}
for (const file of extras) fs.copyFileSync(file, path.join(outDir, path.basename(file)))
if (!found) {
  console.error(`no updater bundle found in ${bundleDir}. Build with the signing key first (build.cmd).`)
  process.exit(1)
}
fs.writeFileSync(manifestPath, JSON.stringify(manifest, null, 2) + '\n')
console.log(`\nUpload the files in ${outDir} to the GitHub release tagged v${version}.`)
