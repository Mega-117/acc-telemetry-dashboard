#!/usr/bin/env node
// Owner 21/12 (three levels of checks, PIP-809): the frontend checks that take seconds run at every commit that
// touches nuxt/, so a form error (a file over 550 lines, a colour written by hand, a control written by hand, a broken
// import) is refused when it is written, not 20 minutes later in the gate. Only errors block; warnings stay a report.
//   node nuxt/scripts/precommit_fast.mjs        (run by the pre-commit hook, from the repository root)
import { execFileSync, spawnSync } from 'node:child_process'
import { dirname, join, relative } from 'node:path'
import { fileURLToPath } from 'node:url'

const NUXT = join(dirname(fileURLToPath(import.meta.url)), '..')
const ROOT = join(NUXT, '..')
const staged = execFileSync('git', ['diff', '--cached', '--name-only', '--diff-filter=ACMR', '-z'], { cwd: ROOT, encoding: 'utf8' })
  .split('\0').filter(f => f.startsWith('nuxt/'))
if (!staged.length) process.exit(0)

const npm = process.platform === 'win32' ? 'npm.cmd' : 'npm'
const npx = process.platform === 'win32' ? 'npx.cmd' : 'npx'
const lintable = staged.filter(f => /\.(vue|ts|mjs|js)$/.test(f)).map(f => relative(NUXT, join(ROOT, f)))
const steps = [
  ...(lintable.length ? [['lint (errori)', npx, ['eslint', '--quiet', '--no-warn-ignored', ...lintable]]] : []),
  ['stili', npm, ['run', '-s', 'check:styles']],
  ['import automatici', npm, ['run', '-s', 'check:auto-imports']],
  ['colori dai token', npm, ['run', '-s', 'check:style-tokens']],
  ['dipendenze tra moduli', npm, ['run', '-s', 'check:deps-graph']],
  ['file non usati', npm, ['run', '-s', 'check:unused-files']],
  ['controlli scritti a mano', npx, ['vitest', 'run', 'tests/architecture/designSystemGuard.test.ts', '--reporter=dot']],
]
let failed = 0
for (const [name, cmd, args] of steps) {
  const r = spawnSync(cmd, args, { cwd: NUXT, encoding: 'utf8', shell: process.platform === 'win32' })
  if (r.status !== 0) {
    failed++
    process.stderr.write(`\nPRE-COMMIT frontend: ${name} NON passa\n${(r.stdout || '').slice(-3000)}${(r.stderr || '').slice(-2000)}\n`)
  }
}
if (failed) process.stderr.write(`\nPRE-COMMIT frontend: ${failed} controlli da correggere prima del commit.\n`)
process.exit(failed ? 1 : 0)
