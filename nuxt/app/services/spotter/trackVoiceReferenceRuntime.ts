import {
  advanceTrackVoiceReferenceTick,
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
}

export interface TrackVoiceReferenceRuntimeInput {
  phase: TrackReferencePhase | null
  eligible: boolean
  legacyLapsCompleted: number | null
  position: number | null
  now: number
  references: TrackVoiceReference[]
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

  const outcome = advanceTrackVoiceReferenceTick({
    previous: state.previousPosition,
    current: input.position,
    elapsedMs: input.now - state.previousTs,
    nowMs: input.now,
    playedIds: state.playedIds,
    smoothedSpeedPerSecond: state.smoothedSpeedPerSecond,
    pendingDelayed: state.pendingDelayed,
    references: input.references,
  })
  return {
    state: {
      armed: true,
      playedIds: outcome.playedIds,
      previousPosition: outcome.acceptCurrentPosition ? input.position : state.previousPosition,
      previousTs: outcome.acceptCurrentPosition ? input.now : state.previousTs,
      smoothedSpeedPerSecond: outcome.smoothedSpeedPerSecond,
      pendingDelayed: outcome.pendingDelayed,
    },
    toAnnounce: outcome.toAnnounce,
  }
}
