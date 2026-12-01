import { describe, expect, it, vi } from 'vitest'
import { resolveWholeSentence, URGENT_PEEK_MS, WHOLE_DEADLINE_MS, wholeSentenceText } from '~/services/spotter/spotterWholeSentence'

const WAV64 = btoa('RIFF....WAVEfmt ')
const ok = (cached = false) => ({ ok: true, dataBase64: WAV64, cached })
const base = { text: 'Auto ferma a trecento metri, sul lato destro.', voice: 'if_sara', speed: 1.15, decode: async () => ({}) }

describe('wholeSentenceText', () => {
  it('joins the parts in the voice language as one sentence', () => {
    const clips = { spAriaA: 'aria', spGradi8: 'otto gradi.', spAsfaltoA: 'asfalto', spGradi10: 'dieci gradi.' }
    expect(wholeSentenceText(['spAriaA', 'spGradi8', 'spAsfaltoA', 'spGradi10'], clips)).toBe('Aria otto gradi. Asfalto dieci gradi.')
  })
  it('a part without text gives no sentence (the clips play): never a sentence with a hole', () => {
    expect(wholeSentenceText(['spBenzinaStint', 'spDur9'], { spBenzinaStint: 'la benzina ti permette uno stint di' })).toBeNull()
    expect(wholeSentenceText([], {})).toBeNull()
  })
})

describe('resolveWholeSentence', () => {
  it('a normal call waits for the sentence and plays it whole', async () => {
    const out = await resolveWholeSentence({ ...base, urgent: false, synthesize: async () => ok() })
    expect(out.kind).toBe('whole')
  })

  it('a normal call never waits past the deadline (the clips play)', async () => {
    vi.useFakeTimers()
    const never = () => new Promise<never>(() => {})
    const pending = resolveWholeSentence({ ...base, urgent: false, synthesize: never })
    await vi.advanceTimersByTimeAsync(WHOLE_DEADLINE_MS + 1)
    expect(await pending).toEqual({ kind: 'pieces', reason: 'timeout' })
    vi.useRealTimers()
  })

  it('an urgent call takes only a sentence already on disk, never a fresh synthesis', async () => {
    expect((await resolveWholeSentence({ ...base, urgent: true, synthesize: async () => ok(true) })).kind).toBe('whole')
    expect(await resolveWholeSentence({ ...base, urgent: true, synthesize: async () => ok(false) }))
      .toEqual({ kind: 'pieces', reason: 'urgent-not-ready' })
    vi.useFakeTimers()
    const slow = vi.fn(() => new Promise<ReturnType<typeof ok>>(resolve => setTimeout(() => resolve(ok(true)), 400)))
    const pending = resolveWholeSentence({ ...base, urgent: true, synthesize: slow })
    await vi.advanceTimersByTimeAsync(URGENT_PEEK_MS + 1)
    expect(await pending).toEqual({ kind: 'pieces', reason: 'urgent-not-ready' })
    expect(slow).toHaveBeenCalledTimes(1)                     // still asked: on disk for the next time
    vi.useRealTimers()
  })

  it('an error, a refusal or an undecodable answer plays the clips, never silence', async () => {
    expect(await resolveWholeSentence({ ...base, urgent: false, synthesize: async () => { throw new Error('ipc') } }))
      .toEqual({ kind: 'pieces', reason: 'error', error: 'ipc' })
    expect(await resolveWholeSentence({ ...base, urgent: false, synthesize: async () => ({ ok: false, error: 'busy' }) }))
      .toEqual({ kind: 'pieces', reason: 'error', error: 'busy' })
  })

  it('prova 01/12: the refusal code reaches the diary, free text never does', async () => {
    expect(await resolveWholeSentence({ ...base, urgent: false, synthesize: async () => ({ ok: false, error: 'not-allowed' }) }))
      .toEqual({ kind: 'pieces', reason: 'error', error: 'not-allowed' })
    expect(await resolveWholeSentence({ ...base, urgent: false, synthesize: async () => ({ ok: false, error: 'Servizio Kokoro incompatibile: identita runtime' }) }))
      .toEqual({ kind: 'pieces', reason: 'error', error: 'service' })
    expect(await resolveWholeSentence({ ...base, urgent: false, synthesize: async () => ({ ok: true }) }))
      .toEqual({ kind: 'pieces', reason: 'error', error: 'no-data' })
  })

  it('an undecodable answer plays the clips', async () => {
    expect(await resolveWholeSentence({ ...base, urgent: false, synthesize: async () => ok(), decode: async () => { throw new Error('bad') } }))
      .toEqual({ kind: 'pieces', reason: 'undecodable' })
  })
})
