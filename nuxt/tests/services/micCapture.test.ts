// PIP-801: the recorded question leaves as 16 kHz 16-bit PCM.
import { describe, expect, it, vi } from 'vitest'
import { pcmToBase64, toPcm16k, startMicRecording } from '~/services/audio/micCapture'

describe('mic capture', () => {
  it('48 kHz float -> 16 kHz int16, full scale kept, length a third', () => {
    const one = new Float32Array(4800).fill(0.5)
    const pcm = toPcm16k([one, one], 48000)
    expect(pcm.length).toBe(3200)
    expect(pcm[0]).toBe(Math.round(0.5 * 32767))
    expect(toPcm16k([new Float32Array([2, -2])], 16000)).toEqual(new Int16Array([32767, -32768]))
  })
  it('base64 of the raw bytes', () => {
    expect(pcmToBase64(new Int16Array([1, -1]))).toBe(btoa(String.fromCharCode(1, 0, 255, 255)))
  })
})

it('releases the granted stream even if the audio graph cannot start', async () => {
  const stop = vi.fn(), close = vi.fn(async () => {})
  vi.stubGlobal('navigator', { mediaDevices: { getUserMedia: async () => ({ getTracks: () => [{ stop }] }) } })
  vi.stubGlobal('AudioContext', class {
    close = close
    createMediaStreamSource() { throw new Error('device lost') }
  })
  try {
    await expect(startMicRecording()).rejects.toThrow('device lost')
    expect(stop).toHaveBeenCalledOnce()
    expect(close).toHaveBeenCalledOnce()
  } finally { vi.unstubAllGlobals() }
})
