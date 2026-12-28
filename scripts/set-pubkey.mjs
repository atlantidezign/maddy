#!/usr/bin/env node
// Writes the public key printed by `tauri signer generate` (the .pub file) into
// src-tauri/tauri.conf.json as plugins.updater.pubkey.
//   node scripts/set-pubkey.mjs <path to maddy.key.pub>
import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

const file = process.argv[2]
if (!file || !fs.existsSync(file)) {
  console.error('usage: node scripts/set-pubkey.mjs <path to the .pub file>')
  process.exit(1)
}
const pubkey = fs.readFileSync(file, 'utf8').trim().replace(/\s+/g, '')
if (!/^[A-Za-z0-9+/=]{40,}$/.test(pubkey)) {
  console.error('that does not look like a Tauri public key (expected one base64 line)')
  process.exit(1)
}
const target = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', 'src-tauri', 'tauri.conf.json')
const text = fs.readFileSync(target, 'utf8')
const pattern = /("pubkey"\s*:\s*)"[^"]*"/
if (!pattern.test(text)) {
  console.error('plugins.updater.pubkey not found in tauri.conf.json')
  process.exit(1)
}
fs.writeFileSync(target, text.replace(pattern, `$1"${pubkey}"`))
JSON.parse(fs.readFileSync(target, 'utf8'))
console.log('Public key written to src-tauri/tauri.conf.json (plugins.updater.pubkey).')
