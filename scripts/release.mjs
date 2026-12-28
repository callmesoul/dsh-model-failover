#!/usr/bin/env node
/** Enforce the release policy: every new version gets a matching v<version> tag and GitHub Release. */
import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import { readFileSync, writeFileSync } from 'node:fs'

const root = new URL('..', import.meta.url)
const run = (cmd, args) => execFileSync(cmd, args, { cwd: root, stdio: 'inherit' })
const out = (cmd, args) => execFileSync(cmd, args, { cwd: root, encoding: 'utf8' }).trim()

const pkgPath = new URL('../package.json', import.meta.url)
const pkgText = readFileSync(pkgPath, 'utf8')
const current = JSON.parse(pkgText).version
const next = process.argv[2] || current.replace(/^(\d+)\.(\d+)\.(\d+)$/, (_, major, minor, patch) => `${major}.${minor}.${Number(patch) + 1}`)
assert.match(next, /^\d+\.\d+\.\d+$/, 'version must be MAJOR.MINOR.PATCH')
assert.notEqual(next, current, 'pass a version different from the current one')
assert.equal(out('git', ['status', '--porcelain']), '', 'working tree must be clean before release')
assert.equal(out('git', ['rev-parse', '--abbrev-ref', 'HEAD']), 'main', 'release must be made from main')
assert.equal(out('git', ['ls-remote', 'origin', `refs/tags/v${next}`]), '', `tag v${next} already exists on origin`)

run(process.execPath, ['./test/integration.mjs'])
run(process.execPath, ['./test/client.mjs'])
writeFileSync(pkgPath, pkgText.replace(`"version": "${current}"`, `"version": "${next}"`))

run('git', ['add', 'package.json'])
run('git', ['commit', '-m', `chore: release ${next}`])
run('git', ['tag', '-a', `v${next}`, '-m', `v${next}`])
run('git', ['push', 'origin', 'main', `v${next}`])

const notesIndex = process.argv.indexOf('--notes')
const customNotes = notesIndex >= 0 ? process.argv[notesIndex + 1] : undefined
let notes = customNotes
if (!notes) {
  const previous = out('git', ['describe', '--tags', '--abbrev=0', `v${next}^`])
  const log = previous ? out('git', ['log', '--oneline', `${previous}..v${next}`]) : ''
  notes = `## v${next}\n\n${log || 'Release ' + next}`
}
run('gh', ['release', 'create', `v${next}`, '--title', `v${next}`, '--notes', notes])
