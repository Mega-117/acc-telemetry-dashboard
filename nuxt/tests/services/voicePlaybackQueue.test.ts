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
