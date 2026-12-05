// User 28/11: any lap time composed from pieces (minutes, seconds, "punto", tenth) into ONE clip.
import { describe, expect, it } from 'vitest'
import {
  composedLapTimeName,
  composedLapTimePaths,
  lapTimePartPath,
  lapTimeParts,
  tenthsFromParts,
} from '~/services/overlay/lapTimeAnnouncer'
import { composeWav, concatPcmWavs, parsePcmWav } from '~/services/audio/wavConcat'

function wav(samples: number[], rate = 24000, channels = 1, bits = 16): ArrayBuffer {
  const data = new Int16Array(samples)
  const buffer = new ArrayBuffer(44 + data.byteLength)
  const view = new DataView(buffer)
  const w = (o: number, s: string) => { for (let i = 0; i < s.length; i++) view.setUint8(o + i, s.charCodeAt(i)) }
  w(0, 'RIFF'); view.setUint32(4, 36 + data.byteLength, true); w(8, 'WAVE')
  w(12, 'fmt '); view.setUint32(16, 16, true); view.setUint16(20, 1, true); view.setUint16(22, channels, true)
  view.setUint32(24, rate, true); view.setUint32(28, rate * channels * bits / 8, true); view.setUint16(32, channels * bits / 8, true)
  view.setUint16(34, bits, true); w(36, 'data'); view.setUint32(40, data.byteLength, true)
  new Int16Array(buffer, 44).set(data)
  return buffer
}

describe('lap time pieces', () => {
  it.each([
    [85_349, 'minsec-85 pt-3', 853],                      // 1:25.349 -> 1:25.3, two pieces (owner 05/12, version B)
    [125_999, 'minsec-125 pt-9', 1259],                   // 2:05.9: seconds under ten
    [239_999, 'minsec-239 pt-9', 2399],                   // 3:59.9: the last two-piece time
    [240_000, 'min-4 sec-0 point tenth-0', 2400],         // 4:00.0: four pieces again
    [58_300, 'sec-58 point tenth-3', 583],                // under a minute: no minutes piece
    [660_000, 'min-11 sec-0 point tenth-0', 6600],        // 11:00.0
    [1_203_456, 'min-20 sec-3 point tenth-4', 12034],     // 20:03.4 (Nordschleife traffic)
    [3_599_999, 'min-59 sec-59 point tenth-9', 35999],
  ])('%i ms -> %s', (ms, pieces, tenths) => {
    const parts = lapTimeParts(ms)!
    expect(parts.map(p => p.kind === 'point' ? 'point' : `${p.kind}-${p.value}`).join(' ')).toBe(pieces)
    expect(tenthsFromParts(parts)).toBe(tenths)
    expect(tenths).toBe(Math.floor(ms / 100))
  })

  it.each([null, 0, -5, Number.NaN, 3_600_000])('%s ms is not announced', (ms) => {
    expect(lapTimeParts(ms as number | null)).toBeNull()
  })

  it('paths per voice, "giro non valido" first; the diary name is read back from the pieces', () => {
    expect(composedLapTimePaths(85_349, false, 'if_sara')).toEqual([
      '/voice/qualifying/time-invalid-if_sara.wav',
      '/voice/qualifying/time-ms-1-25-if_sara.wav',
      '/voice/qualifying/time-pt-3-if_sara.wav',
    ])
    expect(composedLapTimePaths(null, false, 'af_heart')).toEqual(['/voice/qualifying/time-invalid-af_heart.wav'])
    expect(composedLapTimeName(lapTimeParts(85_349)!, 'if_sara')).toBe('lap-time-0853-if_sara.composed')
    expect(lapTimePartPath({ kind: 'point', value: 0 }, 'am_michael')).toBe('/voice/qualifying/time-point-am_michael.wav')
  })
})

describe('one clip from the pieces', () => {
  it('joins the samples in order, with one valid header', async () => {
    const blob = concatPcmWavs([parsePcmWav(wav([1, 2, 3])), parsePcmWav(wav([4, 5]))])
    const joined = parsePcmWav(await blob.arrayBuffer())
    expect(Array.from(new Int16Array(joined.data.buffer.slice(joined.data.byteOffset, joined.data.byteOffset + joined.data.byteLength)))).toEqual([1, 2, 3, 4, 5])
    expect([joined.sampleRate, joined.channels, joined.bitsPerSample]).toEqual([24000, 1, 16])
  })

  it('user 01/12 evening: 0.3 s of plain silence at both ends when asked, the samples untouched', async () => {
    const blob = concatPcmWavs([parsePcmWav(wav([1, 2, 3])), parsePcmWav(wav([4, 5]))], 300)
    const joined = parsePcmWav(await blob.arrayBuffer())
    const s = Array.from(new Int16Array(joined.data.buffer.slice(joined.data.byteOffset, joined.data.byteOffset + joined.data.byteLength)))
    const edge = 24000 * 0.3
    expect(s.length).toBe(5 + 2 * edge)
    expect(s.slice(0, edge).every(v => v === 0) && s.slice(-edge).every(v => v === 0)).toBe(true)
    expect(s.slice(edge, edge + 5)).toEqual([1, 2, 3, 4, 5])
  })

  it('refuses pieces of different formats or that are not WAV', () => {
    expect(() => concatPcmWavs([parsePcmWav(wav([1])), parsePcmWav(wav([1], 22050))])).toThrow('differ')
    expect(() => parsePcmWav(new TextEncoder().encode('OggS....').buffer as ArrayBuffer)).toThrow()
  })

  it('a missing piece fails the whole (the page then falls back to the pieces one by one)', async () => {
    const fetchOk = (async (path: string) => new Response(wav(path.endsWith('a') ? [1] : [2]))) as unknown as typeof fetch
    const blob = await composeWav(['/a', '/b'], fetchOk)
    expect(blob.size).toBe(44 + 4)
    const fetchMissing = (async (path: string) => path === '/b' ? new Response('', { status: 404 }) : new Response(wav([1]))) as unknown as typeof fetch
    await expect(composeWav(['/a', '/b'], fetchMissing)).rejects.toThrow('missing voice piece /b')
  })
})
