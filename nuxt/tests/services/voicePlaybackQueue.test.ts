import { useVoiceQuestions } from '~/composables/useVoiceQuestions'
import { createPenaltyPlaybackState } from '~/services/spotter/spotterRadioVoice'
import { describe, expect, it, vi } from 'vitest'
import {
  createVoicePlaybackQueue,
  type VoicePlaybackQueueEvent,
} from '~/services/audio/voicePlaybackQueue'
import type { AudioPlaybackOutcome, PlayableAudio } from '~/services/audio/audioPlayback'

function fakeAudio(): PlayableAudio {
  return {
    duration: 1,
    play: () => Promise.resolve(),
    pause: vi.fn(),
    onended: null,
    onerror: null,
    ondurationchange: null,
  }
}

describe('VoicePlaybackQueue: clips made when their turn comes (user 28/11)', () => {
  it('links withdrawn and completed cues to the actual preceding playback, even after reordering', async () => {
    const events: VoicePlaybackQueueEvent[] = []
    const queue = createVoicePlaybackQueue({ createAudio: fakeAudio, play: async () => 'ended', onEvent: e => events.push(e) })
    queue.enqueue({ id: 'later', path: '/later', source: 'coach', canPlay: () => false })
    queue.enqueue({ id: 'first', correlationId: 'radio-1', path: '/urgent', source: 'spotter', priority: 8 })
    queue.enqueue({ id: 'last', path: '/last', source: 'lap-time' })
    await queue.drain()
    expect(events.find(e => e.kind === 'skipped')).toMatchObject({ previousId: 'radio-1', waitMs: expect.any(Number), reason: 'cue_no_longer_eligible' })
    const last = events.filter(e => e.cue.id === 'last')
    expect(last.at(-1)).toMatchObject({ previousId: 'radio-1', waitMs: last[1]?.waitMs, kind: 'playback_ended' })
  })

  it('a composed cue keeps its place before a later cue, even when it is slow to make', async () => {
    const started: string[] = []
    const queue = createVoicePlaybackQueue({
      createAudio: fakeAudio,
      play: async (_audio, label) => { started.push(label); return 'ended' },
    })
    let release!: (paths: string[]) => void
    queue.enqueue({ id: 'lap', path: '/piece.wav', source: 'lap-time', resolvePaths: () => new Promise(r => { release = r }) })
    queue.enqueue({ id: 'pressure', path: '/pressure.wav', source: 'pressure-warning' })
    await Promise.resolve()
    expect(started).toEqual([])                       // the pressure warning waits for the lap
    release(['blob:lap'])
    await queue.drain()
    expect(started).toEqual(['blob:lap', '/pressure.wav'])
  })

  it('pieces played one by one; a failure to make it is an error, not silence in the diary', async () => {
    const started: string[] = []
    const events: VoicePlaybackQueueEvent[] = []
    const queue = createVoicePlaybackQueue({
      createAudio: fakeAudio,
      play: async (_audio, label) => { started.push(label); return 'ended' },
      onEvent: event => events.push(event),
    })
    queue.enqueue({ id: 'a', path: '/a', source: 'lap-time', resolvePaths: async () => ['/m', '/s', '/p', '/t'] })
    queue.enqueue({ id: 'b', path: '/b', source: 'lap-time', resolvePaths: async () => { throw new Error('x') } })
    await queue.drain()
    expect(started).toEqual(['/m', '/s', '/p', '/t'])
    expect(events.filter(e => e.cue.id === 'b').map(e => `${e.kind}:${e.reason ?? ''}`)).toEqual(['queued:', 'playback_error:resolve_failed'])
  })

  it('Codex 28/11 round 2: cancelled while being made is "cancelled", not a failure', async () => {
    const events: VoicePlaybackQueueEvent[] = []
    const queue = createVoicePlaybackQueue({ createAudio: fakeAudio, play: async () => 'ended', onEvent: e => events.push(e) })
    let fail!: (e: Error) => void
    queue.enqueue({ id: 'lap', path: '/x', source: 'lap-time', resolvePaths: () => new Promise((_, reject) => { fail = reject }) })
    await Promise.resolve(); await Promise.resolve()
    queue.cancelAll('session_changed')
    fail(new Error('aborted'))
    await new Promise(r => setTimeout(r, 0))
    expect(events.map(e => e.kind)).not.toContain('playback_error')
  })

  it('Codex 28/11: a clip that is never made releases the queue after the bound; an unwanted one is not made', async () => {
    vi.useFakeTimers()
    try {
      const started: string[] = []
      const resolver = vi.fn(() => new Promise<string[]>(() => {}))   // a fetch that never answers
      const queue = createVoicePlaybackQueue({
        createAudio: fakeAudio,
        play: async (_audio, label) => { started.push(label); return 'ended' },
      })
      queue.enqueue({ id: 'skip', path: '/x', source: 'lap-time', canPlay: () => false, resolvePaths: resolver })
      queue.enqueue({ id: 'stuck', path: '/y', source: 'lap-time', resolvePaths: () => new Promise<string[]>(() => {}) })
      queue.enqueue({ id: 'next', path: '/pressure.wav', source: 'pressure-warning' })
      await vi.advanceTimersByTimeAsync(3100)
      await queue.drain()
      expect(resolver).not.toHaveBeenCalled()
      expect(started).toEqual(['/pressure.wav'])
    } finally {
      vi.useRealTimers()
    }
  })
})

describe('VoicePlaybackQueue', () => {
  it('riproduce in FIFO e pubblica un outcome terminale per cue', async () => {
    const events: VoicePlaybackQueueEvent[] = []
    const started: string[] = []
    const resolvers: Array<(outcome: AudioPlaybackOutcome) => void> = []
    const queue = createVoicePlaybackQueue({
      createAudio: fakeAudio,
      play: (_audio, label) => new Promise(resolve => {
        started.push(label)
        resolvers.push(resolve)
      }),
      onEvent: event => events.push(event),
    })

    expect(queue.enqueue({ id: 'lap-3', path: '/lap.wav', source: 'lap-time' })).toBe(true)
    expect(queue.enqueue({ id: 'pressure-3', path: '/pressure.wav', source: 'pressure-warning' })).toBe(true)
    await Promise.resolve()
    expect(started).toEqual(['/lap.wav'])
    resolvers[0]?.('ended')
    await vi.waitFor(() => {
      expect(started).toEqual(['/lap.wav', '/pressure.wav'])
    })
    resolvers[1]?.('ended')
    await queue.drain()

    expect(events.map(event => `${event.kind}:${event.cue.id}`)).toEqual([
      'queued:lap-3',
      'queued:pressure-3',
      'playback_started:lap-3',
      'playback_ended:lap-3',
      'playback_started:pressure-3',
      'playback_ended:pressure-3',
    ])
  })

  it('deduplica per cue id e conserva il fallback coach su errore', async () => {
    const events: VoicePlaybackQueueEvent[] = []
    const paths: string[] = []
    const queue = createVoicePlaybackQueue({
      createAudio: fakeAudio,
      play: async (_audio, path) => {
        paths.push(path)
        return path === '/coach.wav' ? 'error' : 'ended'
      },
      onEvent: event => events.push(event),
    })
    const cue = {
      id: 'coach-1',
      path: '/coach.wav',
      fallbackPath: '/reference.wav',
      source: 'coach' as const,
    }
    expect(queue.enqueue(cue)).toBe(true)
    expect(queue.enqueue(cue)).toBe(false)
    await queue.drain()

    expect(paths).toEqual(['/coach.wav', '/reference.wav'])
    expect(events).toContainEqual(expect.objectContaining({
      kind: 'skipped',
      reason: 'duplicate_cue',
    }))
    expect(events).toContainEqual(expect.objectContaining({
      kind: 'playback_ended',
      pathRole: 'fallback',
    }))
  })

  it('un errore della factory non spezza le cue successive', async () => {
    const terminal: string[] = []
    const queue = createVoicePlaybackQueue({
      createAudio: path => {
        if (path === '/broken.wav') throw new Error('broken')
        return fakeAudio()
      },
      play: async () => 'ended',
      onEvent: event => {
        if (event.kind === 'playback_error' || event.kind === 'playback_ended') {
          terminal.push(`${event.cue.id}:${event.kind}`)
        }
      },
    })
    queue.enqueue({ id: 'broken', path: '/broken.wav', source: 'lap-time' })
    queue.enqueue({ id: 'next', path: '/next.wav', source: 'pressure-warning' })
    await queue.drain()
    expect(terminal).toEqual(['broken:playback_error', 'next:playback_ended'])
  })

  it('PIP-697: a failed playback says why (refused play, broken media, watchdog)', async () => {
    const reasons: Record<string, string | undefined> = {}
    const outcomes: Record<string, () => Promise<any>> = {
      '/refused.wav': async () => { throw Object.assign(new Error('no gesture'), { name: 'NotAllowedError' }) },
      '/broken.wav': async () => 'error',
      '/slow.wav': async () => 'timeout',
      '/ok.wav': async () => 'ended',
    }
    const queue = createVoicePlaybackQueue({
      createAudio: () => fakeAudio(),
      play: (_audio: any, path: string) => outcomes[path]!(),
      onEvent: event => { if (event.kind.startsWith('playback_') && event.kind !== 'playback_started') reasons[event.cue.id] = event.reason },
    })
    for (const id of ['refused', 'broken', 'slow', 'ok']) queue.enqueue({ id, path: `/${id}.wav`, source: 'lap-time' })
    await queue.drain()
    expect(reasons).toEqual({ refused: 'play_rejected_NotAllowedError', broken: 'media_error', slow: 'watchdog', ok: undefined })
  })

  it('PIP-784 (Codex 09/12): a recap clip handed over early is stopped by cancelAll while its tail still plays', async () => {
    const audios: PlayableAudio[] = []
    const queue = createVoicePlaybackQueue({
      createAudio: () => { const a = fakeAudio(); audios.push(a); return a },
      play: async () => 'ended',
    })
    queue.enqueue({ id: 'recap', path: '/r.wav', source: 'spotter', earlyEndS: 0.1 })
    queue.enqueue({ id: 'plain', path: '/p.wav', source: 'spotter' })
    await queue.drain()
    queue.cancelAll('urgent')
    expect(audios[0]!.pause).toHaveBeenCalled()          // the recap's tail
    expect(audios[1]!.pause).not.toHaveBeenCalled()      // an ordinary clip that ended is not touched
  })
})

it('Donington 61→62: keep the playing sentence, urgent then valid side then proposal', async () => {
  const starts: string[] = []
  const events: VoicePlaybackQueueEvent[] = []
  let finish!: () => void
  let valid = true
  const queue = createVoicePlaybackQueue({ createAudio: fakeAudio, onEvent: e => events.push(e), play: async (_, path) => {
    starts.push(path)
    if (path === 'active') await new Promise<void>(r => { finish = r })
    return 'ended'
  } })
  const add = (id: string, priority = 0, canPlay = () => true) =>
    queue.enqueue({ id, path: id, priority, source: 'spotter', canPlay })
  add('active')
  await Promise.resolve()
  add('61')
  add('left', 1, () => valid)
  add('right', 1)
  await new Promise(r => setTimeout(r, 58))
  add('62', 2)
  valid = false
  expect(starts).toEqual(['active'])
  finish()
  await queue.drain()
  expect(starts).toEqual(['active', '62', 'right', '61'])
  expect(events.some(e => e.kind === 'playback_ended' && e.reason === 'priority_waited')).toBe(true)
})

it('rechecks after decoding, then finishes even the fallback pieces', async () => {
  let valid = true
  const starts: string[] = []
  const queue = createVoicePlaybackQueue({ createAudio: fakeAudio, play: async (_, path) => {
    starts.push(path)
    if (path === 'a') valid = false
    return 'ended'
  } })
  queue.enqueue({ id: '61', source: 'spotter', path: 'a', canPlay: () => valid,
    resolvePaths: async () => {
      queue.enqueue({ id: '62', source: 'spotter', path: 'box', priority: 2 })
      return ['a', 'b']
    } })
  await queue.drain()
  expect(starts).toEqual(['box', 'a', 'b'])
})

it('refreshes a prepared ranking after a priority call overtakes it', async () => {
  let position = 'P2'
  const starts: string[] = []
  const queue = createVoicePlaybackQueue({ createAudio: fakeAudio, play: async (_, path) => {
    starts.push(path)
    if (path === 'box') position = 'P3'
    return 'ended'
  } })
  queue.enqueue({ id: 'rank', source: 'spotter', path: 'rank', refreshAfterPriority: true,
    resolvePaths: async () => {
      queue.enqueue({ id: '62', source: 'spotter', path: 'box', priority: 2 })
      return [position]
    } })
  await queue.drain()
  expect(starts).toEqual(['box', 'P3'])
})

it('refreshes an expired P2 after six seconds and again after a second priority', async () => {
  let position = 2, clock = Date.now()
  const now = vi.spyOn(Date, 'now').mockImplementation(() => clock)
  const played: string[] = []
  const queue = createVoicePlaybackQueue({ createAudio: fakeAudio, play: async (_, path) => {
    played.push(path)
    if (path.startsWith('box')) { clock += 6000; position++ }
    return 'ended'
  } })
  try {
    const questions = useVoiceQuestions({
      api: () => ({ voiceQuestionTranscribe: async () => ({ ok: true, intent: 'race_status' }),
        getStandingsState: async () => ({ status: 'available', snapshot: { session: { local_car_index: 1 },
          cars: [{ car_index: 1, position, laps: 2, spline_position: .5, realtime_updated_at_ms: clock },
            // PIP-807: race_status needs both neighbours known (answers in whole pieces)
            { car_index: 2, position: position - 1, laps: 2, spline_position: .55, realtime_updated_at_ms: clock, relative_gap_kind: 'time', relative_gap_ms: 1500 },
            { car_index: 3, position: position + 1, laps: 2, spline_position: .45, realtime_updated_at_ms: clock, relative_gap_kind: 'time', relative_gap_ms: -2000 }] } }) }),
      lang: () => 'it', session: () => 'same', fast: () => ({}),
      startRecording: async () => ({ stop: async () => new Int16Array(16000) }),
      speak: (_, current, _trace, refresh) => {
        queue.enqueue({ id: 'rank', source: 'spotter', path: 'rank', refreshAfterPriority: true,
          canResolve: () => current('prepare'), canPlay: current, resolvePaths: async () => {
            const text = await refresh!()
            if (position < 4) queue.enqueue({ id: 'box' + position, source: 'spotter', path: 'box' + position, priority: 2 })
            return [text]
          } })
      },
    })
    await questions.onPhase({ phase: 'start' })
    await questions.onPhase({ phase: 'stop' })
    await queue.drain()
    expect(played.slice(0, 2)).toEqual(['box2', 'box3'])
    expect(played[2]).toMatch(/^Adesso sei quarto,/)          // refreshed after the second priority: P4, not P2
  } finally { now.mockRestore() }
})

it.each([
  { paths: ['dt', 'error'], allowed: true }, { paths: ['error', 'laps'], allowed: true },
  { paths: ['dt', 'timeout'], allowed: true }, { paths: [], allowed: true },
  { paths: ['whole'], allowed: false }, { paths: ['dt', 'laps'], allowed: false },
])('deduplicates only a complete penalty sentence $paths', async ({ paths, allowed }) => {
  const state = createPenaltyPlaybackState()
  const queue = createVoicePlaybackQueue({ createAudio: fakeAudio, play: async (_, path) =>
    path === 'error' || path === 'timeout' ? path : 'ended' })
  queue.enqueue({ id: 'dt', path: 'dt', source: 'spotter', resolvePaths: async () => paths,
    onSentenceEnded: () => state.completed('dt') })
  await queue.drain()
  expect(state.allowed('dt')).toBe(allowed)
})

// PIP-807 (Astra 16/12): a track reference must not wait for an answer still being made while nothing is playing.
describe('VoicePlaybackQueue: an urgent cue does not wait for a slow one being made (PIP-807)', () => {
  it('plays the urgent cue at once, then the slow one when it is ready', async () => {
    const started: string[] = []
    const queue = createVoicePlaybackQueue({ createAudio: fakeAudio, play: async (_a, label) => { started.push(label); return 'ended' } })
    let release!: (paths: string[]) => void
    queue.enqueue({ id: 'answer', path: '/answer', source: 'spotter', resolvePaths: () => new Promise(r => { release = r }) })
    await Promise.resolve(); await Promise.resolve()
    queue.enqueue({ id: 'reference', path: '/reference', source: 'track-reference', priority: 1.8 })
    for (let i = 0; i < 10; i++) await Promise.resolve()
    expect(started).toEqual(['/reference'])            // said while the answer is still being made
    release(['/answer-made'])
    await queue.drain()
    expect(started).toEqual(['/reference', '/answer-made'])
  })
})

describe('VoicePlaybackQueue: a cancelled cue being made never blocks the next generation (Sol 16/12)', () => {
  it('an urgent cue of the new generation still jumps ahead of a slow one', async () => {
    const started: string[] = []
    const queue = createVoicePlaybackQueue({ createAudio: fakeAudio, play: async (_a, label) => { started.push(label); return 'ended' } })
    let releaseA!: (paths: string[]) => void, releaseB!: (paths: string[]) => void
    queue.enqueue({ id: 'A', path: '/a', source: 'spotter', resolvePaths: () => new Promise(r => { releaseA = r }) })
    await Promise.resolve(); await Promise.resolve()
    queue.cancelAll()
    queue.enqueue({ id: 'B', path: '/b', source: 'spotter', resolvePaths: () => new Promise(r => { releaseB = r }) })
    await Promise.resolve(); await Promise.resolve()
    releaseA(['/a-made'])
    for (let i = 0; i < 10; i++) await Promise.resolve()
    queue.enqueue({ id: 'ref', path: '/ref', source: 'track-reference', priority: 1.8 })
    for (let i = 0; i < 10; i++) await Promise.resolve()
    expect(started).toEqual(['/ref'])
    releaseB(['/b-made'])
    await queue.drain()
    expect(started).toEqual(['/ref', '/b-made'])
  })
})

// PIP-807 phase 3 (owner 16/12): a sentence never starts if it would cover a track reference; it waits, the
// reference plays on time, then the sentence; past the hold limit it is dropped, never started inside the zone.
describe('quiet zone before a track reference', () => {
  it('a long sentence waits, the reference arriving meanwhile plays first, then the sentence', async () => {
    const played: string[] = []
    let refDue = true
    const queue = createVoicePlaybackQueue({
      createAudio: fakeAudio, sleep: async () => { await Promise.resolve() },
      play: async (_, path) => { played.push(path); if (path === 'ref') refDue = false; return 'ended' },
      startGate: cue => (cue.source === 'track-reference' || !refDue ? 0 : 1000),
    })
    queue.enqueue({ id: 'answer', source: 'spotter', path: 'answer' })
    await Promise.resolve(); await Promise.resolve()
    queue.enqueue({ id: 'ref', source: 'track-reference', path: 'ref', priority: 1.8 })
    await queue.drain()
    expect(played).toEqual(['ref', 'answer'])
  })
  it('past the hold limit the sentence is dropped, never started inside the zone', async () => {
    const events: string[] = []
    let clock = 0
    const spy = vi.spyOn(performance, 'now').mockImplementation(() => clock)
    try {
      const queue = createVoicePlaybackQueue({
        createAudio: fakeAudio, maxHoldMs: 1000, sleep: async ms => { clock += ms },
        play: async () => 'ended', startGate: () => 500,
        onEvent: e => events.push(`${e.kind}:${e.reason ?? ''}`),
      })
      queue.enqueue({ id: 'long', source: 'spotter', path: 'long' })
      await queue.drain()
      expect(events).toContain('skipped:quiet_zone_expired')
      expect(events.some(e => e.startsWith('playback_started'))).toBe(false)
    } finally { spy.mockRestore() }
  })
  it('an exempt cue of the same rank (the lap time) plays while a sentence waits (Astra 16/12)', async () => {
    const played: string[] = []
    let holding = true
    const queue = createVoicePlaybackQueue({
      createAudio: fakeAudio, sleep: async () => { holding = false },
      play: async (_, path) => { played.push(path); return 'ended' },
      startGate: cue => (cue.source === 'lap-time' || !holding ? 0 : 1000),
    })
    queue.enqueue({ id: 'answer', source: 'spotter', path: 'answer' })
    queue.enqueue({ id: 'lap', source: 'lap-time', path: 'lap' })
    await queue.drain()
    expect(played).toEqual(['lap', 'answer'])
  })
  it('something urgent arriving while the gate is read goes first (Astra 16/12)', async () => {
    const played: string[] = []
    let enqueueUrgent: (() => void) | null = null
    const queue = createVoicePlaybackQueue({
      createAudio: fakeAudio, sleep: async () => {},
      play: async (_, path) => { played.push(path); return 'ended' },
      startGate: cue => {
        if (cue.id === 'answer' && enqueueUrgent) { const f = enqueueUrgent; enqueueUrgent = null; return Promise.resolve().then(() => { f(); return 0 }) }
        return cue.id === 'answer' ? Promise.resolve(0) : 0
      },
    })
    enqueueUrgent = () => queue.enqueue({ id: 'box', source: 'spotter', path: 'box', priority: 2 })
    queue.enqueue({ id: 'answer', source: 'spotter', path: 'answer' })
    await queue.drain()
    expect(played).toEqual(['box', 'answer'])
  })
  it('the stop question waits like the rest but is never dropped by the hold limit (Astra 16/12)', async () => {
    let clock = 0
    const spy = vi.spyOn(performance, 'now').mockImplementation(() => clock)
    try {
      const played: string[] = []
      const queue = createVoicePlaybackQueue({
        createAudio: fakeAudio, maxHoldMs: 1000, sleep: async ms => { clock += ms },
        play: async (_, p) => { played.push(p); return 'ended' }, startGate: () => (clock < 3000 ? 500 : 0),
      })
      queue.enqueue({ id: 'ask', source: 'spotter', path: 'ask', noHoldExpiry: true })
      await queue.drain()
      expect(played).toEqual(['ask'])
    } finally { spy.mockRestore() }
  })
  it('a short cue that fits before the reference plays while a long one waits (Sol 16/12)', async () => {
    const played: string[] = []
    let rounds = 0
    const queue = createVoicePlaybackQueue({
      createAudio: fakeAudio, sleep: async () => { rounds++ },
      play: async (_, p) => { played.push(p); return 'ended' },
      startGate: cue => Promise.resolve(cue.id === 'ask' && rounds < 2 ? 800 : 0),
    })
    queue.enqueue({ id: 'ask', source: 'spotter', path: 'ask', noHoldExpiry: true })
    queue.enqueue({ id: 'short', source: 'spotter', path: 'short' })
    await queue.drain()
    expect(played).toEqual(['short', 'ask'])
  })
  it('without a gate nothing changes', async () => {
    const played: string[] = []
    const queue = createVoicePlaybackQueue({ createAudio: fakeAudio, play: async (_, p) => { played.push(p); return 'ended' } })
    queue.enqueue({ id: 'a', source: 'spotter', path: 'a' })
    await queue.drain()
    expect(played).toEqual(['a'])
  })
})
