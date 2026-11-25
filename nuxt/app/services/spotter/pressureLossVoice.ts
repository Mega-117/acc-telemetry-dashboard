import type { VoiceCue } from '../audio/voicePlaybackQueue'
import type { SpotterPressureEpisode } from '~/types/liveTelemetry'

/**
 * PIP-773: the audio side of the spotter's pressure-loss call. The logger decides whether a loss
 * happened and whether the session allows speaking (race only); here each episode is consumed
 * exactly once and becomes one outcome:
 *  - announce: Sara says it (Italian only for now);
 *  - muted:    the voice switch is off, the decision is still recorded;
 *  - silent:   the logger said no (qualifying, practice);
 *  - expired:  it reached the audio window too late to be useful;
 *  - stale:    already old when the audio window opened (a start, not a fault);
 *  - off:      the audio runtime is not allowed to speak (logged out, not the local runtime).
 * Contract: docs/wiki/research/2026-11-25-spotter-flusso-decisionale.md.
 */
export type PressureLossOutcome = 'announce' | 'muted' | 'silent' | 'expired' | 'stale' | 'off'

export interface PressureLossDecision {
  episode: SpotterPressureEpisode
  outcome: PressureLossOutcome
  cue?: VoiceCue
}

/** Older than this, a "you are losing pressure" call no longer helps a decision. */
export const PRESSURE_LOSS_MAX_AGE_S = 20
const SEEN_KEY = 'acc.spotter.pressureLoss.seen'
const SEEN_KEEP = 32

interface SeenStorage { getItem: (key: string) => string | null, setItem: (key: string, value: string) => void }

export interface PressureLossVoiceState {
  seen: string[]
  primed: boolean
  storage: SeenStorage | null
}

function defaultStorage(): SeenStorage | null {
  try { return typeof window !== 'undefined' ? window.localStorage : null } catch { return null }
}

/** Ids already handled survive a reload of the audio window (Codex 25/11: no second voice). */
export function createPressureLossVoiceState(storage: SeenStorage | null = defaultStorage()): PressureLossVoiceState {
  let seen: string[] = []
  try {
    const parsed = JSON.parse(storage?.getItem(SEEN_KEY) || '[]')
    if (Array.isArray(parsed)) seen = parsed.filter((id): id is string => typeof id === 'string').slice(-SEEN_KEEP)
  } catch { /* unreadable: start empty */ }
  return { seen, primed: false, storage }
}

/** 25/11 (user): the first demo speaks Italian with Sara only, whatever voice is chosen. */
export const PRESSURE_LOSS_VOICE = 'if_sara'

export function pressureLossVoicePath(phrase: string) {
  return `/voice/qualifying/${phrase}-${PRESSURE_LOSS_VOICE}.wav`
}

export function pressureLossAgeS(episode: SpotterPressureEpisode, nowSec: number): number | null {
  const at = episode.at ?? episode.ts
  return at === null || at === undefined || !Number.isFinite(at) ? null : nowSec - at
}

/** Still worth saying: young enough, and not from the future (a clock that jumped). */
export function pressureLossStillTimely(episode: SpotterPressureEpisode, nowSec: number): boolean {
  const age = pressureLossAgeS(episode, nowSec)
  return age !== null && age >= -5 && age <= PRESSURE_LOSS_MAX_AGE_S
}

export function decidePressureLossEpisodes(
  state: PressureLossVoiceState,
  episodes: SpotterPressureEpisode[] | undefined,
  context: { voiceEnabled: boolean, canRun: boolean, nowSec: number, voice: string },
): PressureLossDecision[] {
  const decisions: PressureLossDecision[] = []
  const firstLook = !state.primed
  if (episodes) state.primed = true
  for (const episode of episodes ?? []) {
    if (state.seen.includes(episode.id)) continue
    state.seen.push(episode.id)
    let outcome: PressureLossOutcome
    if (episode.decision !== 'announce') outcome = 'silent'
    else if (!context.canRun) outcome = 'off'
    else if (!pressureLossStillTimely(episode, context.nowSec)) outcome = firstLook ? 'stale' : 'expired'
    else if (!context.voiceEnabled) outcome = 'muted'
    else outcome = 'announce'
    decisions.push(outcome === 'announce'
      ? {
          episode, outcome,
          cue: {
            id: `pressure-loss:${episode.id}`,
            path: pressureLossVoicePath(episode.phrase),
            source: 'pressure-loss',
            correlationId: episode.id,
            scenarioId: episode.phrase,
          },
        }
      : { episode, outcome })
  }
  if (decisions.length) {
    state.seen = state.seen.slice(-SEEN_KEEP)
    try { state.storage?.setItem(SEEN_KEY, JSON.stringify(state.seen)) } catch { /* memory only */ }
  }
  return decisions
}
