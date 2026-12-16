import {
  playAudioWithWatchdog,
  type AudioPlaybackOutcome,
  type PlayableAudio,
} from './audioPlayback'

export type VoiceCueSource = 'lap-time' | 'target-lap' | 'pressure-warning' | 'spotter' | 'track-reference' | 'coach' | 'pit-strategy' | 'setup-automation' | 'engineer-stop'
export type VoiceCuePathRole = 'primary' | 'fallback'

export interface VoiceCue {
  /** Higher values run first between sentences. Equal priorities preserve arrival order. */
  priority?: number
  refreshAfterPriority?: boolean
  id: string
  path: string
  source: VoiceCueSource
  correlationId?: string
  scenarioId?: string
  fallbackPath?: string
  canPlay?: () => boolean
  /** Refreshable answers may be prepared while their previous snapshot is obsolete. */
  canResolve?: () => boolean
  /** All resolved paths ended successfully, including a fragmented fallback. */
  onSentenceEnded?: () => void
  /**
   * User 28/11: a clip made when its turn comes (a composed lap time). The cue keeps its place in the
   * queue from enqueue; when it is its turn this gives the paths to play, in order (one composed clip,
   * or its pieces one by one when they could not be joined). `path` names the cue in the diary.
   */
  resolvePaths?: () => Promise<string[]>
  /** Owner 09/12 (session recap only): the next cue starts this many seconds before this one ends. */
  earlyEndS?: number
  /** PIP-807 (Astra 16/12): waits for the quiet zone like the rest but is never dropped by the hold limit (Box's
   * stop question: it must be heard, after the reference). */
  noHoldExpiry?: boolean
}

/** Longest wait to make a composed clip (a few small local files): beyond it the cue is dropped. */
// User 01/12 evening: Kokoro is off in the race (spotterWholeSentence.KOKORO_IN_RACE) - the clips are on disk, the
// original 3 s bound is back (4.5 s only if the whole-sentence wait of 2.6 s is ever turned on again).
export const RESOLVE_TIMEOUT_MS = 3000

export type VoicePlaybackQueueEventKind =
  | 'queued'
  | 'playback_started'
  | 'playback_ended'
  | 'playback_error'
  | 'playback_timeout'
  | 'skipped'
  | 'cancelled'

export interface VoicePlaybackQueueEvent {
  kind: VoicePlaybackQueueEventKind
  cue: VoiceCue
  pathRole: VoiceCuePathRole
  previousId?: string
  waitMs?: number
  reason?: string
}

export interface VoicePlaybackQueue {
  enqueue: (cue: VoiceCue) => boolean
  cancelAll: (reason?: string) => void
  drain: () => Promise<void>
}

interface StoppableAudio extends PlayableAudio {
  currentTime?: number
}

export interface VoicePlaybackQueueOptions {
  createAudio: (path: string) => StoppableAudio
  play?: (audio: PlayableAudio, label: string, cue?: VoiceCue) => Promise<AudioPlaybackOutcome>
  onEvent?: (event: VoicePlaybackQueueEvent) => void
  maxRememberedCueIds?: number
  /**
   * PIP-807 phase 3 (owner 16/12): asked before a sentence starts, with the clips it will play - how long it must
   * wait (ms) so it does not cover a track reference; 0 = start now. More urgent cues play meanwhile; a sentence is
   * never cut. Past `maxHoldMs` it is dropped (diary: quiet_zone_expired), never started inside the zone.
   */
  startGate?: (cue: VoiceCue, paths: string[]) => number | Promise<number>
  maxHoldMs?: number
  /** Test seam: waiting between two gate checks. */
  sleep?: (ms: number) => Promise<void>
}

function normalizeCue(cue: VoiceCue): VoiceCue | null {
  const id = String(cue?.id || '').trim().slice(0, 120)
  const path = String(cue?.path || '').trim()
  if (!id || !path) return null
  return {
    id,
    priority: cue.priority,
    refreshAfterPriority: cue.refreshAfterPriority,
    path,
    source: cue.source,
    canPlay: cue.canPlay,
    canResolve: cue.canResolve,
    onSentenceEnded: cue.onSentenceEnded,
    resolvePaths: typeof cue.resolvePaths === 'function' ? cue.resolvePaths : undefined,
    correlationId: cue.correlationId ? String(cue.correlationId).slice(0, 120) : undefined,
    scenarioId: cue.scenarioId ? String(cue.scenarioId).slice(0, 120) : undefined,
    fallbackPath: cue.fallbackPath ? String(cue.fallbackPath).trim() : undefined,
    earlyEndS: typeof cue.earlyEndS === 'number' && cue.earlyEndS > 0 && cue.earlyEndS < 1 ? cue.earlyEndS : undefined,
    noHoldExpiry: cue.noHoldExpiry === true ? true : undefined,
  }
}

export function createVoicePlaybackQueue(options: VoicePlaybackQueueOptions): VoicePlaybackQueue {
  const play = options.play ?? ((audio, label, cue?: VoiceCue) => playAudioWithWatchdog(audio, { label, earlyEndS: cue?.earlyEndS }))
  const publish = options.onEvent ?? (() => {})
  const maxRememberedCueIds = Math.max(16, options.maxRememberedCueIds ?? 256)
  const rememberedCueIds = new Set<string>()
  let tail = Promise.resolve()
  let pending: VoiceCue[] = []
  let generation = 0
  let currentAudio: StoppableAudio | null = null
  // PIP-784 (Codex 09/12): a recap clip handed over before its end (earlyEndS) is still audible for that tail;
  // runtime shutdown stops it too.
  const tails = new Set<StoppableAudio>()
  let currentCue: VoiceCue | null = null
  let previousId: string | undefined
  const timing = new WeakMap<VoiceCue, { at: number, waitMs?: number, previousId?: string }>()
  const protectedAudio = new WeakSet<StoppableAudio>()
  // PIP-807 (Astra 16/12): while a cue is being made nothing plays; a more urgent cue arriving then wakes the queue.
  let resolving: { priority: number, wake: () => void } | null = null
  const sleep = options.sleep ?? ((ms: number) => new Promise<void>(resolve => setTimeout(resolve, ms)))
  const maxHoldMs = options.maxHoldMs ?? 20000

  /** A gate that answers 0 at once lets the sentence start in the same tick (no added await). The first answer is
   * kept for the hold, so the gate (and its duration reads) runs once (Astra 16/12). */
  let firstGate: { cue: VoiceCue, answer: number | Promise<number> } | null = null
  function mustHold(cue: VoiceCue, paths: string[]): boolean {
    if (!options.startGate) return false
    let first: number | Promise<number>
    try { first = options.startGate(cue, paths) } catch { return false }
    if (typeof first === 'number' && !(first > 0)) return false
    firstGate = { cue, answer: first }
    return true
  }
  /** A cue that would start at once (exempt: references, lap time, "box, box"…). */
  function startsAtOnce(cue: VoiceCue): boolean {
    if (!options.startGate) return true
    try {
      const answer = options.startGate(cue, [cue.path])
      return typeof answer === 'number' && !(answer > 0)
    } catch { return true }
  }

  /** PIP-807 phase 3: true when the sentence may start; false when it waited too long or is no longer wanted. */
  async function holdForQuietZone(cue: VoiceCue, paths: string[], queuedGeneration: number): Promise<boolean> {
    if (!options.startGate) return true
    const started = performance.now()
    let reuse = firstGate?.cue === cue ? firstGate.answer : null
    firstGate = null
    for (;;) {
      if (queuedGeneration !== generation) return false
      // what is more urgent (a reference, "box, box") plays while this one waits - and so does what is exempt from the
      // zone even at the same rank (the lap time, Astra 16/12)
      for (;;) {
        if (generation !== queuedGeneration) return false
        const i = pending.findIndex(p => (p.priority ?? 0) > (cue.priority ?? 0) || startsAtOnce(p))
        if (i < 0) break
        await run(pending.splice(i, 1)[0]!, queuedGeneration)
      }
      let wait = 0
      try { wait = await (reuse ?? options.startGate(cue, paths)) } catch { wait = 0 }
      reuse = null
      // (Sol 16/12) while this one waits, a shorter cue that fits before the reference plays (asked to the gate too)
      if (wait > 0) {
        for (let i = 0; i < pending.length && generation === queuedGeneration; i++) {
          const other = pending[i]!
          let fits = 0
          try { fits = await options.startGate(other, [other.path]) } catch { fits = 1 }
          if (!(fits > 0) && pending[i] === other) {
            pending.splice(i, 1)
            await run(other, queuedGeneration)
            i = -1
          }
        }
      }
      // something urgent arrived while the gate was read: it goes first (Astra 16/12)
      // (Sol 16/12: an exempt cue of the same rank - the lap time - too)
      if (pending.some(p => (p.priority ?? 0) > (cue.priority ?? 0) || startsAtOnce(p))) continue
      // (Astra 16/12) past the limit it never starts, even if the gate opens now
      const expired = !cue.noHoldExpiry && performance.now() - started > maxHoldMs
      if (!(wait > 0) && !expired) return true
      if (cue.canPlay && !cue.canPlay()) { emit('skipped', cue, 'primary', 'cue_no_longer_eligible'); return false }
      if (expired) { emit('skipped', cue, 'primary', 'quiet_zone_expired'); return false }
      await sleep(Math.min(wait, 250))
    }
  }

  function remember(cueId: string) {
    rememberedCueIds.add(cueId)
    while (rememberedCueIds.size > maxRememberedCueIds) {
      const oldest = rememberedCueIds.values().next().value
      if (typeof oldest !== 'string') break
      rememberedCueIds.delete(oldest)
    }
  }

  function emit(
    kind: VoicePlaybackQueueEventKind,
    cue: VoiceCue,
    pathRole: VoiceCuePathRole = 'primary',
    reason?: string,
  ) {
    const info = timing.get(cue)
    if (info && kind !== 'queued' && info.waitMs === undefined) {
      info.waitMs = Math.max(0, Math.round(performance.now() - info.at))
      info.previousId = previousId
    }
    if (kind === 'playback_started') previousId = cue.correlationId ?? cue.id
    publish({ kind, cue, pathRole, reason, waitMs: info?.waitMs, previousId: info?.previousId })
  }

  async function playPath(
    cue: VoiceCue,
    path: string,
    pathRole: VoiceCuePathRole,
    queuedGeneration: number,
    continuing = false,
  ): Promise<AudioPlaybackOutcome | 'cancelled'> {
    if (queuedGeneration !== generation) {
      emit('cancelled', cue, pathRole, 'generation_changed')
      return 'cancelled'
    }
    if (!continuing && cue.canPlay && !cue.canPlay()) {
      emit('skipped', cue, pathRole, 'cue_no_longer_eligible')
      return 'cancelled'
    }
    let audio: StoppableAudio
    try {
      audio = options.createAudio(path)
    } catch {
      emit('playback_error', cue, pathRole, 'audio_factory_failed')
      return 'error'
    }
    currentAudio = audio
    currentCue = cue
    emit('playback_started', cue, pathRole)
    // PIP-697: a failure says which one, so the diary can tell a refused play() from a broken file.
    let failure: string | undefined
    const outcome = await play(audio, path, cue).catch((error: unknown) => {
      failure = `play_rejected_${(error as { name?: string })?.name || 'Error'}`
      return 'error' as const
    })
    if (currentAudio === audio) currentAudio = null
    if (currentCue?.id === cue.id) currentCue = null
    if (cue.earlyEndS && outcome === 'ended') {
      // Codex 09/12 round 2: no clock - a stalled clip can still be audible later. Kept until the next cancelAll (pausing
      // a clip that already ended is harmless); the last few only.
      tails.add(audio)
      if (tails.size > 4) {
        // Codex 09/12 round 3: the oldest leaves the set paused, so a stalled one cannot resume later unseen.
        const oldest = tails.values().next().value as StoppableAudio
        try { oldest.pause() } catch { /* best effort */ }
        tails.delete(oldest)
      }
    }
    if (queuedGeneration !== generation) {
      emit('cancelled', cue, pathRole, 'generation_changed')
      return 'cancelled'
    }
    const reason = outcome === 'error' ? failure ?? 'media_error' : outcome === 'timeout' ? 'watchdog' : undefined
    const completedUnderPriority = outcome === 'ended' && protectedAudio.has(audio)
    emit(`playback_${outcome}` as VoicePlaybackQueueEventKind, cue, pathRole, completedUnderPriority ? 'priority_waited' : reason)
    return outcome
  }

  function enqueue(input: VoiceCue): boolean {
    const cue = normalizeCue(input)
    if (!cue) return false
    timing.set(cue, { at: performance.now(), previousId: currentCue?.correlationId ?? currentCue?.id })
    if (rememberedCueIds.has(cue.id)) {
      emit('skipped', cue, 'primary', 'duplicate_cue')
      return false
    }
    remember(cue.id)
    if (currentAudio && (cue.priority ?? 0) > 0) protectedAudio.add(currentAudio)
    const queuedGeneration = generation
    // Slots belong to their generation, so shutdown cannot consume a new session's cue.
    const waiting = pending
    waiting.push(cue)
    waiting.sort((a, b) => (b.priority ?? 0) - (a.priority ?? 0))
    emit('queued', cue)
    if (resolving && (cue.priority ?? 0) > resolving.priority) resolving.wake()
    tail = tail.then(async () => {
      const next = waiting.shift()
      if (next) await run(next, queuedGeneration)
    })
    return true
  }

  async function run(cue: VoiceCue, queuedGeneration: number): Promise<void> {
    try {
      if (cue.resolvePaths) {
        // Codex 28/11: a cue no longer wanted is skipped before it is made, and making it is bounded,
        // so one stuck fetch never holds every later voice.
        if (queuedGeneration !== generation) { emit('cancelled', cue, 'primary', 'generation_changed'); return }
        const eligible = cue.canResolve ?? cue.canPlay
        if (eligible && !eligible()) { emit('skipped', cue, 'primary', 'cue_no_longer_eligible'); return }
        let timer: ReturnType<typeof setTimeout> | undefined
        const made = Promise.race([
          cue.resolvePaths(),
          new Promise<string[]>((_, reject) => { timer = setTimeout(() => reject(new Error('resolve timeout')), RESOLVE_TIMEOUT_MS) }),
        ]).catch(() => [] as string[]).finally(() => { if (timer) clearTimeout(timer) })
        let overtaken = false
        const playUrgent = async () => {
          // A more urgent sentence arrived while this one is made. No audio of this cue has started yet.
          while (pending.length && (pending[0]!.priority ?? 0) > (cue.priority ?? 0) && generation === queuedGeneration) {
            overtaken = true
            await run(pending.shift()!, queuedGeneration)
          }
        }
        let paths: string[] | null = null
        while (paths === null) {
          // PIP-807 (Astra 16/12): an urgent cue (a track reference) never waits for this one to be made.
          let mine!: { priority: number, wake: () => void }
          const woken = new Promise<'urgent'>(resolve => { mine = { priority: cue.priority ?? 0, wake: () => resolve('urgent') } })
          resolving = mine
          const first = await Promise.race([made.then(value => ({ value })), woken])
          // (Sol 16/12: only its own waiter - a cue of a cancelled generation must not clear the new one's)
          if (resolving === mine) resolving = null
          if (queuedGeneration !== generation) break
          if (first === 'urgent') await playUrgent()
          else paths = first.value
        }
        // Codex 28/11 (round 2): a cue cancelled or no longer wanted while it was being made is that,
        // not a failure (the diary would count a lap time that was never owed).
        if (queuedGeneration !== generation || paths === null) { emit('cancelled', cue, 'primary', 'generation_changed'); return }
        await playUrgent()
        // The standings snapshot predates the urgent call. Rebuild before speaking.
        if (overtaken && cue.refreshAfterPriority) return await run(cue, queuedGeneration)
        if (queuedGeneration !== generation) { emit('cancelled', cue, 'primary', 'generation_changed'); return }
        if (cue.canPlay && !cue.canPlay()) { emit('skipped', cue, 'primary', 'cue_no_longer_eligible'); return }
        if (paths.length === 0) { emit('playback_error', cue, 'primary', 'resolve_failed'); return }
        if (mustHold(cue, paths) && !(await holdForQuietZone(cue, paths, queuedGeneration))) {
          if (queuedGeneration !== generation) emit('cancelled', cue, 'primary', 'generation_changed')
          return
        }
        let continuing = false
        let complete = true
        for (const path of paths) {
          const outcome = await playPath(cue, path, 'primary', queuedGeneration, continuing)
          if (outcome !== 'ended') complete = false
          // Fallback fragments form one sentence. Eligibility is settled at its first audible clip.
          if (cue.source === 'spotter' && outcome === 'ended') continuing = true
          if (outcome === 'cancelled') return
        }
        if (complete && queuedGeneration === generation) cue.onSentenceEnded?.()
        return
      }
      if (mustHold(cue, [cue.path]) && !(await holdForQuietZone(cue, [cue.path], queuedGeneration))) {
        if (queuedGeneration !== generation) emit('cancelled', cue, 'primary', 'generation_changed')
        return
      }
      const outcome = await playPath(cue, cue.path, 'primary', queuedGeneration)
      if (
        outcome === 'error'
        && cue.fallbackPath
        && cue.fallbackPath !== cue.path
      ) {
        await playPath(cue, cue.fallbackPath, 'fallback', queuedGeneration)
      }
    } catch {
      emit('playback_error', cue, 'primary', 'queue_task_failed')
    }
  }

  function cancelAll(reason = 'runtime_stopped') {
    generation += 1
    resolving?.wake()                       // a cue being made in the old generation stops waiting at once
    pending = []
    for (const audio of tails) {
      try { audio.pause() } catch { /* best effort */ }
    }
    tails.clear()
    if (currentAudio) {
      try {
        currentAudio.pause()
        if (typeof currentAudio.currentTime === 'number') currentAudio.currentTime = 0
      } catch {
        // Best effort: il cambio generazione impedisce comunque nuovi avvii.
      }
    }
    if (currentCue) emit('cancelled', currentCue, 'primary', reason)
    currentAudio = null
    currentCue = null
    tail = Promise.resolve()
  }

  return {
    enqueue,
    cancelAll,
    drain: () => tail,
  }
}
