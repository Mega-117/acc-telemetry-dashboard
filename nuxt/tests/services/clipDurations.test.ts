import { afterEach, expect, it, vi } from 'vitest'
import { createClipDurations } from '~/services/audio/clipDurations'

afterEach(() => vi.useRealTimers())
const file = (duration: number) => Object.assign(new EventTarget(), { duration, preload: '' }) as unknown as HTMLAudioElement

it('reads a clip once and remembers it', async () => {
  const audio = file(2.4), open = vi.fn(() => audio), read = createClipDurations(open)
  const first = read('/a.ogg')
  audio.dispatchEvent(new Event('loadedmetadata'))
  expect(await first).toBe(2.4)
  expect(await read('/a.ogg')).toBe(2.4)
  expect(open).toHaveBeenCalledTimes(1)
})

it('a clip that fails or never answers gives the estimate, and is asked again next time', async () => {
  vi.useFakeTimers()
  const audio = file(0), open = vi.fn(() => audio), read = createClipDurations(open)
  const failed = read('/b.ogg')
  audio.dispatchEvent(new Event('error'))
  expect(await failed).toBe(1.8)
  const silent = read('/b.ogg')
  await vi.advanceTimersByTimeAsync(300)
  expect(await silent).toBe(1.8)
  expect(open).toHaveBeenCalledTimes(2)
  expect(await createClipDurations(() => { throw new Error('no audio') })('/c.ogg')).toBe(1.8)
})
