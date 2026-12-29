#!/usr/bin/env node
// Owner 21/12 (three levels of checks, PIP-809): the frontend checks that take seconds run at every commit that
// touches nuxt/, so a form error (a file over 550 lines, a colour written by hand, a control written by hand, a broken
// import) is refused when it is written, not 20 minutes later in the gate. Only errors block; warnings stay a report.
//   node nuxt/scripts/precommit_fast.mjs        (run by the pre-commit hook, from the repository root)
// Level 2, the quick check at the end of a group of changes (1-3 minutes): the same checks plus the type check, the
// tests of the changed files only (vitest related) and the catalog photos of the stories they can change - what the targeted gate runs instead of the whole frontend CI.
//   node nuxt/scripts/precommit_fast.mjs --quick nuxt/app/a.vue nuxt/app/b.ts ...   (paths from the repository root)
import { execFileSync, spawn } from 'node:child_process'
import { existsSync } from 'node:fs'
import { dirname, join, relative } from 'node:path'
import { fileURLToPath } from 'node:url'
import { availableParallelism } from 'node:os'
import { CHECK_DIR } from './checkBuildDir.mjs'
import { runPhases } from './runPool.mjs'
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
const PHOTOS = 'foto e accessibilità del catalogo'
const PREPARE = 'import automatici' // it writes the types the others read (checkBuildDir.mjs): first, alone
const guards = [
  ...(lintable.length ? [['lint (errori)', process.execPath, [cli('eslint', 'bin', 'eslint.js'), '--quiet', '--no-warn-ignored', ...lintable]]] : []),
  ['stili', npm, ['run', '-s', 'check:styles']],
  [PREPARE, npm, ['run', '-s', 'check:auto-imports']],
  ['colori dai token', npm, ['run', '-s', 'check:style-tokens']],
  ['dipendenze tra moduli', npm, ['run', '-s', 'check:deps-graph']],
  ['file non usati', npm, ['run', '-s', 'check:unused-files']],
  ['controlli scritti a mano', process.execPath, [cli('vitest', 'vitest.mjs'), 'run', 'tests/architecture/designSystemGuard.test.ts', '--reporter=dot']],
  // PIP-828 (29/12): the structure contracts of the full plan (ci-checks.json «pipeline», about 3 s), with its very
  // command. On 28/12 the quick check passed and the full gate stopped there, after the publication had started.
  ['contratti di struttura', 'pwsh', ['-NoProfile', '-NonInteractive', '-File', 'scripts/check_fe_pipeline.ps1']],
]
const expensive = quick ? [
  ['tipi (vue-tsc)', process.execPath, [cli('vue-tsc', 'bin', 'vue-tsc.js'), '--project', `${CHECK_DIR}/tsconfig.app.json`, '--noEmit', '--incremental', 'false']],
  ...(related.length ? [['test dei file cambiati', process.execPath, [cli('vitest', 'vitest.mjs'), 'related', '--run', '--passWithNoTests', '--reporter=dot', ...related]]] : []),
  // owner 21/12: what the pilot sees is checked too - the Storybook photos and accessibility of the stories the
  // changed files can reach; run_visual decides with affectedStoryFiles alone (none touched: nothing started)
  ...(process.argv.includes('--full-visual-scheduled') || process.argv.includes('--visual-scheduled') ? [] : [[PHOTOS, process.execPath, [join(NUXT, 'scripts', 'run_visual.mjs'), ...changed]]]),
] : []
// Owner 21/12 (faster checks, same checks): each one is its own process and only reads the sources, so they run side by
// side; one after the other they took 438 s inside the gate. The photos stay alone, last: under load Storybook answers
// late and gives false reds (21/12).
const workers = Math.max(1, Math.min(4, Math.floor(availableParallelism() / 4)))
const run = ([name, cmd, args]) => new Promise((resolve) => {
  const started = Date.now()
  let output = ''
  const child = spawn(cmd, args, { cwd: NUXT, shell: process.platform === 'win32' && cmd === npm, stdio: ['ignore', 'pipe', 'pipe'] })
  for (const stream of [child.stdout, child.stderr]) stream.setEncoding('utf8').on('data', (text) => { output = (output + text).slice(-5000) })
  const done = code => resolve({ name, code, output, seconds: ((Date.now() - started) / 1000).toFixed(1) })
  child.on('error', (error) => { output += String(error); done(1) })
  child.on('close', done) // a process ended by a signal has code null: not 0, so not a pass
})
const phases = [
  guards.filter(([name]) => name === PREPARE),
  guards.filter(([name]) => name !== PREPARE),
  expensive.filter(([name]) => name !== PHOTOS),
  expensive.filter(([name]) => name === PHOTOS),
]
const { results, skipped } = await runPhases(phases, workers, run, !quick || process.argv.includes('--diagnostic'), ({ name, output }) => {
  process.stderr.write(`\n${quick ? 'CONTROLLO RAPIDO' : 'PRE-COMMIT'} frontend: ${name} NON passa\n${output}\n`)
})
if (skipped.length) process.stderr.write(`NON ESEGUITI: ${skipped.map(([name]) => name).join(', ')}\n`)
const failed = results.filter(r => r.code !== 0).length
if (quick) process.stdout.write(`TEMPI: ${results.map(r => `${r.name} ${r.seconds}s`).join(', ')}\n`)
const who = quick ? 'CONTROLLO RAPIDO frontend' : 'PRE-COMMIT frontend'
if (failed) process.stderr.write(`\n${who}: ${failed} controlli da correggere.\n`)
else if (quick) process.stdout.write(`${who}: PASS (${results.length} controlli, ${changed.length} file)\n`)
process.exitCode = failed || skipped.length ? 1 : 0
