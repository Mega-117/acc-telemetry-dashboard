import { afterEach, describe, expect, it, vi } from 'vitest'
import { lapTimePrefetchTenths } from '~/services/overlay/lapTimeAnnouncer'
import { createLapTimePrefetcher, LAP_TIME_SENTENCE_SPEED, temporaryAudioUrl } from '~/services/spotter/lapTimePrefetch'

describe('createLapTimePrefetcher', () => {
  it('asks the neighbouring lap times one at a time, at the lap-time speed', async () => {
    const asked: Array<{ text: string, voice: string, speed: number }> = []
    const prefetch = createLapTimePrefetcher(() => true)
    await prefetch(894, 'if_sara', 'it', async (request) => { asked.push(request as never); return {} as never })
    expect(asked.length).toBe(lapTimePrefetchTenths(894).length)
    expect(asked.every(a => a.voice === 'if_sara' && a.speed === LAP_TIME_SENTENCE_SPEED)).toBe(true)
  })

  it('a newer lap stops the older preparation', async () => {
    let release: () => void = () => {}
    const asked: string[] = []
    const prefetch = createLapTimePrefetcher(() => true)
    const first = prefetch(894, 'if_sara', 'it', async ({ text }) => {
      asked.push(text)
      await new Promise<void>((resolve) => { release = resolve })
      return {} as never
    })
    const second = prefetch(895, 'if_sara', 'it', async ({ text }) => { asked.push(text); return {} as never })
    release()
    await Promise.all([first, second])
    // the first run stopped after its first request: everything else belongs to the newer lap
    expect(asked.length).toBe(1 + lapTimePrefetchTenths(895).length)
  })

  it('stops at once when the service is busy or the voice is off', async () => {
    const busy = vi.fn(async () => ({ error: 'busy' }) as never)
    await createLapTimePrefetcher(() => true)(894, 'if_sara', 'it', busy)
    expect(busy).toHaveBeenCalledTimes(1)
    const never = vi.fn(async () => ({}) as never)
    await createLapTimePrefetcher(() => false)(894, 'if_sara', 'it', never)
    expect(never).not.toHaveBeenCalled()
  })
})

describe('temporaryAudioUrl', () => {
  afterEach(() => { vi.useRealTimers(); vi.restoreAllMocks() })

  it('releases the URL after five minutes', () => {
    vi.useFakeTimers()
    const create = vi.spyOn(URL, 'createObjectURL').mockReturnValue('blob:x')
    const revoke = vi.spyOn(URL, 'revokeObjectURL').mockImplementation(() => {})
    expect(temporaryAudioUrl(new Blob(['a']))).toBe('blob:x')
    expect(create).toHaveBeenCalledTimes(1)
    vi.advanceTimersByTime(5 * 60_000 - 1)
    expect(revoke).not.toHaveBeenCalled()
    vi.advanceTimersByTime(1)
    expect(revoke).toHaveBeenCalledWith('blob:x')
  })
})
