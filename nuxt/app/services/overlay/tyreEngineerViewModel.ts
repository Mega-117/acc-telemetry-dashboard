import { useI18n, type TranslationKey } from '~/i18n'
import { runtimeText } from '~/services/i18n/runtimeReasons'
// PIP-777: the logger's tyre engineer block (fast_state.tyre_engineer) for the Ctrl+K "Proposta" view.
// The logger decides; this only checks the shape and formats. Anything malformed becomes null.

export type EngineerCompound = 'DRY' | 'WET'

export interface EngineerPressures {
  cold: [number, number, number, number]
  expectedHot: [number, number, number, number] | null
  confidence: string
}

export interface EngineerGridProposal {
  id: string
  compound: EngineerCompound
  pressures: EngineerPressures | null
  ducts: { front: number, rear: number, reason: string, confidence: string } | null
  fuelStartL: number | null
  fuelLaps: number | null
  fuelCappedByTank: boolean
  /** User 01/12 evening: the race fuel split across the stints - the start covers `fuelStartLaps`, the race needs `fuelNeedL`. */
  fuelSplit?: { startLaps: number, needL: number } | null
  /** Owner 06/12: refuelling allowed and stops planned - a P1 the driver moves takes the start fuel with it, even
   *  when Box's own plan carries the whole race (logger `fuel.can_split`). */
  fuelCanSplit?: boolean
  /** Owner 06/12, decision 13: practice/qualifying - the Box panel shows the fuel row (Sessione / Minuti), not the timeline. */
  fuelNotRace?: boolean
  /** User 01/12 evening: the race as a line of minutes for the Box screen (logger strategy.race_timeline). */
  timeline?: EngineerTimeline | null
  stops: number | null
  rulesKnown: boolean
  forecast: 'rain-increasing' | 'rain-decreasing' | null
  plan: EngineerRacePlan | null
}

/** User 01/12: the race plan the logger decided (strategy.race_plan) - one plan, its reason, no choice of three. */
export interface EngineerRacePlan {
  stops: number
  tyres: boolean
  refuel: boolean
  latestMin: number | null
  why: 'none' | 'race' | 'window' | 'fuel'
  /** Prova 01/12: the race forbids refuelling (ACC memory) and the tank does not reach the flag. */
  fuelShort?: boolean
}

function racePlan(raw: unknown): EngineerRacePlan | null {
  const p = obj(raw)
  const stops = num(p?.stops)
  const why = p?.why
  if (!p || stops === null || stops < 0 || !['none', 'race', 'window', 'fuel'].includes(String(why))) return null
  const latest = num(p.latest_min)
  return { stops, tyres: p.tyres === true, refuel: p.refuel === true, latestMin: latest !== null && latest > 0 ? latest : null,
    why: why as EngineerRacePlan['why'], ...(p.fuel_short === true ? { fuelShort: true } : {}) }
}

/** One line for the Box card: what the race plan is and why ("il più tardi possibile" = the owner's rule). */
export function racePlanText(plan: EngineerRacePlan | null): string | null {
  if (!plan) return null
  // Prova 01/12 (Codex): no refuelling allowed and a tank short of the flag - never "fino in fondo".
  if (plan.fuelShort) {
    const short = 'Rifornimento vietato: la benzina non basta fino in fondo.'
    return plan.stops === 0 ? short : `${short} ${racePlanText({ ...plan, fuelShort: false })}`
  }
  if (plan.stops === 0) return 'Nessuna sosta: benzina fino in fondo.'
  const work = plan.tyres && plan.refuel ? 'gomme e benzina' : plan.tyres ? 'gomme' : plan.refuel ? 'benzina' : null
  // With several stops a fuel deadline is the FIRST stop's (the tank runs out), otherwise the last one's.
  const head = plan.stops === 1 ? 'Sosta' : plan.why === 'fuel' ? `${plan.stops} soste, la prima` : `${plan.stops} soste, l'ultima`
  if (plan.latestMin === null) return `${head}${work ? ` (${work})` : ''}: il più tardi possibile.`
  const limit = plan.why === 'window' ? 'fine finestra' : plan.why === 'fuel' ? 'prima che finisca la benzina' : 'prima della fine'
  return `${head}${work ? ` (${work})` : ''}: il più tardi possibile, entro il minuto ${plan.latestMin} (${limit}).`
}

export interface EngineerStopProposal {
  id: string
  reason: string
  compound: EngineerCompound
  tyres: boolean
  tyresRequired: boolean
  /** Review 01/12 late: what the RULES require at this stop (a mandatory stop still owed) - the only "obbligatorio". */
  tyresMandatory: boolean
  fuelMandatory: boolean
  /** Damage on the car: the driver may repair even when Box does not advise it. */
  repairAvailable: boolean
  /** A mandatory stop with nothing to change: the driver only stops in his box (weather sweep 01/12). */
  stopOnly?: boolean
  pressures: EngineerPressures | null
  fuelAddL: number | null
  repair: boolean
  /** Box 29/11: why ("pace", "suspension", "measuring", "none") and the two costs compared. */
  repairWhy: string | null
  repairLossSPerLap: number | null
  repairS: number | null
  rientra: boolean
  optionalTyreExtraS: number | null
}

export interface ActiveRacePlan {
  stops: number[]
  nextIndex: number
  left: number | null
  elapsed: number | null
  window: [number, number] | null
  scheduledOnly: boolean
}

function activeRacePlan(raw: unknown): ActiveRacePlan | null {
  const plan = obj(raw)
  if (!plan || !Array.isArray(plan.stops) || !plan.stops.length || !plan.stops.every(m => typeof m === 'number' && Number.isFinite(m) && m > 0)) return null
  const bounds = Array.isArray(plan.window_min) ? plan.window_min.map(num) : []
  const start = bounds[0], end = bounds[1]
  return {
    stops: plan.stops, nextIndex: num(plan.next_index) ?? 0,
    elapsed: num(plan.elapsed_s), left: num(plan.left_s), scheduledOnly: plan.scheduled_only === true,
    window: start != null && end != null && start >= 0 && end > start ? [start, end] : null,
  }
}

export function remainingRaceClock(s?: number | null) {
  return s == null || s < 0 ? null : [Math.floor(s / 60), Math.floor(s % 60)].map(n => String(n).padStart(2, '0')).join(':')
}

export interface TyreEngineerViewModel {
  activePlan?: ActiveRacePlan | null
  grid: EngineerGridProposal | null
  stop: EngineerStopProposal | null
  refuelRequired: boolean | null
  tyreChangeRequired: boolean | null
  /** Iniziativa 29/11: the rules were read from the game (memory reader): no questions to the driver. */
  rulesFromGame: boolean
  /** The game's rules require a driver change at the mandatory stop (Box adds it). */
  driverSwapRequired: boolean
  stintMinutes: number | null
  /** The race is under way: no grid card, and no stop proposal means no stop is needed now. */
  raceStarted: boolean
  /** PIP-791 (Sol 12/12): our race is over - no "Sosta ora" */
  raceFinished?: boolean
  /** Decision 12 (owner 17/12): no stop needed - nothing mandatory left, fuel to the end, no damage to repair. */
  stopNotNeeded?: boolean
  /** User 01/12 evening: when the driver last said "No" to a stop (ms, box_applied declined record): the pop-up stays closed. */
  declinedAtMs?: number | null
  /** Owner 04/12: the stop proposed now is already written in the game (logger tracker stop_is_set). */
  stopSet?: boolean
  stopWritten?: boolean
  /** What the game accepted for the last stop written (box_applied, stop kind): shown read-only once set. */
  applied?: { tyres: boolean, compound: EngineerCompound | null, fuelL: number, repair: boolean } | null
  /** Review 01/12 late: the race attempt (survives a Suite restart, new with Riavvia): the driver's draft lives with it. */
  raceId?: string | null
  /** Where air/road come from: "gioco" (read now) or the last reading of this race (race menu, UDP down). */
  weatherSource?: string | null
  /** The grid proposal is waiting for something the game has not given yet (grip unknown). */
  gridWaiting?: string | null
  /** Codex 11/12: the race stop is waiting for the game too (grip unknown) - not "no stop needed". */
  stopWaiting?: string | null
}

/** Owner 11/12: the empty Box screen is still loading (the game is in a session, Box has not answered yet): a
 * spinner with these words, never a final sentence that later changes. */
export function engineerEmptyWaiting(engineer: TyreEngineerViewModel | null | undefined, gameLive = false): boolean {
  if (engineer?.raceStarted) return !!engineer.stopWaiting
  return !!engineer?.gridWaiting || gameLive
}

/** 28/11: what the empty Proposta says. In a running race it is "nothing to do now", not "start ACC". */
export function engineerEmptyText(engineer: TyreEngineerViewModel | null | undefined, gameLive = false): string {
  // Review 01/12 late: the game is there but has not said the grip yet - not "start ACC".
  const { t } = useI18n()
  if (engineer?.raceStarted) return engineer.stopWaiting ? t('box.waitingGrip') : t('box.noStopNeeded')
  if (engineer?.gridWaiting) return t('box.waitingGrip')
  // Owner 11/12 (live: "Nessuna proposta: serve ACC in pista" for 1.4 s on the grid): the game is in a session and
  // Box's first proposal is on its way
  return gameLive ? t('box.readingGame') : t('box.noProposal')
}

const num = (v: unknown): number | null => (typeof v === 'number' && Number.isFinite(v) ? v : null)
const bool = (v: unknown): boolean | null => (typeof v === 'boolean' ? v : null)
const obj = (v: unknown): Record<string, unknown> | null => (v && typeof v === 'object' && !Array.isArray(v) ? v as Record<string, unknown> : null)
const compound = (v: unknown): EngineerCompound | null => (v === 'DRY' || v === 'WET' ? v : null)

function four(v: unknown): [number, number, number, number] | null {
  if (!Array.isArray(v) || v.length !== 4) return null
  const out = v.map(num)
  return out.every(x => x !== null) ? out as [number, number, number, number] : null
}

function pressures(raw: unknown): EngineerPressures | null {
  const p = obj(raw)
  const cold = four(p?.cold)
  if (!p || !cold) return null
  return { cold, expectedHot: four(p.expected_hot), confidence: typeof p.confidence === 'string' ? p.confidence : 'none' }
}

function grid(raw: unknown): EngineerGridProposal | null {
  const g = obj(raw)
  const c = compound(g?.compound)
  if (!g || g.status !== 'ready' || typeof g.id !== 'string' || !c) return null
  const d = obj(g.ducts)
  const f = obj(g.fuel)
  return {
    id: g.id,
    compound: c,
    pressures: pressures(g.pressures),
    ducts: d && num(d.front) !== null && num(d.rear) !== null
      ? { front: d.front as number, rear: d.rear as number, reason: String(d.reason ?? ''), confidence: String(d.confidence ?? 'low') }
      : null,
    fuelStartL: num(f?.start_l),
    fuelLaps: num(f?.laps_left),
    fuelCappedByTank: f?.capped_by_tank === true,
    timeline: timeline(g.timeline),
    fuelSplit: f?.split === true && num(f?.start_laps) !== null && num(f?.need_l) !== null
      ? { startLaps: num(f?.start_laps) as number, needL: num(f?.need_l) as number } : null,
    fuelCanSplit: f?.can_split === true,
    fuelNotRace: f?.reason === 'not-race',
    stops: g.stops_known === true && Array.isArray(g.stops) ? g.stops.length : null,
    rulesKnown: g.rules_known === true,
    forecast: g.forecast === 'rain-increasing' || g.forecast === 'rain-decreasing' ? g.forecast : null,
    plan: racePlan(g.plan),
  }
}

function stop(raw: unknown): EngineerStopProposal | null {
  const s = obj(raw)
  const c = compound(s?.compound)
  if (!s || s.status !== 'ready' || typeof s.id !== 'string' || !c) return null
  const options = Array.isArray(s.options) ? s.options.map(obj) : []
  const withTyres = options.find(o => o?.tyres === true)
  const advice = obj(s.repair_advice)
  return {
    repairWhy: typeof advice?.why === 'string' ? advice.why : null,
    repairLossSPerLap: num(advice?.loss_s_per_lap),
    repairS: num(advice?.repair_s),
    id: s.id,
    reason: String(s.reason ?? ''),
    compound: c,
    tyres: s.tyres === true,
    tyresRequired: s.tyres_required === true,
    tyresMandatory: s.tyres_mandatory === true,
    fuelMandatory: s.fuel_mandatory === true,
    repairAvailable: s.repair_available === true || s.repair === true,
    stopOnly: s.stop_only === true,
    pressures: pressures(s.pressures),
    fuelAddL: num(s.fuel_add_l),
    repair: s.repair === true,
    rientra: s.rientra === true,
    optionalTyreExtraS: s.tyres_required === true ? null : num(withTyres?.extra_s),
  }
}

export function normalizeTyreEngineer(raw: unknown): TyreEngineerViewModel | null {
  const e = obj(raw)
  if (!e) return null
  const rules = obj(e.rules)
  return {
    grid: grid(e.grid),
    stop: stop(e.stop),
    refuelRequired: bool(rules?.refuel_required),
    tyreChangeRequired: bool(rules?.tyre_change_required),
    rulesFromGame: rules?.source === 'game',
    driverSwapRequired: obj(obj(e.pit_live)?.rules)?.driver_swap_required === true,
    stintMinutes: num(e.stint_minutes),
    raceStarted: e.race_started === true,
    activePlan: e.race_started === true && !e.race_finished && !e.box_applying ? activeRacePlan(e.active_plan) : null,
    raceFinished: e.race_finished === true,
    stopNotNeeded: e.stop_not_needed === true,
    declinedAtMs: obj(e.box_applied)?.declined === true ? num(obj(e.box_applied)?.at) : null,
    stopSet: e.stop_set === true,
    // PIP-807: a stop was written for this proposal, possibly changed by the driver ("solo benzina")
    stopWritten: e.stop_written === true,
    applied: obj(e.box_applied)?.kind === 'stop'
      ? { tyres: obj(e.box_applied)!.tyres === true, compound: compound(obj(e.box_applied)!.compound),
          fuelL: num(obj(e.box_applied)!.fuel_l) ?? 0, repair: obj(e.box_applied)!.repair === true }
      : null,
    raceId: typeof e.race_id === 'string' ? e.race_id : null,
    weatherSource: typeof obj(e.conditions)?.weather_source === 'string' ? obj(e.conditions)!.weather_source as string : null,
    gridWaiting: obj(e.grid)?.status === 'waiting' ? String(obj(e.grid)?.reason ?? 'waiting') : null,
    stopWaiting: obj(e.stop)?.status === 'waiting' ? String(obj(e.stop)?.reason ?? 'waiting') : null,
  }
}

/** 29.3 -> "29,3" in Italian, "29.3" in English (owner live test 10/12), one decimal as ACC shows it. */
export function psiText(v: number | null | undefined): string {
  if (typeof v !== 'number' || !Number.isFinite(v)) return '—'
  const text = v.toFixed(1)
  return useI18n().locale.value === 'en' ? text : text.replace('.', ',')
}

/**
 * Expected hot pressures in one line. When the four wheels land close together it is one value; when they
 * spread (a cold pressure stopped at the setup minimum, wet tyres on a damp track) it is the real range,
 * never a value only one wheel reaches.
 */
export function hotText(hot: readonly number[] | null | undefined): string {
  if (!hot || hot.length === 0 || hot.some(v => !Number.isFinite(v))) return ''
  const lo = Math.min(...hot), hi = Math.max(...hot)
  return hi - lo < 0.3 ? `a caldo circa ${psiText((lo + hi) / 2)}` : `a caldo ${psiText(lo)}–${psiText(hi)}`
}

export interface GridApplyResult {
  ok?: boolean
  reason?: string
  compound?: { from?: string, to?: string } | null
  ducts?: { ok?: boolean, after?: { rear?: number, front?: number } } | null
  pressures?: { ok?: boolean, reason?: string }
  fuel?: { ok?: boolean, reason?: string, skipped?: boolean, litres?: number, capped?: boolean }
}

/**
 * What the driver reads after "Imposta nel setup": what was written and read back (compound, ducts,
 * pressures, fuel) and what is left to do. In-game 27/11 (practice, no race length): setup written and
 * fuel not computable is a success that names the fuel, not a red failure that hides the rest.
 */
export function gridApplyOutcome(r: GridApplyResult | undefined, g: Pick<EngineerGridProposal, 'compound' | 'fuelStartL'> & { fuelNotRace?: boolean }):
  { text: string, tone: 'ok' | 'error', manual?: true } {
  const { t } = useI18n()
  const parts: string[] = []
  if (r?.compound?.to) parts.push(r.compound.to === 'WET' ? t('box.gridTyresWet') : t('box.gridTyresDry'))
  if (r?.ducts?.ok && r.ducts.after) parts.push(t('box.gridDucts', { front: r.ducts.after.front ?? '—', rear: r.ducts.after.rear ?? '—' }))
  parts.push(t('box.gridPressures'))
  const setup = t('box.gridSetup', { parts: parts.join(', ') })
  if (r?.ok && r.fuel?.skipped) return { text: `${setup} ${t('box.fuelUntouched')}`, tone: 'ok' }
  // Fable 06/12 (decision 13): the outcome always shows the change, "Benzina 30 → 42 L" (pieno when capped).
  if (r?.ok && r.fuel?.reason) return { text: `${setup} ${runtimeText(r.fuel.reason)}${r.fuel.capped ? t('box.fuelCapped') : ''}`, tone: 'ok' }
  if (r?.ok) return { text: `${setup} ${t('box.fuelSet')}`, tone: 'ok' }
  // (Fable 06/12: practice/qualifying with a refused choice says the real reason, below)
  if (r?.pressures?.ok && g.fuelStartL === null && !g.fuelNotRace) {
    // (Codex 09/12: a flag, not the words - the panel used to look for "a mano" in the text, lost in English)
    return { text: `${setup} ${t('box.fuelManual')}`, tone: 'ok', manual: true }
  }
  if (r?.pressures?.ok && r?.fuel?.ok === false) return { text: `${setup} ${t('box.fuelError', { reason: r.fuel.reason ? runtimeText(r.fuel.reason) : t('box.fuelNotSet') })}`, tone: 'error' }
  // Opus/Astra 06/12 (decision 13): the fuel already written stays said when a later step fails
  const fuelDone = r?.fuel?.ok === true && !r.fuel.skipped && r.fuel.reason ? ` ${runtimeText(r.fuel.reason)}` : ''
  return { text: `${runtimeText(r?.reason || r?.pressures?.reason) || t('box.setupNotSet')}${fuelDone}`, tone: 'error' }
}

/** PIP-777: one axle of the brake-duct simulation (desktop-app/runtime/pressure_model/duct_advisor.py). */
export interface DuctAxleAdvice { duct: number, reason: string, brakeMean: number, core: number }
export interface DuctAdvice { front: DuctAxleAdvice, rear: DuctAxleAdvice, warnings: string[] }

function axleAdvice(raw: unknown): DuctAxleAdvice | null {
  const a = obj(raw)
  const duct = num(a?.duct), brakeMean = num(a?.brake_mean), core = num(a?.core)
  if (!a || duct === null || !Number.isInteger(duct) || duct < 0 || duct > 6 || brakeMean === null || core === null) return null
  return { duct, reason: String(a.reason ?? ''), brakeMean, core }
}

/**
 * Box (user 29/11): the pressures Box writes, from the app (engineerSetupApply.boxPressures): slicks from the
 * simulation with the ducts on the car, otherwise the logger's proposal. The panel shows these, not its own.
 */
export interface BoxPressures { cold: [number, number, number, number], expectedHot: [number, number, number, number] | null, source: 'simulation' }
export function normalizeBoxPressures(raw: unknown): BoxPressures | null {
  const p = obj(raw)
  const cold = four(p?.cold)
  // Review 01/12 late (Codex): a stop corrected by the stint just driven comes as "simulation+gara" / "memory+gara";
  // dropping it made the panel send other pressures and the apply refuse "pressures changed" at every try.
  // PIP-789 (owner 10/12, Codex r2): only the formula's pressures - an older desktop's "memory" or "+gara" (learned)
  // numbers are never shown as the formula's.
  if (!p || !cold || p.source !== 'simulation') return null
  return { cold, expectedHot: four(p.expectedHot), source: 'simulation' }
}

export function normalizeDuctAdvice(raw: unknown): DuctAdvice | null {
  const r = obj(raw)
  const front = axleAdvice(r?.front), rear = axleAdvice(r?.rear)
  if (!r || !front || !rear) return null
  return { front, rear, warnings: Array.isArray(r.warnings) ? r.warnings.filter((w): w is string => typeof w === 'string') : [] }
}

const DUCT_REASON_TEXT: Record<string, string> = {
  'cold-tyres': 'chiusi per scaldare le gomme',
  'hot-tyres': 'aperti per raffreddare le gomme',
  'window': 'freni nella loro temperatura migliore',
  'brakes': 'limite dei freni',
}

/** "3 davanti, 3 dietro" and why, with the brake and core temperatures the simulation expects. */
export function ductAdviceText(a: DuctAdvice): { value: string, why: string } {
  const why = a.front.reason === a.rear.reason
    ? DUCT_REASON_TEXT[a.front.reason] ?? ''
    : [`davanti ${DUCT_REASON_TEXT[a.front.reason] ?? ''}`, `dietro ${DUCT_REASON_TEXT[a.rear.reason] ?? ''}`].join('; ')
  return {
    value: `${a.front.duct} davanti, ${a.rear.duct} dietro`,
    why: `${why} · freni ~${Math.round(a.front.brakeMean)}/${Math.round(a.rear.brakeMean)} °C, gomme ~${Math.round(a.front.core)}/${Math.round(a.rear.core)} °C`,
  }
}

/** Duct change in clicks: "chiudi 2", "apri 1", "invariati". */
export function ductText(change: number): string {
  if (change < 0) return `chiudi ${-change}`
  if (change > 0) return `apri ${change}`
  return 'invariati'
}

/** PIP-784 (owner 09/12): why Box proposes the stop, in the interface language; an unknown reason is shown as it is. */
export function stopReasonText(reason: string): string {
  const keys: Record<string, TranslationKey> = { compound: 'box.reason.compound', mandatory: 'box.reason.mandatory', fuel: 'box.reason.fuel',
    tyres: 'box.reason.tyres', planned: 'box.reason.planned', repair: 'box.reason.repair', now: 'box.stopNow' }
  return Object.hasOwn(keys, reason) ? useI18n().t(keys[reason]!) : reason
}

export const STOP_REASON_TEXT: Record<string, string> = {
  compound: 'il grip è cambiato: serve l\'altra mescola',
  mandatory: 'sosta obbligatoria',
  fuel: 'la benzina non basta fino alla fine',
  tyres: 'i tempi calano: le gomme sono finite',
  planned: 'sosta prevista',
  repair: 'il danno costa più della riparazione',
}

/**
 * Box (user 29/11): why the stop repairs or not, from the logger's repair_advice (strategy.repair_advice):
 * the pace lost per lap on the driver's own laps against the seconds of the repair.
 */
export function repairText(stop: Pick<EngineerStopProposal, 'repair' | 'repairWhy' | 'repairLossSPerLap' | 'repairS'>): string {
  const s = (v: number | null) => (v === null ? '—' : `${v.toFixed(1).replace('.', ',')} s`)
  if (stop.repairWhy === 'suspension') return 'sì · sospensioni danneggiate'
  if (stop.repairWhy === 'pace') {
    const loss = stop.repairLossSPerLap === null ? '—' : `${stop.repairLossSPerLap.toFixed(1).replace('.', ',')} s al giro`
    return `${stop.repair ? 'sì' : 'no'} · il danno costa ${loss}, la riparazione ${s(stop.repairS)}`
  }
  if (stop.repairWhy === 'measuring') return 'sì · costo del danno in misura'
  return stop.repair ? 'sì' : 'no'
}

/** User 01/12 evening: the fuel line of the plan when the race fuel is split ("Benzina per 17 giri, il resto alla sosta: 118 L in tutto."). */
export function fuelSplitText(g: Pick<EngineerGridProposal, 'fuelSplit'> | null | undefined): string | null {
  const s = g?.fuelSplit
  if (!s) return null
  return `Benzina per ${Math.floor(s.startLaps)} giri, il resto alla sosta: ${Math.ceil(s.needL)} L in tutto.`
}

export interface EngineerTimeline {
  raceMin: number
  windowMin: [number, number] | null
  stopMin: number[]
  fuelPerMinL: number
  formationL: number
  tankL: number | null
  /** Box's own stops and start litres when the driver's plan replaced them (reset goes back to these). */
  boxStopMin?: number[] | null
  boxStartL?: number | null
  /** One lap in minutes (the reference lap): stops are never closer. */
  lapMin?: number | null
  /** Owner 05/12: how many of the stops (the first ones) are mandatory, i.e. bound to the server's window. */
  windowStops?: number
}

function timeline(raw: unknown): EngineerTimeline | null {
  const t = obj(raw)
  const raceMin = num(t?.race_min), perMin = num(t?.fuel_per_min_l)
  if (!t || raceMin === null || raceMin <= 0 || perMin === null || perMin <= 0) return null
  const w0 = Array.isArray(t.window_min) ? num(t.window_min[0]) : null, w1 = Array.isArray(t.window_min) ? num(t.window_min[1]) : null
  const stops = Array.isArray(t.stop_min) ? t.stop_min.map(num).filter((m): m is number => m !== null && m > 0 && m < raceMin) : []
  return { raceMin, windowMin: w0 !== null && w1 !== null && w1 > w0 ? [w0, w1] : null, stopMin: stops, fuelPerMinL: perMin,
    formationL: num(t.formation_l) ?? 0, tankL: num(t.tank_l), lapMin: num(t.lap_min),
    windowStops: Math.max(0, Math.round(num(t.window_stops) ?? 1)),
    boxStopMin: Array.isArray(t.box_stop_min) ? t.box_stop_min.map(num).filter((m): m is number => m !== null && m > 0 && m < raceMin) : null,
    boxStartL: num(t.box_start_l) }
}

/** User 01/12 evening: the start litres for a first stop at minute `m` (formation lap + m minutes of racing), whole litres, tank-capped. */
export function startFuelForStop(t: EngineerTimeline, m: number): number {
  // + one lap: Sara lets the stop come up to a lap after its minute (end-of-day review 01/12) - same rule as the logger
  const litres = Math.ceil(t.formationL + (Math.max(0, m) + (t.lapMin ?? 0)) * t.fuelPerMinL)
  return t.tankL ? Math.min(litres, Math.floor(t.tankL)) : litres
}
