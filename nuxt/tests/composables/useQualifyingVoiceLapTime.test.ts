import { afterEach, describe, expect, it, vi } from 'vitest'
import { useQualifyingVoice } from '~/composables/useQualifyingVoice'

async function flushAudioQueue() {
  for (let i = 0; i < 12; i += 1) {
    await new Promise(resolve => setTimeout(resolve, 0))
  }
}

function pcmWav(): ArrayBuffer {
  const buffer = new ArrayBuffer(46)
  const view = new DataView(buffer)
  const w = (o: number, s: string) => { for (let i = 0; i < s.length; i++) view.setUint8(o + i, s.charCodeAt(i)) }
  w(0, 'RIFF'); view.setUint32(4, 38, true); w(8, 'WAVE'); w(12, 'fmt '); view.setUint32(16, 16, true)
  view.setUint16(20, 1, true); view.setUint16(22, 1, true); view.setUint32(24, 24000, true)
  view.setUint32(28, 48000, true); view.setUint16(32, 2, true); view.setUint16(34, 16, true)
  w(36, 'data'); view.setUint32(40, 2, true)
  return buffer
}

function installAudioMock(options: { missing?: string } = {}) {
  const played: string[] = []
  const fetched: string[] = []

  class MockAudio {
    src: string
    currentTime = 0
    onended: (() => void) | null = null
    onerror: (() => void) | null = null
    constructor(src: string) { this.src = src; played.push(src) }
    play() { setTimeout(() => this.onended?.(), 0); return Promise.resolve() }
    pause() {}
    load() {}
  }

  vi.stubGlobal('window', {})
  vi.stubGlobal('Audio', MockAudio)
  vi.stubGlobal('fetch', async (path: string) => {
    fetched.push(path)
    return options.missing && path.includes(options.missing) ? new Response('', { status: 404 }) : new Response(pcmWav())
  })
  vi.stubGlobal('URL', { ...URL, createObjectURL: () => 'blob:composed', revokeObjectURL: () => {} })
  return { played, fetched }
}

afterEach(() => {
  vi.unstubAllGlobals()
})

describe('useQualifyingVoice lap time announcements (user 28/11: composed)', () => {
  it('any time is one clip made of its pieces', async () => {
    const { played, fetched } = installAudioMock()
    const voice = useQualifyingVoice(path => path, () => 'if_sara', () => true, () => 'qualifying')

    voice.announceLap(1, 90_999, true)       // 1:30.9
    await flushAudioQueue()

    expect(fetched).toEqual([
      '/voice/qualifying/time-min-1-if_sara.wav', '/voice/qualifying/time-sec-30-if_sara.wav',
      '/voice/qualifying/time-point-if_sara.wav', '/voice/qualifying/time-tenth-9-if_sara.wav',
    ])
    expect(played).toEqual(['blob:composed'])
  })

  it('also beyond the old 1:20-2:30 range (Nordschleife 8:12.4)', async () => {
    const { fetched, played } = installAudioMock()
    const voice = useQualifyingVoice(path => path, () => 'af_heart', () => true, () => 'qualifying')
    voice.announceLap(1, 492_400, true)
    await flushAudioQueue()
    expect(fetched[0]).toBe('/voice/qualifying/time-min-8-af_heart.wav')
    expect(played).toEqual(['blob:composed'])
  })

  it('Codex 28/11: a piece that cannot be joined says nothing (never half a time)', async () => {
    const { played } = installAudioMock({ missing: 'time-point' })
    const voice = useQualifyingVoice(path => path, () => 'im_nicola', () => true, () => 'qualifying')
    voice.announceLap(1, 90_999, true)
    await flushAudioQueue()
    expect(played).toEqual([])
  })

  it('annuncia il giro invalidato senza dire un tempo non valido', async () => {
    const { fetched } = installAudioMock()
    const voice = useQualifyingVoice(path => path, () => 'if_sara', () => true, () => 'qualifying')
    voice.announceLap(1, 90_320, false)
    await flushAudioQueue()
    expect(fetched).toEqual(['/voice/qualifying/time-invalid-if_sara.wav'])
  })

  it('from 60 minutes on nothing is said', async () => {
    const { played, fetched } = installAudioMock()
    const voice = useQualifyingVoice(path => path, () => 'if_sara', () => true, () => 'qualifying')
    voice.announceLap(1, 3_600_000, true)
    await flushAudioQueue()
    expect([played, fetched]).toEqual([[], []])
  })
})
