import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import {
  AUDIO_WATCHDOG_FALLBACK_S,
  AUDIO_WATCHDOG_MARGIN_S,
  playAudioWithWatchdog,
  type PlayableAudio,
} from '~/services/audio/audioPlayback'

class FakeAudio implements PlayableAudio {
  duration = Number.NaN
  currentTime = 0
  onended: (() => void) | null = null
  onerror: (() => void) | null = null
  ondurationchange: (() => void) | null = null
  paused = false
  playRejects = false

  play(): Promise<void> {
    return this.playRejects ? Promise.reject(new Error('nope')) : Promise.resolve()
  }

  pause(): void {
    this.paused = true
  }

  setDuration(seconds: number) {
    this.duration = seconds
    this.ondurationchange?.()
  }
}

// Owner 09/12 (session recap only): the queue moves on 0.1 s before the clip ends; the clip keeps playing.
describe('playAudioWithWatchdog early end (recap)', () => {
  beforeEach(() => { vi.useFakeTimers() })
  afterEach(() => { vi.useRealTimers() })
  it('resolves earlyEndS before the end without pausing the clip; without it waits for the end', async () => {
    const el = new FakeAudio()
    el.duration = 2
    let result: string | null = null
    void playAudioWithWatchdog(el, { earlyEndS: 0.1 }).then((r) => { result = r })
    await vi.advanceTimersByTimeAsync(1850)
    expect(result).toBeNull()
    await vi.advanceTimersByTimeAsync(100)
    expect(result).toBe('ended')
    expect(el.paused).toBe(false)
    const plain = new FakeAudio()
    plain.duration = 2
    let plainResult: string | null = null
    void playAudioWithWatchdog(plain).then((r) => { plainResult = r })
    await vi.advanceTimersByTimeAsync(2500)
    expect(plainResult).toBeNull()
    plain.onended?.()
    await vi.advanceTimersByTimeAsync(0)
    expect(plainResult).toBe('ended')
  })
  it('waits for the duration when it is not known at start', async () => {
    const el = new FakeAudio()
    let result: string | null = null
    void playAudioWithWatchdog(el, { earlyEndS: 0.1 }).then((r) => { result = r })
    await vi.advanceTimersByTimeAsync(500)
    expect(result).toBeNull()
    el.currentTime = 0.5
    el.setDuration(1.5)
    await vi.advanceTimersByTimeAsync(899)
    expect(result).toBeNull()
    await vi.advanceTimersByTimeAsync(2)
    expect(result).toBe('ended')
  })
})

describe('playAudioWithWatchdog (PIP-254)', () => {
  it('notifies actual start and ignores an observer failure', async () => {
    const el = new FakeAudio()
    const onStarted = vi.fn(() => { throw Error('analytics unavailable') })
    const done = playAudioWithWatchdog(el, { onStarted })
    await Promise.resolve()
    expect(onStarted).toHaveBeenCalledOnce()
    el.onended?.()
    await expect(done).resolves.toBe('ended')
  })

  beforeEach(() => {
    vi.useFakeTimers()
  })
  afterEach(() => {
    vi.useRealTimers()
  })

  it('risolve "ended" alla fine naturale della traccia', async () => {
    const el = new FakeAudio()
    const done = playAudioWithWatchdog(el)
    el.onended?.()
    await expect(done).resolves.toBe('ended')
    expect(el.paused).toBe(false)
  })

  it('risolve "error" su onerror', async () => {
    const el = new FakeAudio()
    const done = playAudioWithWatchdog(el)
    el.onerror?.()
    await expect(done).resolves.toBe('error')
  })

  it('risolve "error" se play() viene rifiutato', async () => {
    const el = new FakeAudio()
    el.playRejects = true
    await expect(playAudioWithWatchdog(el)).resolves.toBe('error')
  })

  it('senza durata nota scatta il fallback assoluto e mette in pausa', async () => {
    const warn = vi.fn()
    const el = new FakeAudio()
    const done = playAudioWithWatchdog(el, { label: 'x.wav', warn })
    await vi.advanceTimersByTimeAsync(AUDIO_WATCHDOG_FALLBACK_S * 1000 - 1)
    expect(warn).not.toHaveBeenCalled()
    await vi.advanceTimersByTimeAsync(2)
    await expect(done).resolves.toBe('timeout')
    expect(el.paused).toBe(true)
    expect(warn).toHaveBeenCalledTimes(1)
    expect(warn.mock.calls[0]?.[0]).toContain('x.wav')
  })

  it('con durata nota il watchdog si tara su durata + margine', async () => {
    const el = new FakeAudio()
    const done = playAudioWithWatchdog(el, { warn: vi.fn() })
    el.setDuration(2)
    // a durata+margine - epsilon non e' ancora scattato
    await vi.advanceTimersByTimeAsync((2 + AUDIO_WATCHDOG_MARGIN_S) * 1000 - 5)
    let resolved = false
    void done.then(() => { resolved = true })
    await Promise.resolve()
    expect(resolved).toBe(false)
    await vi.advanceTimersByTimeAsync(10)
    await expect(done).resolves.toBe('timeout')
  })

  it('una traccia che finisce prima del watchdog non produce warn dopo', async () => {
    const warn = vi.fn()
    const el = new FakeAudio()
    const done = playAudioWithWatchdog(el, { warn })
    el.setDuration(1)
    el.onended?.()
    await expect(done).resolves.toBe('ended')
    await vi.advanceTimersByTimeAsync((1 + AUDIO_WATCHDOG_MARGIN_S) * 1000 + 100)
    expect(warn).not.toHaveBeenCalled()
    expect(el.paused).toBe(false)
  })

  it('la coda a valle prosegue dopo un timeout (scenario bug 2026-07-08c)', async () => {
    const stuck = new FakeAudio()
    const next = new FakeAudio()
    const order: string[] = []
    let queue = Promise.resolve()
    queue = queue.then(() => playAudioWithWatchdog(stuck, { warn: vi.fn() }).then(() => { order.push('stuck') }))
    queue = queue.then(() => playAudioWithWatchdog(next, { warn: vi.fn() }).then(() => { order.push('next') }))
    await vi.advanceTimersByTimeAsync(AUDIO_WATCHDOG_FALLBACK_S * 1000 + 10)
    next.onended?.()
    await queue
    expect(order).toEqual(['stuck', 'next'])
  })
})
