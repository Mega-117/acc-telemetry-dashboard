#!/usr/bin/env node
// Owner 21/12 (three levels of checks, PIP-809): the frontend checks that take seconds run at every commit that
// touches nuxt/, so a form error (a file over 550 lines, a colour written by hand, a control written by hand, a broken
// import) is refused when it is written, not 20 minutes later in the gate. Only errors block; warnings stay a report.
//   node nuxt/scripts/precommit_fast.mjs        (run by the pre-commit hook, from the repository root)
// Level 2, the quick check at the end of a group of changes (1-3 minutes): the same checks plus the type check, the
// tests of the changed files only (vitest related) and the catalog photos of the stories they can change - what the targeted gate runs instead of the whole frontend CI.
//   node nuxt/scripts/precommit_fast.mjs --quick nuxt/app/a.vue nuxt/app/b.ts ...   (paths from the repository root)
import { execFileSync, spawnSync } from 'node:child_process'
import { existsSync } from 'node:fs'
import { dirname, join, relative } from 'node:path'
import { fileURLToPath } from 'node:url'

const NUXT = join(dirname(fileURLToPath(import.meta.url)), '..')
const ROOT = join(NUXT, '..')
const quick = process.argv[2] === '--quick'
const staged = (quick ? process.argv.slice(3)
  : execFileSync('git', ['diff', '--cached', '--name-only', '--diff-filter=ACMR', '-z'], { cwd: ROOT, encoding: 'utf8' }).split('\0'))
  // deleted or renamed files leave the list: there is nothing left to lint or to test
  .map(f => f.replaceAll('\\', '/')).filter(f => f.startsWith('nuxt/') && existsSync(join(ROOT, f)))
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
  ...(quick ? [
    ['tipi (vue-tsc)', npx, ['vue-tsc', '--project', '.nuxt/tsconfig.app.json', '--noEmit', '--incremental', 'false']],
    ['test dei file cambiati', npx, ['vitest', 'related', '--run', '--passWithNoTests', '--reporter=dot', ...staged.map(f => relative(NUXT, join(ROOT, f)))]],
    // owner 21/12: what the pilot sees is checked too - the Storybook photos and accessibility of the stories the
    // changed files can reach (visual/affectedStories.ts), when the change touches the interface
    ...(staged.some(f => /^nuxt\/(app\/(components|assets|pages|layouts)|stories|\.storybook|visual)\//.test(f) || /^nuxt\/(app\/app\.vue|playwright\.visual\.config\.ts)$/.test(f))
      ? [['foto e accessibilità del catalogo', process.execPath, [join(NUXT, 'scripts', 'run_visual.mjs'), ...staged]]] : []),
  ] : []),
]
let failed = 0
for (const [name, cmd, args] of steps) {
  // npm/npx are .cmd files on Windows and need the shell; node itself must not go through it (spaces in the path)
  const r = spawnSync(cmd, args, { cwd: NUXT, encoding: 'utf8', shell: process.platform === 'win32' && cmd !== process.execPath })
  if (r.status !== 0) {
    failed++
    process.stderr.write(`\n${quick ? 'CONTROLLO RAPIDO' : 'PRE-COMMIT'} frontend: ${name} NON passa\n${(r.stdout || '').slice(-3000)}${(r.stderr || '').slice(-2000)}\n`)
  }
}
const who = quick ? 'CONTROLLO RAPIDO frontend' : 'PRE-COMMIT frontend'
if (failed) process.stderr.write(`\n${who}: ${failed} controlli da correggere.\n`)
else if (quick) process.stdout.write(`${who}: PASS (${steps.length} controlli, ${staged.length} file)\n`)
process.exit(failed ? 1 : 0)
