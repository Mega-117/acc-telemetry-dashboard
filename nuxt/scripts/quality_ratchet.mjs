// Quality ratchets of the frontend (PIP-805, 17/12): old problems stay, new ones are blocked.
//
//   node scripts/quality_ratchet.mjs style-tokens   colors written by hand instead of a variable (Stylelint)
//   node scripts/quality_ratchet.mjs unused-files   files nothing uses (Knip)
//   node scripts/quality_ratchet.mjs deps-graph     no import cycles; services never import components (dependency-cruiser)
//   add --update-baseline to record an improvement (refused if the total grew)
//
// Baselines: quality-baselines/<check>.json, keyed by path with "/" separators. A check that sees nothing, or a tool
// that fails, is a FAIL: an empty scan would otherwise look clean (Codex 17/12).
import { execFileSync } from 'node:child_process'
import { existsSync, mkdirSync, readFileSync, renameSync, writeFileSync } from 'node:fs'
import { dirname, relative, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..')
const BASELINES = resolve(ROOT, 'quality-baselines')
const MIN_STYLE_FILES = 200 // 262 on 17/12
const MIN_GRAPH_MODULES = 400 // 553 on 17/12

export function normalizePath(path) {
  return path.replaceAll('\\', '/').replace(/^\.\//, '')
}

/** Counts per file against the baseline. `unreadable` files keep their baseline count (a parse error is not a fix). */
export function compareCounts(baseline, current, unreadable = []) {
  const worse = []
  const better = []
  for (const [file, count] of Object.entries(current)) {
    const before = baseline[file] ?? 0
    if (count > before) worse.push({ file, before, now: count })
    else if (count < before) better.push({ file, before, now: count })
  }
  for (const [file, before] of Object.entries(baseline)) {
    if (!(file in current) && !unreadable.includes(file)) better.push({ file, before, now: 0 })
  }
  return { worse, better }
}

/** The baseline after an improvement. A file never goes up; problems in new files are accepted only as a move
 * (a renamed file: no more than what vanished from deleted files), so the total never grows. */
export function nextBaseline(baseline, current, unreadable = []) {
  const merged = { ...current }
  for (const file of unreadable) if (file in baseline) merged[file] = baseline[file]
  const sum = (obj, keys) => keys.reduce((s, k) => s + obj[k], 0)
  const grown = Object.keys(merged).filter(f => f in baseline && merged[f] > baseline[f])
  if (grown.length) throw new Error(`file peggiorati: ${grown.join(', ')}`)
  const added = sum(merged, Object.keys(merged).filter(f => !(f in baseline)))
  const vanished = sum(baseline, Object.keys(baseline).filter(f => !(f in merged)))
  if (added > vanished) throw new Error(`problemi nuovi in file nuovi (${added}) oltre quelli spariti (${vanished})`)
  return Object.fromEntries(Object.entries(merged).filter(([, n]) => n > 0).sort(([a], [b]) => a.localeCompare(b)))
}

function loadBaseline(name) {
  const file = resolve(BASELINES, `${name}.json`)
  if (!existsSync(file)) throw new Error(`baseline mancante: quality-baselines/${name}.json (crearla con --update-baseline --init)`)
  return JSON.parse(readFileSync(file, 'utf8')) // a corrupt baseline stops here
}

function saveBaseline(name, data) {
  mkdirSync(BASELINES, { recursive: true })
  const file = resolve(BASELINES, `${name}.json`)
  writeFileSync(`${file}.tmp`, `${JSON.stringify(data, null, 1)}\n`)
  renameSync(`${file}.tmp`, file) // atomic: a half-written baseline never exists
}

async function styleTokens() {
  const { default: stylelint } = await import('stylelint')
  const result = await stylelint.lint({ files: 'app/**/*.{vue,scss}', configFile: resolve(ROOT, 'stylelint.tokens.config.cjs'), cwd: ROOT })
  if (result.results.length < MIN_STYLE_FILES) throw new Error(`Stylelint ha letto solo ${result.results.length} file`)
  const counts = {}
  const unreadable = []
  for (const r of result.results) {
    const file = normalizePath(relative(ROOT, r.source))
    if (r.warnings.some(w => w.rule === 'CssSyntaxError')) unreadable.push(file)
    const n = r.warnings.filter(w => w.rule === 'scale-unlimited/declaration-strict-value').length
    if (n) counts[file] = n
  }
  return { counts, unreadable, seen: result.results.length }
}

function unusedFiles() {
  let out
  try {
    out = execFileSync(process.execPath, [resolve(ROOT, 'node_modules/knip/bin/knip.js'), '--no-progress', '--reporter', 'json', '--include', 'files'],
      { cwd: ROOT, encoding: 'utf8', maxBuffer: 64 * 1024 * 1024 })
  } catch (error) {
    out = error.stdout // knip exits 1 when it finds something; the JSON decides
    if (!out) throw new Error(`Knip non è partito: ${error.message}`)
  }
  const data = JSON.parse(out)
  if (!Array.isArray(data.files)) throw new Error('Knip: output senza elenco dei file')
  return { counts: Object.fromEntries(data.files.map(f => [normalizePath(f), 1])), unreadable: [], seen: data.files.length }
}

function depsGraph() {
  let out
  try {
    out = execFileSync(process.execPath, [resolve(ROOT, 'node_modules/dependency-cruiser/bin/dependency-cruise.mjs'), 'app',
      '--config', resolve(ROOT, '.dependency-cruiser.cjs'), '--output-type', 'json'], { cwd: ROOT, encoding: 'utf8', maxBuffer: 256 * 1024 * 1024 })
  } catch (error) {
    out = error.stdout
    if (!out) throw new Error(`dependency-cruiser non è partito: ${error.message}`)
  }
  const data = JSON.parse(out)
  const modules = data.summary?.totalCruised ?? 0
  if (modules < MIN_GRAPH_MODULES) throw new Error(`dependency-cruiser ha visto solo ${modules} moduli`)
  const unresolved = (data.modules ?? []).flatMap(m => m.dependencies.filter(d => d.couldNotResolve && d.module.startsWith('~')).map(d => `${m.source} -> ${d.module}`))
  if (unresolved.length) throw new Error(`alias non risolti: ${unresolved.slice(0, 5).join('; ')}`)
  const counts = {}
  for (const v of data.summary.violations ?? []) counts[`${v.rule.name}: ${normalizePath(v.from)} -> ${normalizePath(v.to)}`] = 1
  return { counts, unreadable: [], seen: modules }
}

const CHECKS = { 'style-tokens': styleTokens, 'unused-files': unusedFiles, 'deps-graph': depsGraph }

async function main(argv) {
  const [name, ...flags] = argv
  if (!CHECKS[name]) {
    console.error(`uso: quality_ratchet.mjs <${Object.keys(CHECKS).join('|')}> [--update-baseline [--init]]`)
    return 2
  }
  const { counts, unreadable, seen } = await CHECKS[name]()
  if (flags.includes('--update-baseline')) {
    const next = flags.includes('--init') && !existsSync(resolve(BASELINES, `${name}.json`)) ? counts : nextBaseline(loadBaseline(name), counts, unreadable)
    saveBaseline(name, next)
    console.log(`[RATCHET] ${name}: baseline ${Object.values(next).reduce((s, n) => s + n, 0)} (${seen} analizzati)`)
    return 0
  }
  const baseline = loadBaseline(name)
  const { worse, better } = compareCounts(baseline, counts, unreadable)
  for (const file of unreadable) console.log(`[RATCHET] ${name}: non leggibile, conta la baseline: ${file}`)
  for (const w of worse) console.log(`[RATCHET] ${name}: PEGGIORATO ${w.file} ${w.before} -> ${w.now}`)
  if (better.length) console.log(`[RATCHET] ${name}: ${better.length} migliorati (npm run ... -- --update-baseline per registrarli)`)
  const total = Object.values(counts).reduce((s, n) => s + n, 0)
  console.log(`[RATCHET] ${name}: ${worse.length ? 'FAIL' : 'PASS'} (${total} rimasti, ${seen} analizzati)`)
  return worse.length ? 1 : 0
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  main(process.argv.slice(2)).then(code => process.exit(code), (error) => {
    console.error(`[RATCHET] ERRORE: ${error.message}`)
    process.exit(2)
  })
}
