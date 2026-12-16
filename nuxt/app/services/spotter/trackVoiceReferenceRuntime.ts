import {
  advanceTrackVoiceReferenceTick,
  clampTimingOffsetSec,
  wrapNormalizedPosition,
  shouldArmTrackVoiceReferences,
  shouldDisarmTrackVoiceReferences,
  type TrackVoiceReference,
  type TrackReferencePhase,
} from '~/services/spotter/trackVoiceReferences'

export interface TrackVoiceReferenceRuntimeState {
  armed: boolean
  playedIds: Set<string>
  previousPosition: number | null
  previousTs: number | null
  smoothedSpeedPerSecond: number | null
  pendingDelayed: Map<string, number>
  /** PIP-807: references said before the line for the coming lap; skipped at their point until passed. */
  saidBeforeLine?: Set<string>
}

/**
 * PIP-807 (owner 16/12): the lap time is said at the line; a reference just after it would wait behind it. With both
 * on, if the lap time and then the reference do not fit between the line and the point, the reference is said before
 * the line, ending at the line.
 */
export interface LineBudget {
  lapTimeOn: boolean
  /** How long the lap time sentence lasts, silences included. */
  lapTimeSec: number
  /** How long a reference's own audio lasts. */
  durationSec: (point: TrackVoiceReference) => number
}

/** The lap time sentence ("uno, ventitré, punto quattro") with 0.3 s of silence at both ends (user 01/12). */
export const LAP_TIME_SPOKEN_SEC = 2.6

/** Before its audio file is read: about 15 characters a second at the reference's speed, plus its silences. */
export function referenceDurationEstimateSec(point: TrackVoiceReference & { speed?: number | null }) {
  const chars = (point.text ?? point.label ?? '').length || 16
  const speed = Number(point.speed) > 0 ? Number(point.speed) : 1.25
  return Math.max(0.6, chars / 15 / speed + 0.2)
}

/** Room left after the lap time before the reference may start. */
export const LINE_BUDGET_GAP_SEC = 0.3
/** The early reference ends this much before the line (the lap time starts at the line). */
export const LINE_BUDGET_END_MARGIN_SEC = 0.1

export function saidBeforeLineNeeded(point: TrackVoiceReference, speedPerSecond: number | null, budget: LineBudget | undefined) {
  if (!budget?.lapTimeOn || !speedPerSecond || speedPerSecond <= 0) return false
  const base = wrapNormalizedPosition(point.normalized_car_position)
  if (base >= 0.5) return false
  const lead = Math.max(0, -clampTimingOffsetSec(point.timing_offset_sec))
  const startAfterLineSec = base / speedPerSecond - lead
  return startAfterLineSec < budget.lapTimeSec + LINE_BUDGET_GAP_SEC
}

export interface TrackVoiceReferenceRuntimeInput {
  phase: TrackReferencePhase | null
  eligible: boolean
  legacyLapsCompleted: number | null
  position: number | null
  now: number
  references: TrackVoiceReference[]
  lineBudget?: LineBudget
}

export interface TrackVoiceReferenceRuntimeResult {
  state: TrackVoiceReferenceRuntimeState
  toAnnounce: TrackVoiceReference[]
}

export function createTrackVoiceReferenceRuntimeState(): TrackVoiceReferenceRuntimeState {
  return {
    armed: false,
    playedIds: new Set(),
    previousPosition: null,
    previousTs: null,
    smoothedSpeedPerSecond: null,
    pendingDelayed: new Map(),
  }
}

/**
 * PIP-801 (Codex 14/12): a reference moved on the track map while the lap runs - its armed delay and its "said on this
 * lap" belong to the old place: both forgotten, so it is said at the new place, never at the old one.
 */
export function forgetMovedReferences(state: TrackVoiceReferenceRuntimeState, before: ReadonlyArray<TrackVoiceReference>,
  after: ReadonlyArray<TrackVoiceReference>): TrackVoiceReferenceRuntimeState {
  const was = new Map(before.map(point => [point.id, point.normalized_car_position]))
  const moved = after.filter(point => was.has(point.id) && was.get(point.id) !== point.normalized_car_position).map(point => point.id)
  if (!moved.length) return state
  const pendingDelayed = new Map(state.pendingDelayed)
  const playedIds = new Set(state.playedIds)
  for (const id of moved) { pendingDelayed.delete(id); playedIds.delete(id) }
  return { ...state, pendingDelayed, playedIds }
}

export function advanceTrackVoiceReferenceRuntime(
  current: TrackVoiceReferenceRuntimeState,
  input: TrackVoiceReferenceRuntimeInput,
): TrackVoiceReferenceRuntimeResult {
  if (shouldDisarmTrackVoiceReferences(input.phase)) {
    return { state: createTrackVoiceReferenceRuntimeState(), toAnnounce: [] }
  }

  let state = current
  if (!state.armed) {
    if (!shouldArmTrackVoiceReferences(input.phase, input.legacyLapsCompleted)) {
      return { state, toAnnounce: [] }
    }
    state = {
      armed: true,
      playedIds: new Set(),
      previousPosition: input.position,
      previousTs: input.now,
      smoothedSpeedPerSecond: null,
      pendingDelayed: new Map(),
    }
    return { state, toAnnounce: [] }
  }

  // Pause/menu and pit pass-through suspend without clearing the per-lap set.
  const authoritativeSuspension = input.phase !== null && !input.eligible
  if (authoritativeSuspension || input.position === null) {
    return {
      state: {
        ...state,
        previousPosition: null,
        previousTs: null,
        pendingDelayed: new Map(),
      },
      toAnnounce: [],
    }
  }
  if (state.previousPosition === null || state.previousTs === null) {
    return {
      state: { ...state, previousPosition: input.position, previousTs: input.now },
      toAnnounce: [],
    }
  }

  const saidBeforeLine = new Set(state.saidBeforeLine ?? [])
  const outcome = advanceTrackVoiceReferenceTick({
    previous: state.previousPosition,
    current: input.position,
    elapsedMs: input.now - state.previousTs,
    nowMs: input.now,
    playedIds: state.playedIds,
    smoothedSpeedPerSecond: state.smoothedSpeedPerSecond,
    pendingDelayed: state.pendingDelayed,
    references: input.references.filter(point => !saidBeforeLine.has(point.id)),
  })
  const toAnnounce = [...outcome.toAnnounce]
  const speed = outcome.smoothedSpeedPerSecond
  const position = input.position
  for (const point of input.references) {
    const base = wrapNormalizedPosition(point.normalized_car_position)
    // Said before the line and now passed on track in the new lap: back to normal for the laps after.
    if (saidBeforeLine.has(point.id) && position < 0.5 && position >= base) { saidBeforeLine.delete(point.id); continue }
    if (saidBeforeLine.has(point.id) || position < 0.5 || !saidBeforeLineNeeded(point, speed, input.lineBudget)) continue
    const secondsToLine = (1 - position) / speed!
    if (secondsToLine <= input.lineBudget!.durationSec(point) + LINE_BUDGET_END_MARGIN_SEC) {
      toAnnounce.push(point)
      saidBeforeLine.add(point.id)
    }
  }
  return {
    state: {
      armed: true,
      playedIds: outcome.playedIds,
      previousPosition: outcome.acceptCurrentPosition ? input.position : state.previousPosition,
      previousTs: outcome.acceptCurrentPosition ? input.now : state.previousTs,
      smoothedSpeedPerSecond: outcome.smoothedSpeedPerSecond,
      pendingDelayed: outcome.pendingDelayed,
      saidBeforeLine,
    },
    toAnnounce,
  }
}

/**
 * PIP-807 phase 3 (owner 16/12, plan of Astra + Fable): seconds until the next track reference starts speaking, from
 * where the car is now - its point, its timing offset (early or late) and, for one said before the line, the moment
 * it must start so it ends at the line. null when not known (not armed, no speed, no references): then nothing waits.
 */
export function secondsToNextReference(
  state: TrackVoiceReferenceRuntimeState,
  position: number | null,
  references: ReadonlyArray<TrackVoiceReference>,
  lineBudget?: LineBudget,
  nowMs: number = Date.now(),
): number | null {
  const speed = state.smoothedSpeedPerSecond
  if (!state.armed || position === null || !speed || speed <= 0 || !references.length) return null
  let best: number | null = null
  // a late reference already passed and waiting for its delay (Astra 16/12): its own clock, not the next lap
  // (Sol 16/12: a delay that would run past the line is played at the line - whichever comes first)
  const toLine = (1 - position) / speed
  for (const fireAtMs of state.pendingDelayed.values()) {
    const seconds = Math.max(0, Math.min((fireAtMs - nowMs) / 1000, toLine))
    if (best === null || seconds < best) best = seconds
  }
  for (const point of references) {
    const base = wrapNormalizedPosition(point.normalized_car_position)
    if (state.pendingDelayed.has(point.id)) continue
    let seconds: number
    if (saidBeforeLineNeeded(point, speed, lineBudget)) {
      // said so that it ends at the line: it starts (duration + margin) before the line
      const toLine = (position <= 0 ? 0 : (1 - position)) / speed
      seconds = toLine - lineBudget!.durationSec(point) - LINE_BUDGET_END_MARGIN_SEC
      if (seconds < 0) seconds += 1 / speed
    } else {
      const ahead = ((base - position) % 1 + 1) % 1
      const offset = clampTimingOffsetSec(point.timing_offset_sec)
      seconds = ahead / speed + offset
      // (Astra 16/12) a late point just before the line whose delay runs past it is played at the line
      if (offset > 0 && base >= position) seconds = Math.min(seconds, (1 - position) / speed)
      if (seconds < 0) seconds += 1 / speed
    }
    if (best === null || seconds < best) best = seconds
  }
  return best
}

/** Owner 16/12 evening: what may speak over the zone before a reference. Exempt: the references themselves (and the
 * coach's positional cues), the lap time (its own line rule), "box, box", pit exit and heavy damage (rank 2).
 * Side-by-side calls and everything else wait. */
export const QUIET_ZONE_EXEMPT_PRIORITY = 1.8

export interface QuietZoneInput {
  secondsToReference: number | null
  /** The whole sentence about to start, silences included. */
  durationSec: number
  /** Audio start latency and a margin so it ends clearly before the reference. */
  latencySec?: number
  marginSec?: number
}

/** 0 = may start now; otherwise how long to wait (ms) - until the reference has started and had time to be said. */
export function quietZoneWaitMs(input: QuietZoneInput, referenceSec = 2.5): number {
  const t = input.secondsToReference
  if (t === null || !Number.isFinite(t)) return 0
  const needed = input.durationSec + (input.latencySec ?? 0.15) + (input.marginSec ?? 0.5)
  if (needed <= t) return 0
  return Math.round((Math.max(0, t) + referenceSec) * 1000)
}
