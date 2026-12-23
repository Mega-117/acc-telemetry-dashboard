// Quality ratchets of the frontend (PIP-805, 17/12): old problems stay, new ones are blocked.
//
//   node scripts/quality_ratchet.mjs style-tokens   colors written by hand instead of a variable (Stylelint)
//   node scripts/quality_ratchet.mjs unused-files   files nothing uses (Knip)
//   node scripts/quality_ratchet.mjs deps-graph     no import cycles; services never import components (dependency-cruiser)
//   add --update-baseline to record an improvement (refused if a file got worse; new paths need --accept-new)
//
// Baselines: quality-baselines/<check>.json, keyed by path with "/" separators. A check that sees nothing, or a tool
// that fails, is a FAIL: an empty scan would otherwise look clean (Codex 17/12).
import { execFileSync } from 'node:child_process'
import { existsSync, globSync, mkdirSync, readFileSync, realpathSync, renameSync, writeFileSync } from 'node:fs'
import { dirname, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..')
const BASELINES = resolve(ROOT, 'quality-baselines')
const MIN_STYLE_FILES = 200 // 262 on 17/12
const MIN_GRAPH_MODULES = 400 // 791 on 17/12
const WATCHED_DIRS = ['app/services/', 'app/repositories/', 'app/utils/', 'app/components/', 'app/pages/']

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
  // A file the tool cannot read was not checked this time: never a pass, even if the baseline knows it (Opus and
  // Codex 17/12). The baseline keeps its old count; the check fails until the file reads again.
  for (const file of unreadable) worse.push({ file, before: baseline[file] ?? 0, now: 'illeggibile' })
  return { worse, better }
}

/** The baseline after an improvement: a file never goes up. A path the baseline does not know (a new file, or a
 * renamed one) enters only with acceptNew, an explicit decision: moving the budget of a fixed file to an unrelated
 * new one would absorb a new problem (Codex 17/12). */
export function nextBaseline(baseline, current, unreadable = [], acceptNew = false) {
  // nothing is recorded while a file cannot be read: the update would rest on a scan that did not happen
  if (unreadable.length) throw new Error(`file illeggibili: ${unreadable.join(', ')}`)
  const merged = { ...current }
  const grown = Object.keys(merged).filter(f => f in baseline && merged[f] > baseline[f])
  if (grown.length) throw new Error(`file peggiorati: ${grown.join(', ')}`)
  const added = Object.keys(merged).filter(f => !(f in baseline) && merged[f] > 0)
  if (added.length && !acceptNew) throw new Error(`percorsi nuovi (rinomina o problema nuovo): ${added.join(', ')}; con --accept-new se è una decisione`)
  return Object.fromEntries(Object.entries(merged).filter(([, n]) => n > 0).sort(([x], [y]) => x.localeCompare(y)))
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

/** One file as Stylelint sees it with Linux line endings. 23/12: with CRLF the rule misses a color in a value that holds // notes on
 * several lines, so the same commit counted 14 on the owner's PC and 15 on GitHub, and the site was not deployed. */
export async function lintStyles(stylelint, file, text) {
  const { results } = await stylelint.lint({ code: text.replaceAll('\r\n', '\n'), codeFilename: resolve(ROOT, file),
    configFile: resolve(ROOT, 'stylelint.tokens.config.cjs'), cwd: ROOT })
  return results[0]
}

async function styleTokens() {
  const { default: stylelint } = await import('stylelint')
  const files = globSync('app/**/*.{vue,scss}', { cwd: ROOT }).map(normalizePath)
  if (files.length < MIN_STYLE_FILES) throw new Error(`Stylelint ha letto solo ${files.length} file`)
  const counts = {}
  const unreadable = []
  for (const file of files) {
    const r = await lintStyles(stylelint, file, readFileSync(resolve(ROOT, file), 'utf8'))
    if (r.warnings.some(w => w.rule === 'CssSyntaxError')) unreadable.push(file)
    const n = r.warnings.filter(w => w.rule === 'scale-unlimited/declaration-strict-value').length
    if (n) counts[file] = n
  }
  return { counts, unreadable, seen: files.length }
}

// A file kept unused on purpose: if Knip does not report it, Knip did not really analyze the project (Codex 17/12).
/**
 * Gate 21/12 (2nd full run red, alone green): a reading taken while `.nuxt` is being rewritten (Nuxt dev running beside
 * the gate) loses the pages as entry points and lists every component they use. A worsening counts only from two
 * identical readings (Astra + Opus 21/12: never a mix of two readings, which could drop a real finding); the first two
 * readings, or one of them and a third. No two alike: the check cannot conclude and fails.
 */
export function agreedReading(readings) {
  const key = (counts) => JSON.stringify(Object.entries(counts).sort(([a], [b]) => a.localeCompare(b)))
  for (let i = 0; i < readings.length; i++)
    for (let j = i + 1; j < readings.length; j++)
      if (key(readings[i]) === key(readings[j])) return readings[i]
  return null
}

export const KNIP_CANARY = 'app/qualityRatchetCanary.ts' // outside the auto-import folders (Codex 17/12)

function unusedFiles() {
  let out
  try {
    out = execFileSync(process.execPath, [resolve(ROOT, 'node_modules/knip/bin/knip.js'), '--no-progress', '--reporter', 'json', '--include', 'files'],
      { cwd: ROOT, encoding: 'utf8', maxBuffer: 64 * 1024 * 1024 })
  } catch (error) {
    // Knip exits 1 when it finds something (the JSON decides); any other code is a failure of the tool
    if (error.status !== 1 || !error.stdout) throw new Error(`Knip non è riuscito (exit ${error.status}): ${error.message}`)
    out = error.stdout
  }
  const data = JSON.parse(out)
  if (!Array.isArray(data.files)) throw new Error('Knip: output senza elenco dei file')
  const files = data.files.map(normalizePath)
  if (!files.includes(KNIP_CANARY)) throw new Error(`Knip non ha segnalato il file sentinella ${KNIP_CANARY}: analisi non avvenuta`)
  const real = files.filter(f => f !== KNIP_CANARY)
  return { counts: Object.fromEntries(real.map(f => [f, 1])), unreadable: [], seen: real.length }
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
  const unresolved = (data.modules ?? []).flatMap(m => m.dependencies.filter(d => d.couldNotResolve && /^(~|@\/)/.test(d.module)).map(d => `${m.source} -> ${d.module}`))
  if (unresolved.length) throw new Error(`alias non risolti: ${unresolved.slice(0, 5).join('; ')}`)
  // the rules watch these folders: each must really be in the graph, or a rule could pass on nothing (Codex 17/12)
  const sources = (data.modules ?? []).map(m => normalizePath(m.source))
  const missing = WATCHED_DIRS.filter(dir => !sources.some(src => src.startsWith(dir)))
  if (missing.length) throw new Error(`cartelle non analizzate: ${missing.join(', ')}`)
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
    const next = flags.includes('--init') && !existsSync(resolve(BASELINES, `${name}.json`)) ? counts : nextBaseline(loadBaseline(name), counts, unreadable, flags.includes('--accept-new'))
    saveBaseline(name, next)
    console.log(`[RATCHET] ${name}: baseline ${Object.values(next).reduce((s, n) => s + n, 0)} (${seen} analizzati)`)
    return 0
  }
  const baseline = loadBaseline(name)
  let { worse, better } = compareCounts(baseline, counts, unreadable)
  let current = counts
  if (worse.length && name === 'unused-files') {
    console.log(`[RATCHET] ${name}: ${worse.length} peggiorati alla prima lettura, letture di conferma`)
    const readings = [counts, (await CHECKS[name]()).counts]
    if (!agreedReading(readings)) readings.push((await CHECKS[name]()).counts)
    const agreed = agreedReading(readings)
    if (!agreed) throw new Error('tre letture di Knip tutte diverse: .nuxt cambia sotto il controllo, rilanciare a Nuxt dev fermo')
    current = agreed
    ;({ worse, better } = compareCounts(baseline, current, unreadable))
  }
  for (const file of unreadable) console.log(`[RATCHET] ${name}: non leggibile, conta la baseline: ${file}`)
  for (const w of worse) console.log(`[RATCHET] ${name}: PEGGIORATO ${w.file} ${w.before} -> ${w.now}`)
  if (better.length) console.log(`[RATCHET] ${name}: ${better.length} migliorati (npm run ... -- --update-baseline per registrarli)`)
  const total = Object.values(current).reduce((s, n) => s + n, 0)
  console.log(`[RATCHET] ${name}: ${worse.length ? 'FAIL' : 'PASS'} (${total} rimasti, ${seen} analizzati)`)
  return worse.length ? 1 : 0
}

// Codex 17/12: through the junction argv[1] and import.meta.url are two spellings of the same file; compared as
// they were, the check exited 0 without running. Compare the real paths.
const isMain = (() => {
  try { return !!process.argv[1] && realpathSync(resolve(process.argv[1])) === realpathSync(fileURLToPath(import.meta.url)) }
  catch { return false }
})()
if (isMain) {
  main(process.argv.slice(2)).then(code => process.exit(code), (error) => {
    console.error(`[RATCHET] ERRORE: ${error.message}`)
    process.exit(2)
  })
}
