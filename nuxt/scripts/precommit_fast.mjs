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
import { testsNaming } from './testsNaming.mjs'

const NUXT = join(dirname(fileURLToPath(import.meta.url)), '..')
const ROOT = join(NUXT, '..')
const quick = process.argv[2] === '--quick'
// Review 21/12 (Astra + Opus): every changed file under nuxt/ counts, deleted or renamed ones too - a change that only
// deletes a module still imported elsewhere must be type-checked, never "nothing to check". The files that no longer
// exist leave only the arguments of lint and tests (which need the file). --no-renames: a file moved out of nuxt/
// still shows its old nuxt/ path (Astra 21/12).
const changed = (quick ? process.argv.slice(3)
  : execFileSync('git', ['diff', '--cached', '--name-only', '--no-renames', '--diff-filter=ACMRD', '-z'], { cwd: ROOT, encoding: 'utf8' }).split('\0'))
  .map(f => f.replaceAll('\\', '/')).filter(f => f.startsWith('nuxt/'))
if (!changed.length) process.exit(0)
const existing = changed.filter(f => existsSync(join(ROOT, f))).map(f => relative(NUXT, join(ROOT, f)))

// npm scripts take no file arguments and need the shell (.cmd on Windows); the CLIs that receive file names run
// through node without a shell, so a name with spaces stays one argument (review 21/12)
const npm = process.platform === 'win32' ? 'npm.cmd' : 'npm'
const cli = (...p) => join(NUXT, 'node_modules', ...p)
const related = [...new Set([...existing, ...(quick ? testsNaming(NUXT, changed.map(f => f.slice('nuxt/'.length))) : [])])]
const lintable = existing.filter(f => /\.(vue|ts|mjs|js)$/.test(f))
const steps = [
  ...(lintable.length ? [['lint (errori)', process.execPath, [cli('eslint', 'bin', 'eslint.js'), '--quiet', '--no-warn-ignored', ...lintable]]] : []),
  ['stili', npm, ['run', '-s', 'check:styles']],
  ['import automatici', npm, ['run', '-s', 'check:auto-imports']],
  ['colori dai token', npm, ['run', '-s', 'check:style-tokens']],
  ['dipendenze tra moduli', npm, ['run', '-s', 'check:deps-graph']],
  ['file non usati', npm, ['run', '-s', 'check:unused-files']],
  ['controlli scritti a mano', process.execPath, [cli('vitest', 'vitest.mjs'), 'run', 'tests/architecture/designSystemGuard.test.ts', '--reporter=dot']],
  ...(quick ? [
    ['tipi (vue-tsc)', process.execPath, [cli('vue-tsc', 'bin', 'vue-tsc.js'), '--project', '.nuxt/tsconfig.app.json', '--noEmit', '--incremental', 'false']],
    ...(related.length ? [['test dei file cambiati', process.execPath, [cli('vitest', 'vitest.mjs'), 'related', '--run', '--passWithNoTests', '--reporter=dot', ...related]]] : []),
    // owner 21/12: what the pilot sees is checked too - the Storybook photos and accessibility of the stories the
    // changed files can reach; run_visual decides with affectedStoryFiles alone (none touched: nothing started)
    ['foto e accessibilità del catalogo', process.execPath, [join(NUXT, 'scripts', 'run_visual.mjs'), ...changed]],
  ] : []),
]
let failed = 0
for (const [name, cmd, args] of steps) {
  const r = spawnSync(cmd, args, { cwd: NUXT, encoding: 'utf8', shell: process.platform === 'win32' && cmd === npm })
  if (r.status !== 0) {
    failed++
    process.stderr.write(`\n${quick ? 'CONTROLLO RAPIDO' : 'PRE-COMMIT'} frontend: ${name} NON passa\n${(r.stdout || '').slice(-3000)}${(r.stderr || '').slice(-2000)}\n`)
  }
}
const who = quick ? 'CONTROLLO RAPIDO frontend' : 'PRE-COMMIT frontend'
if (failed) process.stderr.write(`\n${who}: ${failed} controlli da correggere.\n`)
else if (quick) process.stdout.write(`${who}: PASS (${steps.length} controlli, ${changed.length} file)\n`)
process.exit(failed ? 1 : 0)
