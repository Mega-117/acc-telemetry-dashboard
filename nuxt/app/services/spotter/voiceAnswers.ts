import {
  FIXED, PENALTY_PIECES, ckFuelMinutesPiece, fuelAddPiece, rainChangePiece, rainNowPiece, gapWords as spokenGap, lapsLeftPiece, minutesPiece, paceWords, piece, stopInPiece,
  stopPartsPiece, stopsPiece,
} from './answerPieces'

// PIP-801 (owner 14/12): the spotter's answer to a question the driver asked by voice (push-to-talk).
// Pure: the question (logger_core/voice_commands/intents.py ids) + what the audio window knows (fast state, standings)
// -> one short sentence, or a "non lo so" when the data is not there (never an invented number).
// Decided 14/12: "quello davanti/dietro" = in the standings; "quanto gira" = recent pace (here the last valid lap,
// the only lap time the standings carry); "devo spingere?" = "spingi" or "gestisci" with the reason.

export type AnswerLang = 'it' | 'en'

export interface RivalView {
  position: number, laps: number, spline: number, lastLapMs: number | null, inPit: boolean
  /** Physical gap from my car as the standings publish it (race_state relative gaps): + ahead, - behind, ms. */
  gapMs?: number | null
  /** Whole laps between us when we are not on the same lap (sign as gapMs). */
  gapLaps?: number | null
  /** The gap is the logger's distance estimate, not a measured crossing. */
  gapEstimated?: boolean
  /** No news from this car for more than 5 s: its place on track is old (Sol 14/12). */
  stale?: boolean
  /** How old this car's place is, ms (the logger's stamp against now). */
  ageMs?: number | null
}

export interface AnswerData {
  me: RivalView | null
  cars: RivalView[]                    // every other car of the session
  /** Cars in the standings, me included, even those without a position yet (Sol 14/12: "nobody behind" only when I am last of them). */
  carCount?: number | null
  /** A race (laps ahead / behind mean doubling); false in practice and qualifying, null when not known (Astra 14/12). */
  isRace?: boolean | null
  /** The leader crossed the line after the clock's zero: the others end at their next crossing (logger, Sol 14/12). */
  leaderFinished?: boolean | null
  myLapMs: number | null               // my reference lap (last valid, else best)
  /** Where my car is in the lap, 0..1 (the fast state's, else the standings'). */
  lapFraction?: number | null
  lapsLeft: number | null
  timeLeftMs: number | null
  fuelLapsLeft: number | null
  tyres: Array<{ pressurePsi?: number | null, coreTempC?: number | null, pressureLossPsi?: number | null,
    brakeTempC?: number | null, padLifePct?: number | null }>
  penalty: number | null               // ACC's penalty type (0 = none, null = not known)
  missingStops: number | null          // mandatory stops still owed (255 = none in this race, null = not known)
  /** SARA-RISPOSTA-01: the game's live data was not fresh when the question was answered (every datum unknown). */
  stale?: boolean
  /** SARA-RISPOSTA-02: the worst body zone and suspension corner, percent (null = not known). */
  damage?: { body: number | null, suspension: number | null } | null
  /** PIP-807 phase 2: ACC rain levels 0-5 now, in 10 and in 30 minutes (null = not known). */
  rain?: { now: number | null, in10: number | null, in30: number | null } | null
  /** PIP-807: Box - the stop proposed, whether it is set in the game (the tracker's stop_set) and what, the next planned stop. */
  box?: {
    stop: { fuelAddL: number | null, tyres: boolean, repair: boolean } | null
    stopSet: boolean
    /** a stop written for this proposal, maybe changed by the driver (tracker stop_written, Codex Astra 16/12) */
    stopWritten?: boolean
    applied: { fuelL: number, tyres: boolean, repair: boolean } | null
    nextStopInMin: number | null
  } | null
}

// PIP-801 (owner 20/12): the Ctrl+K orders by voice, run by main exactly as their buttons; owner 21/12: Sara says the
// outcome in one sentence (ctrlkCommandAnswer), "fammi il pieno" added
export const CTRLK_COMMANDS = new Set(['ck_pressure_fix', 'ck_fuel_session', 'ck_fuel_minutes', 'ck_pressure_estimate',
  'ck_pitwall_open', 'ck_pitwall_close', 'ck_fuel_full'])

/** What main answered to a Ctrl+K voice order (desktop-app main.js runVoiceCtrlKCommand). */
export interface CtrlKOutcome { outcome: string, code?: string, fuel?: string, minutes?: number, capped?: boolean, open?: boolean, opening?: boolean }

const CTRLK_REFUSALS: Record<string, keyof typeof FIXED.it> = {
  'pressure-not-ready': 'ckPressureNotReady', moving: 'ckOnlyStopped', 'paused-on-track': 'ckPaused', 'not-live': 'ckNoData',
  'state-unreadable': 'ckSetupUnreadable', busy: 'ckBusy', 'automation-running': 'ckBusy',
  'session-not-qualify-race': 'ckSessionOnly', 'not-gt3': 'ckNotGt3', 'estimate-unavailable': 'ckEstimateUnavailable',
  'pitwall-unavailable': 'ckPitwallUnavailable', 'no-minutes': 'ckNoMinutes', 'tank-unknown': 'ckTankUnknown',
  'fuel-plan-unavailable': 'ckFuelUnavailable', 'pressure-changed': 'ckPressureChanged',
}
// Not the driver's order (no press of the talk key, another session, signed out): Sara says nothing
const CTRLK_SILENT = new Set(['no-press', 'stale', 'auth', 'not-a-command'])

/** Owner 21/12 (decisions/2026-12-21-sara-esito-comandi-ctrlk.md): the one sentence for a Ctrl+K voice order; '' = silent. */
export function ctrlkCommandAnswer(intent: string, ctrlk: CtrlKOutcome | null | undefined, lang: AnswerLang): string {
  const F = FIXED[lang]
  if (!ctrlk || ctrlk.outcome === 'demo') return ''
  if (ctrlk.outcome === 'declined') return F.ckPressureDeclined                 // "no" to the pressure question
  if (ctrlk.outcome === 'unchanged') return ctrlk.opening ? F.ckPitwallOpening : ctrlk.open === false ? F.ckPitwallAlreadyClosed : ctrlk.open === true ? F.ckPitwallAlreadyOpen : ''
  if (ctrlk.outcome === 'refused') return CTRLK_SILENT.has(ctrlk.code ?? '') ? '' : F[CTRLK_REFUSALS[ctrlk.code ?? ''] ?? 'boxFailed']
  if (ctrlk.outcome !== 'done') return F.boxFailed
  switch (intent) {
    case 'ck_pressure_fix': return F.ckPressureDone
    case 'ck_pressure_estimate': return F.ckEstimateDone
    case 'ck_fuel_full': return F.ckFuelFull
    case 'ck_fuel_session': return ctrlk.capped ? F.ckFuelCapped : F.ckFuelSession
    case 'ck_fuel_minutes': return Number.isInteger(ctrlk.minutes) && ctrlk.minutes! >= 1 && ctrlk.minutes! <= 180
      ? ckFuelMinutesPiece(ctrlk.minutes!, lang) : F.boxFailed
    case 'ck_pitwall_open': return ctrlk.opening ? F.ckPitwallOpening : F.ckPitwallOpen
    case 'ck_pitwall_close': return F.ckPitwallClosed
    default: return ''
  }
}
/** PIP-807: the commands that act in the game (main runs them; the answer is the outcome, never "ripeti"-able). */
export const BOX_COMMANDS = new Set(['box_set', 'box_decline', 'box_no_tyres', 'box_fuel_only', 'box_repair', 'box_no_repair',
  'box_now', 'box_yes', 'box_no'])

/** PIP-807: what main answered to a Box command (desktop-app main.js runVoiceBoxCommand). */
export interface BoxOutcome { outcome: string, code?: string }

const BOX_REFUSALS: Record<string, keyof typeof FIXED.it> = {
  'no-stop': 'boxNoStop', 'already-set': 'boxAlreadySet', 'mandatory-tyres': 'boxTyresMandatory',
  'nothing-to-repair': 'boxNothingToRepair', 'no-question': 'boxNoQuestion', stale: 'boxStale', busy: 'boxBusy',
  'not-race': 'boxNotRace', 'not-needed': 'boxNotNeeded',
}

/** The spoken answer to a Box command; '' when Sara already speaks (the stop being set says "ricevuto" and the outcome). */
export function boxCommandAnswer(box: BoxOutcome | null | undefined, lang: AnswerLang): string {
  const F = FIXED[lang]
  switch (box?.outcome) {
    case 'applying': return ''
    case 'declined': return F.boxDeclined
    // decision 9b (owner 17/12, Opus r4): "Sosta ora" is written by Box - main says the one "ricevuto" and the outcome
    case 'stop-now': return ''
    case 'refused': return F[BOX_REFUSALS[box.code ?? ''] ?? 'boxFailed']
    default: return F.boxFailed
  }
}

// PIP-807 (owner 16/12): every answer is made of whole pieces with the numbers in words (answerPieces.ts); positions
// as words ("quinto", never "P5"); tyre and brake questions removed.
const say = (lang: AnswerLang, it: string, en: string) => lang === 'it' ? it : en
// SARA-RISPOSTA-01 (owner 16/12 night): "ancora non lo so" always says, in the diary, which datum was missing
let missingDatum: string | null = null
const unknown = (lang: AnswerLang, why: string) => { missingDatum = why; return FIXED[lang].unknown }

/** The standings neighbour; null when I am first/last - undefined when it should be there but is not known. */
function neighbour(data: AnswerData, offset: -1 | 1): RivalView | null | undefined {
  if (!data.me) return undefined
  const wanted = data.me.position + offset
  const found = data.cars.find(c => c.position === wanted)
  if (found) {
    // Astra 14/12: the gap is physical - a rival almost a lap ahead in the race can be just behind on the track. A sign
    // that does not match the standings is not this race gap: kept as not known.
    const wrongSide = typeof found.gapMs === 'number' && (offset === -1 ? found.gapMs < 0 : found.gapMs > 0)
    return wrongSide ? { ...found, gapMs: null } : found
  }
  if (offset === -1 && data.me.position === 1) return null
  if (offset === 1 && typeof data.carCount === 'number' && data.me.position >= data.carCount) return null
  return undefined                                 // (Sol 14/12: P5 with P4 missing is not "sei primo")
}

/** The measured gap to a rival as said on the radio; undefined when not published (never estimated from the map). */
function rivalGap(rival: RivalView, lang: AnswerLang): string | null | undefined {
  if (typeof rival.gapLaps === 'number' && rival.gapLaps !== 0) {
    const n = Math.abs(rival.gapLaps)
    return n === 1 ? say(lang, 'un giro', 'one lap') : n === 2 ? say(lang, 'due giri', 'two laps') : say(lang, 'più di due giri', 'more than two laps')
  }
  if (typeof rival.gapMs !== 'number') return undefined
  return spokenGap(rival.gapMs, lang)
}

/** Seconds a lap the rival is faster than me (+) or slower (-), from both last valid laps; null without them. */
function rivalFaster(data: AnswerData, rival: RivalView | null | undefined): number | null {
  if (!rival?.lastLapMs || !data.me?.lastLapMs) return null
  return data.me.lastLapMs - rival.lastLapMs
}

/** Laps still to drive: the lap counter, or the clock at my pace in a timed race; null when neither is known. */
const LINE_ZONE = 0.05
/** Laps still to drive. A timed race counts from where the car is, like "Benzina sessione"
 *  (logger_core/tyre_engineer/strategy.py laps_left): the lap in progress to the line, then whole laps until the one
 *  that starts with the clock above zero (Sol 14/12: Spa half way round, 9:05 left, 2:18 laps = 4.5, not 4). */
function lapsFrom(rest: number, left: number, pace: number): number {
  return left <= rest * pace ? rest : rest + Math.ceil((left - rest * pace) / pace)
}

/** The latest moment the leader can finish (his first crossing at or after the clock's zero), his next crossing being
 *  anywhere in [earliestMs, latestMs]. Exact over the whole interval (Sol 14/12: three samples missed the worst case):
 *  a crossing just before the zero means one more lap for him - the finish then is one lap after the zero. */
function latestLeaderFinish(earliestMs: number, latestMs: number, left: number, lapMs: number): number {
  const finishAt = (t: number) => {
    let x = t
    while (x < 0) x += lapMs
    return x >= left ? x : x + Math.ceil((left - x) / lapMs) * lapMs
  }
  let worst = finishAt(latestMs)
  // some crossing in the interval may fall just short of the zero: its finish is a lap later, ~ left + lapMs
  for (let k = -1; k <= Math.ceil((left - earliestMs) / lapMs) + 1; k++) {
    if (earliestMs + k * lapMs < left && left <= latestMs + k * lapMs) worst = Math.max(worst, left + lapMs)
  }
  return worst
}

/** The earliest moment the leader can finish: a crossing right at the zero ends it at once (Sol 14/12). */
function earliestLeaderFinish(earliestMs: number, latestMs: number, left: number, lapMs: number): number {
  // (Astra 14/12: past the zero a crossing already behind us - his place older than his gap to the line - may have been
  // the finish, its packet not here yet: the earliest finish is now)
  if (left <= 0 && earliestMs <= 0) return 0
  const finishAt = (t: number) => {
    let x = t
    while (x < 0) x += lapMs
    return x >= left ? x : x + Math.ceil((left - x) / lapMs) * lapMs
  }
  let best = finishAt(earliestMs)
  for (let k = -1; k <= Math.ceil((left - earliestMs) / lapMs) + 1; k++) {
    if (earliestMs + k * lapMs < left && left <= latestMs + k * lapMs) best = Math.min(best, left)
  }
  return best
}

/** Laps until my first crossing after the leader's finish: a timed race ends for me there, not at my own clock. */
function lapsAfterFinish(rest: number, pace: number, finishMs: number): number {
  const first = rest * pace
  return rest + (first > finishMs ? 0 : Math.floor((finishMs - first) / pace) + 1)
}

/** The laps still to drive, as a range when it cannot be known exactly (Sol 14/12):
 *  - near the line (last few % of the lap) ACC may already count the lap done, or not: the rest of this lap, or a whole one;
 *  - in a timed race a car that is not the leader ends at its first crossing after the leader's finish: one more lap
 *    possible (counted from the leader's place and pace when known, else one more lap);
 *  Fuel and push are judged on this range: "arrivi" / "no threat" only when it holds for the most laps. */
function lapsRange(data: AnswerData): { low: number, high: number } | null {
  if (data.lapsLeft !== null && data.lapsLeft > 0) return { low: data.lapsLeft, high: data.lapsLeft }
  if (data.timeLeftMs === null || !data.myLapMs) return null
  // (Sol 14/12: at zero the lap in progress is still to drive - like strategy.py, the clock clamps at 0)
  const pace = data.myLapMs, left = Math.max(0, data.timeLeftMs)
  const f = data.lapFraction ?? data.me?.spline
  if (typeof f !== 'number' || !(f >= 0 && f < 1)) {
    if (left <= 0) return null
    const n = Math.ceil(left / pace)
    return { low: n, high: data.me?.position === 1 || data.isRace === false ? n : Infinity }   // where I am in the lap not known either
  }
  const rests = 1 - f < LINE_ZONE ? [1 - f, 1] : [1 - f]   // strategy.py's line zone: either, never chosen blindly
  const own = rests.map(r => lapsFrom(r, left, pace))
  let worst = own
  let fewest = own
  // (Sol 14/12: only a race ends with the leader - practice and qualifying end at the clock for everyone)
  if (data.isRace !== false && data.me?.position !== 1 && data.leaderFinished !== true) {
    const lead = data.cars.find(c => c.position === 1)
    // (Astra 14/12: only with the leader's own valid lap - my pace for his could move his crossing past the zero)
    // His place is moved on by its age, and +-1 s of doubt either way: a crossing that close to the zero or to mine
    // counts the extra lap (Astra 14/12: a 4 s old place said "arrivi" one second short).
    if (lead && !lead.inPit && !lead.stale && lead.lastLapMs) {
      const toLine = (1 - lead.spline) * lead.lastLapMs - (lead.ageMs ?? 0)
      const doubt = 1000
      const finish = latestLeaderFinish(toLine - doubt, toLine + doubt, left, lead.lastLapMs)
      worst = rests.map(r => lapsAfterFinish(r, pace, finish))
      // (Sol 14/12: the leader known moves the fewest laps too - his earliest finish, not my own clock)
      const soonest = earliestLeaderFinish(toLine - doubt, toLine + doubt, left, lead.lastLapMs)
      fewest = rests.map(r => lapsAfterFinish(r, pace, soonest))
    } else {
      // (Astra, Sol 14/12: the leader not known - his finish can be up to one of HIS laps after the zero, and his lap is
      // not known: no bound holds. Never "arrivi" then; "non arrivi" only when even the fewest laps are not covered)
      worst = [Infinity]
    }
  }
  return { low: Math.min(...fewest), high: Math.max(...own, ...fewest, ...worst) }   // (Astra 14/12: never inverted)
}

/** The answer and, when it is "ancora non lo so", the datum that was missing (SARA-RISPOSTA-01). With the game's
 * data not fresh every datum is missing: said as such. */
export function answerWithReason(intent: string | null, data: AnswerData, lang: AnswerLang): { text: string, missing: string | null } {
  missingDatum = null
  const text = answerQuestion(intent, data, lang)
  const missing = missingDatum && data.stale ? 'game_data_stale' : missingDatum
  missingDatum = null
  return { text, missing }
}

export function answerQuestion(intent: string | null, data: AnswerData, lang: AnswerLang): string {
  const ahead = neighbour(data, -1), behind = neighbour(data, 1)
  const F = FIXED[lang]
  switch (intent) {
    case null:
      return F.repeat
    case 'race_status': {
      if (!data.me || ahead === undefined || behind === undefined) return unknown(lang, 'standings')
      const ga = ahead ? rivalGap(ahead, lang) : null, gb = behind ? rivalGap(behind, lang) : null
      if ((ahead && ga === undefined) || (behind && gb === undefined)) return unknown(lang, 'gap')
      const parts = [piece.youAre(Math.min(data.me.position, 60), lang)]
      if (ahead) parts.push(piece.aheadGap(ga as string | null, lang))
      parts.push(behind ? piece.behindGap(gb as string | null, lang) : F.nobodyBehind)
      return parts.join(' ')
    }
    case 'box_plan': {
      const box = data.box
      if (!box) return unknown(lang, 'box')
      if (box.stopSet || box.stopWritten) return box.applied
        ? `${F.boxPlanSet} ${fuelAddPiece(box.applied.fuelL, lang)} ${stopPartsPiece(box.applied.tyres, box.applied.repair, lang)}`
        : F.boxAlreadySet
      if (box.stop) return box.stop.fuelAddL === null
        ? F.boxReadyNow                          // (Codex Astra 16/12: litres not known - never "no stop planned")
        : `${F.boxPlanNext} ${fuelAddPiece(box.stop.fuelAddL, lang)} ${stopPartsPiece(box.stop.tyres, box.stop.repair, lang)}`
      if (box.nextStopInMin !== null) return `${F.boxNoStop} ${stopInPiece(box.nextStopInMin, lang)}`
      return F.boxNone
    }
    case 'box_when': {
      const box = data.box
      if (!box) return unknown(lang, 'box')
      if (box.stop) return F.boxReadyNow
      if (box.nextStopInMin !== null) return stopInPiece(box.nextStopInMin, lang)
      return F.boxNone
    }
    case 'time_left': {
      if (data.lapsLeft !== null && data.lapsLeft > 0) return lapsLeftPiece(data.lapsLeft, lang)
      if (data.timeLeftMs !== null && data.timeLeftMs > 0) {
        const min = Math.ceil(data.timeLeftMs / 60000)
        const laps = data.myLapMs ? Math.ceil(data.timeLeftMs / data.myLapMs) : null
        const head = minutesPiece(min, lang)
        return laps ? `${head} ${piece.aboutLaps(laps, lang)}` : head.replace(/,$/, '.')
      }
      return unknown(lang, 'race_clock')
    }
    case 'radio_check':
      return F.radioCheck
    case 'fuel_laps': {
      if (data.fuelLapsLeft === null) return unknown(lang, 'fuel_laps')
      if (data.fuelLapsLeft < 1) return F.fuelUnderLap                    // (Astra 16/12: never "one lap" with 0.3)
      return piece.fuelFor(Math.floor(data.fuelLapsLeft), lang)
    }
    case 'weather': {
      const r = data.rain
      if (!r || r.now === null) return unknown(lang, 'rain')
      if (r.in10 !== null && r.in10 !== r.now) return `${rainNowPiece(r.now, lang)} ${rainChangePiece(r.now, r.in10, 10, lang)}`
      if (r.in30 !== null && r.in30 !== r.now) return `${rainNowPiece(r.now, lang)} ${rainChangePiece(r.now, r.in30, 30, lang)}`
      return `${rainNowPiece(r.now, lang)} ${F.weatherSame}`
    }
    case 'fuel_status': {
      if (data.fuelLapsLeft === null) return unknown(lang, 'fuel_laps')
      const range = lapsRange(data)                        // (Sol 14/12: a lap counter at 0 in a timed race is not "nothing to go")
      const laps = Math.floor(data.fuelLapsLeft)
      if (range === null) return piece.fuelFor(Math.max(1, laps), lang)
      // "arrivi" only if the fuel covers the most laps, "non arrivi" only if it misses the fewest; between: not known
      if (data.fuelLapsLeft >= range.high) {
        const margin = Math.floor(data.fuelLapsLeft - range.high)
        return margin < 1 ? F.justEnough : `${F.arrive} ${piece.margin(margin, lang)}`
      }
      if (data.fuelLapsLeft >= range.low) return unknown(lang, 'fuel_vs_race')
      return `${F.short} ${piece.shortBy(Math.ceil(range.low - data.fuelLapsLeft), lang)}`
    }
    case 'gap_ahead': case 'gap_behind': {
      const isAhead = intent === 'gap_ahead'
      const rival = isAhead ? ahead : behind
      if (rival === undefined) return unknown(lang, 'rival')
      if (rival === null) return isAhead ? F.leading : F.noneBehind
      const gap = rivalGap(rival, lang)
      if (gap === undefined) return unknown(lang, 'gap')
      if (gap === null) return isAhead ? F.attachedAhead : F.attachedBehind
      return isAhead ? piece.gapAhead(gap, lang) : piece.gapBehind(gap, lang)
    }
    case 'pace_ahead': case 'pace_behind': {
      const isAhead = intent === 'pace_ahead'
      const rival = isAhead ? ahead : behind
      if (rival === undefined) return unknown(lang, 'rival')
      if (rival === null) return isAhead ? F.leading : F.noneBehind
      const faster = rivalFaster(data, rival)                // owner 16/12: the difference with me, never his lap time
      if (faster === null) return unknown(lang, 'lap_times')
      if (Math.abs(faster) < 100) return F.paceSame
      const pace = paceWords(faster, lang)
      return `${F.paceIntro} ${faster > 0 ? piece.faster(pace, lang) : piece.slower(pace, lang)}`
    }
    case 'catching_ahead': case 'catching_behind': {
      const isAhead = intent === 'catching_ahead'
      const rival = isAhead ? ahead : behind
      const faster = rivalFaster(data, rival)
      if (!rival) return unknown(lang, rival === undefined ? 'rival' : 'no_rival')       // (Astra P2-05: the datum)
      if (faster === null) return unknown(lang, 'lap_times')
      if (Math.abs(faster) < 100) return F.samePace
      const per = piece.perLap(paceWords(faster, lang), lang)
      if (isAhead) return `${faster < 0 ? F.catchYesAhead : F.catchNoAhead} ${per}`   // am I catching the car ahead?
      return `${faster > 0 ? F.catchYesBehind : F.catchNoBehind} ${per}`                // (Sol 14/12: the subject was wrong)
    }
    case 'push': {
      const range = lapsRange(data)                       // (Astra, Sol 14/12: the same laps as "quanta benzina")
      if (data.fuelLapsLeft !== null && range !== null && data.fuelLapsLeft < range.high) {
        // short for the fewest laps, or for a known most: tight; only an unbounded most (leader not known): not known
        if (data.fuelLapsLeft >= range.low && !Number.isFinite(range.high)) return unknown(lang, 'fuel_vs_race')
        // (Sol 14/12: the same verdict as "quanta benzina" - short even for the fewest laps is "non arrivi")
        if (data.fuelLapsLeft < range.low) return F.manageShort
        return F.manageTight
      }
      // projections only on measured gaps and both last valid laps (never on the map's estimate)
      const measured = (r: RivalView | null | undefined) => !!r && typeof r.gapMs === 'number' && !r.gapEstimated && !r.gapLaps
      const fb = rivalFaster(data, behind), fa = rivalFaster(data, ahead)
      // a threat behind counted over the most laps, a catch ahead promised only within the fewest
      const caughtIn = (fb !== null && fb > 100 && measured(behind)) ? Math.abs(behind!.gapMs!) / fb : null
      if (range !== null && caughtIn !== null && caughtIn > range.low && !Number.isFinite(range.high)) return unknown(lang, 'race_end')
      if (range !== null && caughtIn !== null && caughtIn <= range.high) {
        const n = Math.ceil(caughtIn)
        return `${F.pushBehind} ${piece.inLaps(n, lang)}`
      }
      if (range !== null && measured(ahead) && fa !== null && -fa > 100 && Math.abs(ahead!.gapMs!) / -fa <= range.low) {
        const n = Math.ceil(Math.abs(ahead!.gapMs!) / -fa)
        return `${F.pushAhead} ${piece.inLaps(n, lang)}`
      }
      // (Sol 14/12: "nothing changes" only on a usable gap - lap times alone say nothing about who is close)
      // (Astra 14/12: both sides known - no car there, or a measured gap and pace; an unknown threat is never "nothing changes")
      const known = (r: RivalView | null | undefined, f: number | null) => r === null || (measured(r) && f !== null)
      // (Astra P2-05) the datum that is missing, not one name for all
      const missingSide = (r: RivalView | null | undefined) => r === undefined ? 'rival'
        : r && !measured(r) ? 'gap' : 'lap_times'
      if (range === null) return unknown(lang, 'race_end')
      if (!known(ahead, fa)) return unknown(lang, missingSide(ahead))
      if (!known(behind, fb)) return unknown(lang, missingSide(behind))
      // a catch ahead possible only in the extra laps: not known, never "nothing changes"
      if (ahead && fa !== null && -fa > 100 && Math.abs(ahead.gapMs!) / -fa <= range.high) return unknown(lang, 'race_end')
      return F.manageNothing
    }
    case 'backmarkers_ahead': case 'being_lapped': case 'ahead_on_track': {
      if (!data.me) return unknown(lang, 'my_position')
      const me = data.me
      const behindLap = (c: RivalView) => c.laps + c.spline < me.laps + me.spline - 0.5
      const aheadLap = (c: RivalView) => c.laps + c.spline > me.laps + me.spline + 0.5
      // Who is where: every car ordered by ONE measure, its track position at my pace (+ ahead / - behind) - never a
      // timing-line gap compared with a track estimate (Sol 14/12). The seconds said: the published gap when it is a
      // same-lap time gap, else the track estimate as "circa". A car whose gap is unavailable (stale, Astra 14/12) and
      // that the track puts in or near range makes the answer unknown - never "nobody", a wrong count or a wrong nearest.
      const lapMs = data.myLapMs
      if (!lapMs) return unknown(lang, 'lap_time')
      // (Astra 14/12: outside a race more laps done is not a lap ahead - like the logger, no doubling then)
      if (intent !== 'ahead_on_track' && data.isRace !== true) {
        return data.isRace === false ? F.notRace : unknown(lang, 'session')
      }
      const pos = (c: RivalView): number => {
        const ahead = (((c.spline - me.spline) % 1) + 1) % 1 * lapMs
        return ahead <= lapMs / 2 ? ahead : ahead - lapMs
      }
      const known = (c: RivalView) => (typeof c.gapLaps === 'number' && c.gapLaps !== 0) || typeof c.gapMs === 'number'
      const [lo, hi] = intent === 'being_lapped' ? [-10000, 0] : intent === 'backmarkers_ahead' ? [0, 15000] : [0, lapMs / 2]
      const wanted = (c: RivalView) => intent === 'being_lapped' ? aheadLap(c) : intent === 'backmarkers_ahead' ? behindLap(c) : true
      const candidates = data.cars.filter(c => !c.inPit && wanted(c)).map(c => ({ c, ms: pos(c) }))
      const close = candidates.filter(x => known(x.c) && x.ms > lo && x.ms < hi).sort((a, b) => Math.abs(a.ms) - Math.abs(b.ms))
      const unsure = candidates.some(x => !known(x.c) && x.ms > lo - 2000 && x.ms < hi + 2000
        && (!close.length || intent === 'backmarkers_ahead' || Math.abs(x.ms) <= Math.abs(close[0]!.ms) + 3000))
      if (unsure) return unknown(lang, 'standings')
      if (intent === 'ahead_on_track') {
        const first = close[0]
        if (!first) return unknown(lang, 'standings')
        const pos = Math.min(first.c.position, 60)
        if (data.isRace !== true) return piece.trackAheadPractice(pos, lang)
        const same = !behindLap(first.c) && !aheadLap(first.c)
        return `${piece.trackAheadRace(pos, lang)} ${same ? F.forPosition : F.notForPosition}`
      }
      if (!close.length) {
        return intent === 'being_lapped' ? F.notLapped : F.noBackmarkers
      }
      const near = close[0]!
      const timeGap = typeof near.c.gapMs === 'number' && !near.c.gapLaps
      // (owner 16/12: no "circa" - an estimate is said on the same spoken scale)
      const words = spokenGap(Math.abs(timeGap ? near.c.gapMs! : near.ms), lang)
      if (intent === 'being_lapped') return `${piece.lappedBy(Math.min(near.c.position, 60), lang)} ${piece.lapperAt(words, lang)}`
      return `${piece.backmarkers(close.length, lang)} ${piece.firstAt(words, lang)}`
    }
    case 'penalty_status': {
      if (data.penalty === null) return unknown(lang, 'penalty')
      if (!data.penalty) return F.noPenalty
      return PENALTY_PIECES[data.penalty]?.[lang] ?? F.somePenalty
    }
    case 'car_status': {
      // SARA-RISPOSTA-02: the damage ACC reports now (a corner or zone at 0 % is no damage)
      const d = data.damage
      if (!d || d.body === null || d.suspension === null) return unknown(lang, 'damage')
      const body = d.body > 0, susp = d.suspension > 0
      return body && susp ? F.carBoth : body ? F.carBody : susp ? F.carSusp : F.carOk
    }
    case 'stops_left': {
      if (data.missingStops === null) return unknown(lang, 'mandatory_stops')
      if (data.missingStops === 255) return F.noStops
      if (data.missingStops === 0) return F.stopsDone
      return stopsPiece(data.missingStops, lang)
    }
    default:
      return F.repeat
  }
}
