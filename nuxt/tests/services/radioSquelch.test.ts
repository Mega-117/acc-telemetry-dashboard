// PIP-807: the squelch is short and plays straight to the output (never through the voice queue).
import { describe, expect, it, vi } from 'vitest'
import { playRadioSquelch, playRadioSquelchFile, SQUELCH_SHAPE, SQUELCH_VOLUME } from '~/services/audio/radioSquelch'

function fakeContext() {
  const node = () => ({ connect: vi.fn(function (this: unknown, next: unknown) { return next }) })
  const gain = { ...node(), gain: { value: 0 } }
  const band = { ...node(), type: '', frequency: { value: 0 }, Q: { value: 0 } }
  const source = { ...node(), buffer: null as unknown, start: vi.fn(), onended: null as null | (() => void) }
  const data = new Float32Array(48000)
  const ctx = {
    sampleRate: 48000, destination: {}, close: vi.fn(async () => {}),
    createBuffer: vi.fn((_c: number, n: number) => ({ getChannelData: () => data.subarray(0, n), length: n })),
    createBufferSource: () => source, createBiquadFilter: () => band, createGain: () => gain,
  }
  return { ctx, source, gain, data }
}

describe('radio squelch (PIP-807)', () => {
  it.each(['open', 'close'] as const)('%s is short and starts at once', kind => {
    const { ctx, source, gain } = fakeContext()
    const out = playRadioSquelch(kind, () => ctx as unknown as AudioContext)
    expect(out.seconds).toBeLessThanOrEqual(0.2)
    expect(gain.gain.value).toBe(SQUELCH_SHAPE[kind].gain)
    expect(gain.gain.value).toBeGreaterThanOrEqual(0.5)          // owner 22/12: louder
    expect(gain.gain.value).toBeLessThan(1)
    expect(source.start).toHaveBeenCalled()
    expect(ctx.createBuffer.mock.calls[0]![1]).toBe(Math.round(48000 * SQUELCH_SHAPE[kind].seconds))
    source.onended?.()
    expect(ctx.close).toHaveBeenCalled()
  })
})

// PIP-807 phase 6: a real recorded radio sound; the synthetic one only if the file cannot play
describe('recorded squelch', () => {
  it('plays the file for open and close, falls back on failure', async () => {
    const played: string[] = []
    const fallback = vi.fn()
    const loud = { play: async () => {}, volume: 1 }
    playRadioSquelchFile('open', () => loud as unknown as HTMLAudioElement, fallback)
    expect(loud.volume).toBe(SQUELCH_VOLUME.open)
    playRadioSquelchFile('close', () => loud as unknown as HTMLAudioElement, fallback)
    expect(loud.volume).toBe(SQUELCH_VOLUME.close)
    playRadioSquelchFile('open', path => ({ play: async () => { played.push(path) }, volume: 1 }) as unknown as HTMLAudioElement, fallback)
    playRadioSquelchFile('close', path => ({ play: async () => { played.push(path) }, volume: 1 }) as unknown as HTMLAudioElement, fallback)
    await Promise.resolve()
    expect(played).toEqual(['/voice/fx/radio-open.ogg', '/voice/fx/radio-close.ogg'])
    playRadioSquelchFile('open', () => ({ play: () => Promise.reject(new Error('x')), volume: 1 }) as unknown as HTMLAudioElement, fallback)
    await Promise.resolve(); await Promise.resolve()
    expect(fallback).toHaveBeenCalledWith('open')
  })
})
