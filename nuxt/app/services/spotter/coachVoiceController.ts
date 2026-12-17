/**
 * @description Controller puro del coach vocale adattivo (PIP-256). Fusione
 * col sistema riferimenti (decisione 2026-07-20): i marker esistenti restano
 * la "bocca", il motore coach del logger (coach_state.json, PIP-255) decide
 * il contenuto. Pre-curva: sul marker della curva-focus la correzione
 * sostituisce il riferimento standard (con fallback al riferimento se il WAV
 * coach manca). Post-curva: un solo esito per giro, subito dopo l'uscita
 * della curva-focus. Tutte le altre curve restano invariate.
 */

import type { TrackVoiceReference } from '~/services/spotter/trackVoiceReferences'
import coachVoiceScriptConfig from '~/config/coachVoiceScript.json'
import { isGameId } from '~/services/telemetry/gameIdentity'

/** Frasi disattivate dal Voice Lab ("Usa in pista" off): il coach ripiega
 * sul riferimento standard (pre-curva) o tace (esito post-curva). */
const DISABLED_PHRASE_KEYS: ReadonlySet<string> = new Set(
  (coachVoiceScriptConfig.phrases as { key: string, enabled?: boolean }[])
    .filter(phrase => phrase.enabled === false)
    .map(phrase => phrase.key),
)

export function isCoachPhraseEnabled(
  key: string,
  disabledKeys: ReadonlySet<string> = DISABLED_PHRASE_KEYS,
): boolean {
  return !disabledKeys.has(key)
}

export const COACH_STATE_SCHEMA = 'acc.coach_state.v1'
export const COMMON_COACH_STATE_SCHEMA = 'racercore.coach_state.v1'

/** Finestra a monte dell'apex in cui cercare il marker della curva-focus. */
export const PRE_CORNER_WINDOW = 0.06
/** Uscita curva: l'esito suona quando la posizione supera apex + offset. */
export const POST_CORNER_OFFSET = 0.02

export interface CoachFocus {
  cornerId: number
  cornerName: string | null
  apexNormPos: number
  metric: 'brake_point' | 'vmin' | 'throttle' | 'lift'
  direction: 'later' | 'earlier' | 'faster' | 'slower' | 'flat'
  magnitude: number
  timeLostS: number
}

/** Riga della tabella curva-per-curva dell'ultimo giro (PIP-258). */
export interface CoachCornerRow {
  corner_id: number
  corner_name: string | null
  apex_dist_m: number
  brake_delta_m: number | null
  vmin_delta_kmh: number
  throttle_delta_m: number | null
  time_lost_s: number
}

export interface CoachVoiceState {
  gameId?: string
  variant?: string | null
  sessionId?: string | null
  track: string
  car: string
  lapsObserved: number
  focus: CoachFocus | null
  lastLapOutcome: 'improved' | 'ok' | 'worse' | null
  lastLapCorners: CoachCornerRow[]
  /** PIP-260 modalita' "tutte le curve": ogni curva con errore persistente. */
  cornersAdvice: CoachFocus[]
}

const METRICS = new Set(['brake_point', 'vmin', 'throttle', 'lift'])
const DIRECTIONS = new Set(['later', 'earlier', 'faster', 'slower', 'flat'])
const OUTCOMES = new Set(['improved', 'ok', 'worse'])

function normalizeAdvice(raw: unknown): CoachFocus | null {
  const advice = raw as Record<string, unknown> | null
  if (!advice || typeof advice !== 'object') return null
  const apex = Number(advice.apex_norm_pos)
  const metric = String(advice.metric)
  const direction = String(advice.direction)
  if (!Number.isFinite(apex) || apex < 0 || apex > 1 || !METRICS.has(metric) || !DIRECTIONS.has(direction)) {
    return null
  }
  return {
    cornerId: Number(advice.corner_id) || 0,
    cornerName: typeof advice.corner_name === 'string' ? advice.corner_name : null,
    apexNormPos: apex,
    metric: metric as CoachFocus['metric'],
    direction: direction as CoachFocus['direction'],
    magnitude: Number(advice.magnitude) || 0,
    timeLostS: Number(advice.time_lost_s) || 0,
  }
}

export function normalizeCoachState(raw: unknown): CoachVoiceState | null {
  const data = raw as Record<string, unknown> | null
  if (!data || typeof data !== 'object' || ![COACH_STATE_SCHEMA, COMMON_COACH_STATE_SCHEMA].includes(String(data.schema))) return null
  const gameId = data.schema === COACH_STATE_SCHEMA ? (data.game_id ?? 'acc') : data.game_id
  if (!isGameId(gameId) || data.schema === COACH_STATE_SCHEMA && gameId !== 'acc') return null
  if (data.track_variant != null && (typeof data.track_variant !== 'string' || !data.track_variant.trim())) return null
  const focus = normalizeAdvice(data.focus)
  const outcome = typeof data.last_lap_outcome === 'string' && OUTCOMES.has(data.last_lap_outcome)
    ? data.last_lap_outcome as CoachVoiceState['lastLapOutcome']
    : null
  const rows: CoachCornerRow[] = Array.isArray(data.last_lap_corners)
    ? (data.last_lap_corners as Record<string, unknown>[])
        .filter(row => row && typeof row === 'object' && Number.isFinite(Number(row.corner_id)))
        .map(row => ({
          corner_id: Number(row.corner_id),
          corner_name: typeof row.corner_name === 'string' ? row.corner_name : null,
          apex_dist_m: Number(row.apex_dist_m) || 0,
          brake_delta_m: typeof row.brake_delta_m === 'number' && Number.isFinite(row.brake_delta_m) ? row.brake_delta_m : null,
          vmin_delta_kmh: Number(row.vmin_delta_kmh) || 0,
          throttle_delta_m: typeof row.throttle_delta_m === 'number' && Number.isFinite(row.throttle_delta_m) ? row.throttle_delta_m : null,
          time_lost_s: Number(row.time_lost_s) || 0,
        }))
    : []
  const cornersAdvice = Array.isArray(data.corners_advice)
    ? (data.corners_advice as unknown[]).map(normalizeAdvice).filter((a): a is CoachFocus => a !== null)
    : []
  return {
    track: typeof data.track === 'string' ? data.track : '',
    gameId,
    sessionId: typeof data.session_id === 'string' ? data.session_id : null,
    ...(typeof data.track_variant === 'string' ? { variant: data.track_variant } : {}),
    car: typeof data.car === 'string' ? data.car : '',
    lapsObserved: Number(data.laps_observed) || 0,
    focus,
    lastLapOutcome: outcome,
    lastLapCorners: rows,
    cornersAdvice,
  }
}

export function coachMatchesContext(state: CoachVoiceState | null, context: {
  gameId: string; track: string | null; variant: string | null; car: string | null; sessionId?: string | null
}): boolean {
  if (!state || (state.gameId ?? 'acc') !== context.gameId || (state.variant ?? null) !== context.variant) return false
  const same = (a: string | null, b: string | null) => !!a?.trim() && a.trim().toLowerCase() === b?.trim().toLowerCase()
  if (!same(state.track, context.track) || !same(state.car, context.car)) return false
  // Live callers supply the session. Legacy ACC state without it is compatible
  // only with a legacy source; a normalized source must bind explicitly.
  return context.sessionId === undefined || state.sessionId === context.sessionId && !!context.sessionId
}

/** PIP-260 "tutte le curve": un override per ogni verdetto che trova il suo
 * marker; a ogni marker al massimo una correzione (vince il verdetto che
 * perde piu' tempo, cioe' il primo della lista ordinata dal motore). */
export function resolveCoachOverrides(
  advices: CoachFocus[],
  references: TrackVoiceReference[],
  voice: string,
  disabledKeys?: ReadonlySet<string>,
): Map<string, CoachOverride> {
  const byReference = new Map<string, CoachOverride>()
  for (const advice of advices) {
    const override = resolveCoachOverride(advice, references, voice, disabledKeys)
    if (override && !byReference.has(override.referenceId)) {
      byReference.set(override.referenceId, override)
    }
  }
  return byReference
}

// ── Catalogo frasi (contratto con PIP-257: WAV `/voice/coach/<key>-<voice>.wav`,
//    ogni frase ≥3 parole per il vincolo Kokoro) ──────────────────────────────
export type CoachPhraseKey =
  | 'brake_point_later_small' | 'brake_point_later_big'
  | 'brake_point_earlier_small' | 'brake_point_earlier_big'
  | 'vmin_faster_small' | 'vmin_faster_big'
  | 'vmin_slower_small' | 'vmin_slower_big'
  | 'throttle_earlier_small' | 'throttle_earlier_big'
  | 'throttle_later_small' | 'throttle_later_big'
  | 'lift_flat_small' | 'lift_flat_big'
  | 'outcome_improved' | 'outcome_ok' | 'outcome_worse'

/** Soglie oltre le quali l'errore passa al bucket "big" (m, km/h o % alzata). */
const BIG_MAGNITUDE = { brake_point: 35, vmin: 10, throttle: 30, lift: 25 } as const

export function magnitudeBucket(metric: CoachFocus['metric'], magnitude: number): 'small' | 'big' {
  return magnitude >= BIG_MAGNITUDE[metric] ? 'big' : 'small'
}

export function coachPhraseKey(focus: CoachFocus): CoachPhraseKey {
  return `${focus.metric}_${focus.direction}_${magnitudeBucket(focus.metric, focus.magnitude)}` as CoachPhraseKey
}

export function coachPhrasePath(key: CoachPhraseKey, voice: string): string {
  // PIP-667: from the app files like every other cue, so the installed program has them too (Codex review 01/11).
  return `/voice/coach/${key}-${voice}.wav`
}

// ── Pre-curva: override del marker della curva-focus ─────────────────────────
export interface CoachOverride {
  referenceId: string
  correctionPath: string
  fallbackPath: string
}

/**
 * Sceglie il marker esistente che "possiede" la curva-focus: il piu' vicino
 * all'apex nella finestra a monte. La finestra scavalca il traguardo (wrap):
 * il marker de La Source sta PRIMA della linea per parlare in tempo (QA
 * pista 2026-07-20). Nessun marker in finestra = nessun override (ci pensa
 * il fallback posizionale advancePreCorner).
 */
export function resolveCoachOverride(
  focus: CoachFocus | null,
  references: TrackVoiceReference[],
  voice: string,
  disabledKeys?: ReadonlySet<string>,
): CoachOverride | null {
  if (!focus) return null
  if (!isCoachPhraseEnabled(coachPhraseKey(focus), disabledKeys)) return null
  let best: TrackVoiceReference | null = null
  let bestGap = PRE_CORNER_WINDOW
  for (const reference of references) {
    const position = Number(reference.normalized_car_position)
    if (!Number.isFinite(position)) continue
    const gap = ((focus.apexNormPos - position) % 1 + 1) % 1  // wrap sul traguardo
    if (gap <= bestGap) {
      best = reference
      bestGap = gap
    }
  }
  if (!best || !best.audio_path) return null
  return {
    referenceId: best.id,
    correctionPath: coachPhrasePath(coachPhraseKey(focus), voice),
    fallbackPath: best.audio_path,
  }
}

// ── Fallback pre-curva senza marker ──────────────────────────────────────────
/** Anticipo del fallback posizionale (~250m a Spa): usato SOLO quando la
 * curva-focus non ha nessun marker in finestra. */
export const PRE_CORNER_LEAD = 0.035

export interface PreCornerState {
  lastPosition: number | null
  firedThisLap: boolean
}

export function createPreCornerState(): PreCornerState {
  return { lastPosition: null, firedThisLap: false }
}

export interface PreCornerTickInput {
  position: number | null
  focus: CoachFocus | null
  voice: string
  /** true quando resolveCoachOverride ha gia' un marker: il fallback tace. */
  hasMarkerOverride: boolean
  disabledKeys?: ReadonlySet<string>
}

export function advancePreCorner(
  state: PreCornerState,
  input: PreCornerTickInput,
): { state: PreCornerState, path: string | null } {
  const { position, focus, voice, hasMarkerOverride } = input
  if (position === null || !Number.isFinite(position)) {
    return { state, path: null }
  }
  const next: PreCornerState = { ...state }
  if (next.lastPosition !== null && next.lastPosition - position > 0.5) {
    next.firedThisLap = false  // wrap del traguardo: nuovo giro
  }
  const previous = next.lastPosition
  next.lastPosition = position
  if (!focus || hasMarkerOverride || next.firedThisLap || previous === null) {
    return { state: next, path: null }
  }
  const key = coachPhraseKey(focus)
  if (!isCoachPhraseEnabled(key, input.disabledKeys)) {
    return { state: next, path: null }
  }
  const trigger = ((focus.apexNormPos - PRE_CORNER_LEAD) % 1 + 1) % 1
  if (previous < trigger && position >= trigger) {
    next.firedThisLap = true
    return { state: next, path: coachPhrasePath(key, voice) }
  }
  return { state: next, path: null }
}

// ── Post-curva: un esito per giro all'uscita della curva-focus ───────────────
export interface PostCornerState {
  lastPosition: number | null
  firedThisLap: boolean
}

export function createPostCornerState(): PostCornerState {
  return { lastPosition: null, firedThisLap: false }
}

export interface PostCornerTickInput {
  position: number | null
  focus: CoachFocus | null
  outcome: CoachVoiceState['lastLapOutcome']
  voice: string
  disabledKeys?: ReadonlySet<string>
}

export function advancePostCorner(
  state: PostCornerState,
  input: PostCornerTickInput,
): { state: PostCornerState, path: string | null } {
  const { position, focus, outcome, voice } = input
  if (position === null || !Number.isFinite(position)) {
    return { state, path: null }
  }
  const next: PostCornerState = { ...state }
  // wrap del traguardo: nuovo giro, l'esito puo' suonare di nuovo
  if (next.lastPosition !== null && next.lastPosition - position > 0.5) {
    next.firedThisLap = false
  }
  const previous = next.lastPosition
  next.lastPosition = position
  if (!focus || !outcome || next.firedThisLap || previous === null) {
    return { state: next, path: null }
  }
  const trigger = Math.min(0.999, focus.apexNormPos + POST_CORNER_OFFSET)
  if (previous < trigger && position >= trigger) {
    next.firedThisLap = true
    const key = `outcome_${outcome}` as CoachPhraseKey
    if (!isCoachPhraseEnabled(key, input.disabledKeys)) return { state: next, path: null }
    return { state: next, path: coachPhrasePath(key, voice) }
  }
  return { state: next, path: null }
}

/** The two positional coach calls of a tick (pre-corner fallback, post-corner outcome), moved out of
 * spotter-audio-runtime.vue (file size, 17/12) unchanged: QA 2026-07-20 fallback, PIP-256 outcome once per lap. */
export function advanceCoachCorners(
  states: { pre: PreCornerState, post: PostCornerState },
  input: { position: number | null, focus: CoachFocus | null, references: TrackVoiceReference[], voice: string,
    outcome: CoachVoiceState['lastLapOutcome'] },
): { states: { pre: PreCornerState, post: PostCornerState }, pre: string | null, post: string | null } {
  const hasMarkerOverride = resolveCoachOverride(input.focus, input.references, input.voice) !== null
  const pre = advancePreCorner(states.pre, { position: input.position, focus: input.focus, voice: input.voice, hasMarkerOverride })
  const post = advancePostCorner(states.post, { position: input.position, focus: input.focus, outcome: input.outcome, voice: input.voice })
  return { states: { pre: pre.state, post: post.state }, pre: pre.path, post: post.path }
}
