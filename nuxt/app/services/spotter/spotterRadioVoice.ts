import type { VoiceCue } from '../audio/voicePlaybackQueue'
import type { SpotterEpisode } from '~/types/liveTelemetry'

/**
 * PIP-773/774: the audio side of the race and qualifying spotter. The logger's director decides
 * what is said and when (session, phase, priority, a straight to speak on); here each decision is
 * consumed exactly once and becomes one outcome:
 *  - announce: Sara says it, one clip after the other (Italian only for now, user 25/11);
 *  - muted:    the Spotter beta switch is off, the decision is still recorded;
 *  - silent:   the director said no (e.g. a light knock on a qualifying flying lap);
 *  - expired:  it reached the audio window too late to be useful;
 *  - stale:    already old when the audio window opened (a start, not a fault);
 *  - off:      the audio runtime is not allowed to speak (logged out, not the local runtime).
 * Contract: docs/wiki/research/2026-11-25-spotter-flusso-decisionale.md.
 */
export type SpotterOutcome = 'announce' | 'muted' | 'silent' | 'expired' | 'stale' | 'off'

export interface SpotterDecision {
  episode: SpotterEpisode
  outcome: SpotterOutcome
  cues: VoiceCue[]
  /** Iniziativa 29/11: the voice of this call, fixed when it was decided (a voice change mid-race never
   * mixes two voices or two languages in one call). */
  voice: string
}

/** A replacement at the line is needed unless the original finished playing. */
export function createPenaltyPlaybackState() {
  let last: string | undefined
  return {
    completed(id: string) { last = id },
    allowed(previous?: string) { return !previous || previous !== last },
    reset() { last = undefined },
  }
}

export const SPOTTER_VOICE = 'if_sara'
// Iniziativa 29/11 (user): every voice of the app speaks the spotter (voiceCatalog.ts).
export const SPOTTER_VOICES = ['if_sara', 'im_nicola', 'af_heart', 'am_michael'] as const

export function spotterVoiceFor(selected: unknown): string {
  return typeof selected === 'string' && (SPOTTER_VOICES as readonly string[]).includes(selected) ? selected : SPOTTER_VOICE
}

/** English voices read the English catalogue (same ids). */
export function spotterIsEnglish(voice: string): boolean {
  return !voice.startsWith('i')
}
const SEEN_KEY = 'acc.spotter.radio.seen'
const SEEN_KEEP = 64
const DEFAULT_TTL_S = 8
/** Owner 09/12: the session recap's clips overlap by this much (the next starts before the last ends). */
export const RECAP_CLIP_OVERLAP_S = 0.1

interface SeenStorage { getItem: (key: string) => string | null, setItem: (key: string, value: string) => void }

export interface SpotterVoiceState {
  seen: string[]
  primed: boolean
  storage: SeenStorage | null
}

function defaultStorage(): SeenStorage | null {
  try { return typeof window !== 'undefined' ? window.localStorage : null } catch { return null }
}

/** Ids already handled survive a reload of the audio window (no second voice for one call). */
export function createSpotterVoiceState(storage: SeenStorage | null = defaultStorage()): SpotterVoiceState {
  let seen: string[] = []
  try {
    const parsed = JSON.parse(storage?.getItem(SEEN_KEY) || '[]')
    if (Array.isArray(parsed)) seen = parsed.filter((id): id is string => typeof id === 'string').slice(-SEEN_KEEP)
  } catch { /* unreadable: start empty */ }
  return { seen, primed: false, storage }
}

/** Every spotter clip, leak calls included (iniziativa 29/11: in the catalogue, all voices). */
export function spotterClipPath(clip: string, voice: string = SPOTTER_VOICE) {
  return `/voice/spotter-radio/${clip}-${spotterVoiceFor(voice)}.ogg`          // Opus, trimmed
}

export function spotterAgeS(episode: SpotterEpisode, nowSec: number): number | null {
  return episode.at === null || !Number.isFinite(episode.at) ? null : nowSec - episode.at
}

/** Still worth saying: young enough, and not from the future (a clock that jumped). */
export function spotterStillTimely(episode: SpotterEpisode, nowSec: number): boolean {
  const age = spotterAgeS(episode, nowSec)
  return age !== null && age >= -5 && age <= (episode.ttlS ?? DEFAULT_TTL_S)
}

/** At play time: a call of a few clips takes seconds, so the last clip gets a little more room. */
export const SPOTTER_PLAY_SLACK_S = 6

export function spotterStillPlayable(episode: SpotterEpisode, nowSec: number): boolean {
  const age = spotterAgeS(episode, nowSec)
  return age !== null && age >= -5 && age <= (episode.ttlS ?? DEFAULT_TTL_S) + SPOTTER_PLAY_SLACK_S
}

/**
 * Owner 05/12 (flow X3): why a call may not start now, or null when it may. 'withdrawn' = the logger said it is no
 * longer true (the only reason a live call is dropped); 'gone' = no longer in the logger's list after a new logger run
 * (restart, reload); 'slid' = out of the list while the same run goes on (a still-true call lost: R2 KO);
 * 'expired' = older than its ttl (the logger's long guard against a stale call after a reconnect).
 */
export function spotterDropReason(episode: SpotterEpisode, nowSec: number, live: SpotterEpisode[], withdrawn: string[]):
  'withdrawn' | 'gone' | 'slid' | 'expired' | null {
  if (withdrawn.includes(episode.id)) return 'withdrawn'
  if (!live.some(item => item.id === episode.id)) {
    const run = (id: string) => id.split('-').slice(0, 2).join('-')        // spotter-<run>-<seq>
    return live.some(item => run(item.id) === run(episode.id)) ? 'slid' : 'gone'
  }
  if (!spotterStillPlayable(episode, nowSec)) return 'expired'
  return null
}

/**
 * User 28-29/11: a call is one sentence of several clips. `allowed` (voice on, runtime may speak) is
 * checked for every clip; `stillTrue` (timely, not withdrawn) only for the first: once the sentence has
 * started it is finished, never left at "Gara di…". A sentence whose first clip was skipped stays silent.
 */
export function spotterSentenceGate(allowed: () => boolean, stillTrue: () => boolean): (index: number) => boolean {
  let started = false
  return (index: number) => {
    if (!allowed()) return false
    if (index > 0) return started
    started = stillTrue()
    return started
  }
}

/** PIP-816 (rule P4, owner 22/12): the grid recap at 1.25 of the natural voice. The clips are already made at 1.15 (as
 * every sentence of Sara): only what is missing is added. director.py GRID_RECAP_RATE is the same number. */
export const GRID_RECAP_RATE = 1.25 / 1.15
export function isGridRecap(kind: unknown): boolean {
  return String(kind || '').startsWith('briefing_')
}

/** Urgent calls lead the waiting queue, never interrupting active audio. */
export function spotterCutsIn(episode: SpotterEpisode): boolean {
  return episode.kind === 'damage_grave' || episode.immediate === true
}

export function decideSpotterEpisodes(
  state: SpotterVoiceState,
  episodes: SpotterEpisode[] | undefined,
  context: { enabled: boolean, canRun: boolean, nowSec: number, voice?: string, kindEnabled?: (kind: string) => boolean },
): SpotterDecision[] {
  const voice = spotterVoiceFor(context.voice)
  const decisions: SpotterDecision[] = []
  const firstLook = !state.primed
  if (episodes) state.primed = true
  for (const episode of episodes ?? []) {
    if (state.seen.includes(episode.id)) continue
    state.seen.push(episode.id)
    let outcome: SpotterOutcome
    if (episode.decision !== 'announce') outcome = 'silent'
    else if (!context.canRun) outcome = 'off'
    else if (!spotterStillTimely(episode, context.nowSec)) outcome = firstLook ? 'stale' : 'expired'
    else if (!context.enabled) outcome = 'muted'
    // PIP-800: a group switched off in Imposta spotter (or Box's proposals) is muted like the whole spotter.
    else if (context.kindEnabled && !context.kindEnabled(String(episode.kind || ''))) outcome = 'muted'
    else outcome = 'announce'
    // Owner 09/12: only the session recap runs its clips together (each one starts 0.1 s before the last ends).
    const grid = isGridRecap(episode.kind)
    const recap = String(episode.kind || '').startsWith('recap_')
    const cues = outcome !== 'announce' ? [] : episode.parts.map((clip, index): VoiceCue => ({
      id: `${episode.id}:${index}`,
      path: spotterClipPath(clip, voice),
      source: 'spotter',
      correlationId: episode.id,
      scenarioId: clip,
      priority: radioRank(episode),
      ...(recap ? { earlyEndS: RECAP_CLIP_OVERLAP_S } : {}),
      ...(grid ? { rate: GRID_RECAP_RATE } : {}),
    }))
    decisions.push({ episode, outcome, cues, voice })
  }
  if (decisions.length) {
    state.seen = state.seen.slice(-SEEN_KEEP)
    try { state.storage?.setItem(SEEN_KEY, JSON.stringify(state.seen)) } catch { /* memory only */ }
  }
  return decisions
}

export interface SpotterDropRow { kind: 'spotter_dropped'; correlationId: string; source: 'spotter'; scenarioId: string; outcome: string }

/** One diary row per dropped call, however many times it is seen dropped (the sentence gate may be asked again). */
export function createSpotterDropRecorder(record: (row: SpotterDropRow) => void) {
  const seen = new Set<string>()
  return (id: string, kind: string, outcome: string) => {
    if (seen.has(id)) return
    seen.add(id)
    record({ kind: 'spotter_dropped', correlationId: id, source: 'spotter', scenarioId: kind, outcome })
  }
}

// Logger P_GRAVE=0 and P_DEADLINE=1 precede P_TRAFFIC=2 even without immediate.
function radioRank(episode: SpotterEpisode) {
  if (spotterCutsIn(episode)) return 2
  // PIP-816 (rule V8): the safety calls stay above the answer to an order (ANSWER_PRIORITY 1.9)
  if (episode.priority !== undefined && episode.priority < 2) return 1.95
  return episode.kind === 'side_by_side' || episode.kind === 'pressure_loss' ? 1.92 : 0
}

/** A publication can be withdrawn before playback. Only completed audio earns a clear. */
export function createSidePlaybackState() {
  const heard = new Set<string>()
  return {
    reset: () => heard.clear(),
    allowed: (clip: string) => !clip.startsWith('spLibera') || heard.has(clip.slice('spLibera'.length)),
    completed(clip: string) {
      if (clip === 'spTreAffiancati') {
        heard.add('Sinistra')
        heard.add('Destra')
      } else if (clip.startsWith('spMacchina')) heard.add(clip.slice('spMacchina'.length))
      else if (clip.startsWith('spLibera')) heard.delete(clip.slice('spLibera'.length))
    },
  }
}
