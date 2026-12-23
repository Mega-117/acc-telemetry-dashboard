// PIP-801 (owner 14/12): push-to-talk in the audio window - record on press, answer on release (Sol 14/12 cases).
import { describe, expect, it, vi } from 'vitest'
import { resetDemo, voiceDemo, demoMoving, demoStationary } from '~/services/spotter/voiceDemo'
import { useVoiceQuestions } from '~/composables/useVoiceQuestions'

const pcm = (seconds: number) => new Int16Array(Math.round(16000 * seconds))

function setup(result: unknown, opts: { seconds?: number, fast?: unknown } = {}) {
  const spoken: string[] = []
  const currents: Array<() => boolean> = []
  const stops: number[] = []
  let session = 'A'
  const api = {
    voiceQuestionTranscribe: vi.fn(async () => result),
    kokoroStart: vi.fn(async () => ({})),
  }
  const vq = useVoiceQuestions({ api: () => api, lang: () => 'it', speak: (t, current) => { spoken.push(t); currents.push(current) }, session: () => session,
    fast: () => opts.fast ?? {},
    startRecording: async () => ({ stop: async () => { stops.push(1); return pcm(opts.seconds ?? 1) } }) })
  return { vq, api, spoken, stops, currents, setSession: (s: string) => { session = s } }
}

describe('useVoiceQuestions', () => {
  it('does not assume stopped on missing or stale telemetry', () => {
    expect(demoStationary({ cockpit: 'paused', isFresh: true, speedKmh: null })).toBe(false)
    expect(demoStationary({ isFresh: false, speedKmh: 0 })).toBe(false)
    expect(demoStationary({ cockpit: 'paused', isFresh: true, speedKmh: 80 })).toBe(false)
  })
  it('only a car that goes stops the rehearsal: menus, pause, replay, no game, pits and grid do not (PIP-817 R3)', () => {
    expect(demoMoving({ isFresh: true, speedKmh: 80, cockpit: 'cockpit' })).toBe(true)
    expect(demoMoving({ isFresh: true, speedKmh: -3, cockpit: 'cockpit' })).toBe(true)
    expect(demoMoving({ isFresh: true, speedKmh: 80 })).toBe(false)
    for (const cockpit of ['paused', 'menu', 'setup-menu', 'replay', 'not-live']) expect(demoMoving({ isFresh: true, speedKmh: 80, cockpit }), cockpit).toBe(false)
    expect(demoMoving({ isFresh: true, speedKmh: 0, cockpit: 'cockpit' })).toBe(false)
    expect(demoMoving({ isFresh: true, speedKmh: null })).toBe(false)
    expect(demoMoving({ isFresh: false, speedKmh: 80, cockpit: 'cockpit' })).toBe(false)
    expect(demoMoving({})).toBe(false)
  })
  it('rehearses with the game closed, and the game that starts meanwhile does not take the answer away (R3)', async () => {
    const { vq, spoken, api, setSession } = setup({ ok: true, intent: 'box_litres', litres: 10 })
    try {
      resetDemo(true)
      await vq.onPhase({ phase: 'start' })
      setSession('B')
      await vq.onPhase({ phase: 'stop' })
      expect(api.voiceQuestionTranscribe).toHaveBeenLastCalledWith(expect.objectContaining({ demo: true }))
      expect(spoken).toEqual(['Dieci litri messi.'])
      // the session that changes while the sentence is being understood
      api.voiceQuestionTranscribe.mockImplementationOnce(async () => { setSession('C'); return { ok: true, intent: 'box_litres', litres: 10 } })
      await vq.onPhase({ phase: 'start' }); await vq.onPhase({ phase: 'stop' })
      expect(spoken).toHaveLength(2)
    } finally { resetDemo() }
  })
  it('«Il Pit Wall» with no verb turns in the rehearsal, and leaving forgets it (rule O8, 23/12)', async () => {
    const bare = { ok: true, intent: 'ck_pitwall_open', bare: true }
    const { vq, api, spoken } = setup(bare)
    const ask = async (result?: unknown) => {
      if (result) api.voiceQuestionTranscribe.mockResolvedValueOnce(result)
      await vq.onPhase({ phase: 'start' }); await vq.onPhase({ phase: 'stop' })
    }
    try {
      resetDemo(true)
      await ask(); await ask(); await ask()
      await ask({ ok: true, intent: 'ck_pitwall_open' })
      await ask()
      const [open, closed] = spoken
      expect(open).not.toBe(closed)
      expect(spoken).toEqual([open, closed, open, open, closed])
      resetDemo(true)
      await ask()
      expect(spoken.at(-1)).toBe(open)
      // left while the sentence was being understood: never said, never remembered
      api.voiceQuestionTranscribe.mockImplementationOnce(async () => { resetDemo(true); return bare })
      await ask()
      expect(voiceDemo.pitwallOpen).toBeNull()
    } finally { resetDemo() }
  })
  it('the stationary demo writes nothing, answers every sentence of the lists as done and dies with it (PIP-817 N5)', async () => {
    const fast = { isFresh: true, speedKmh: 0, cockpit: 'cockpit' }
    const result: Record<string, unknown> = { ok: true, intent: 'box_litres', litres: 10, box: { outcome: 'demo' } }
    const { vq, spoken, currents, api } = setup(result, { fast })
    const ask = async () => { await vq.onPhase({ phase: 'start' }); await vq.onPhase({ phase: 'stop' }) }
    try {
      resetDemo(true)
      await ask()
      expect(api.voiceQuestionTranscribe).toHaveBeenLastCalledWith(expect.objectContaining({ demo: true }))
      expect(spoken).toEqual(['Dieci litri messi.'])
      expect(currents[0]!()).toBe(true)
      fast.speedKmh = 15
      expect(currents[0]!()).toBe(false)
      await ask()
      expect(api.voiceQuestionTranscribe).toHaveBeenCalledTimes(1)
      fast.speedKmh = 0
      result.litres = 0
      await ask()
      expect(voiceDemo).toMatchObject({ said: 'Benzina tolta.', heard: { intent: 'box_litres', value: 0 } })
      delete result.litres
      result.intent = 'ck_fuel_full'
      await ask()
      expect(spoken).toEqual(['Dieci litri messi.', 'Benzina tolta.', 'Pieno impostato.'])
      for (const [answer, status] of [[{ ok: true, intent: 'box_yes' }, 'demo_retry'], [{ ok: true, intent: 'box_litres', litres: 300 }, 'demo_retry'],
        [{ ok: true, intent: null, reason: 'silence' }, 'demo_silent'], [{ ok: false, error: 'loading' }, 'loading']] as const) {
        api.voiceQuestionTranscribe.mockResolvedValueOnce(answer)
        await ask()
        expect(voiceDemo).toMatchObject({ status, said: '', heard: null })
      }
      resetDemo()
      expect(currents[0]!()).toBe(false)
      expect(spoken).toHaveLength(3)
    } finally { resetDemo() }
  })
  it('a rehearsal interrupted lets go of the button, a real question does not (PIP-817)', async () => {
    const fast = { isFresh: true, speedKmh: 0, cockpit: 'cockpit' }
    const { vq, api } = setup({ ok: true }, { fast })
    const cancel = (api as Record<string, unknown>).voiceQuestionCancel = vi.fn(async () => true)
    try {
      await vq.onPhase({ phase: 'start', id: 'question-1' }); vq.cancelDemo()
      expect(cancel).not.toHaveBeenCalled()
      await vq.onPhase({ phase: 'cancel', id: 'question-1' })
      resetDemo(true)
      await vq.onPhase({ phase: 'start', id: 'question-2' }); vq.cancelDemo()
      expect(cancel).toHaveBeenCalledWith('question-2')
      fast.speedKmh = 15
      await vq.onPhase({ phase: 'start', id: 'question-3' })
      expect(cancel).toHaveBeenLastCalledWith('question-3')
    } finally { resetDemo() }
  })
  describe('PIP-816: the order acknowledged while it is being done', () => {
    function order() {
      const spoken: Array<{ text: string, current: () => boolean, played?: (said: string, fallback: boolean) => void }> = []
      const answers: Array<(value: unknown) => void> = []
      let session = 'A'
      const vq = useVoiceQuestions({ api: () => ({ voiceQuestionTranscribe: () => new Promise(resolve => { answers.push(resolve as never) }) }) as never,
        lang: () => 'it', session: () => session, fast: () => ({}),
        speak: (text, current, _trace, played) => { spoken.push({ text, current, played }) },
        startRecording: async () => ({ stop: async () => pcm(1) }) })
      const press = async (id: string) => {
        await vq.onPhase({ phase: 'start', id })
        const ended = vq.onPhase({ phase: 'stop', id })
        await vi.waitFor(() => expect(answers.length).toBeGreaterThan(0))
        return { ended, answer: answers.pop()! }
      }
      return { vq, spoken, press, setSession: (s: string) => { session = s } }
    }
    const ACK = 'Ricevuto, applico.'

    it('at once, then the outcome; not heard yet when the outcome is there: dropped', async () => {
      const s = order()
      const a = await s.press('q1')
      await s.vq.onPhase({ phase: 'accepted', id: 'q1' })
      expect(s.spoken.map(x => x.text)).toEqual([ACK])
      expect(s.spoken[0]!.current()).toBe(true)
      a.answer({ ok: true, intent: 'box_litres', box: { outcome: 'done', litres: 20 } })
      await a.ended
      expect(s.spoken.map(x => x.text)).toEqual([ACK, 'Venti litri messi.'])
      expect(s.spoken[0]!.current()).toBe(false)
      expect(s.spoken[1]!.current()).toBe(true)
    })
    it('never for a press not in progress, nor after the session changed', async () => {
      const s = order()
      await s.vq.onPhase({ phase: 'accepted', id: 'ghost' })
      expect(s.spoken).toEqual([])
      await s.press('q1')
      await s.vq.onPhase({ phase: 'accepted', id: 'q1' })
      s.setSession('B')
      expect(s.spoken[0]!.current()).toBe(false)
    })
    it('the same order again: silent when the first "ricevuto" was heard, said when it was not', async () => {
      for (const heard of [true, false]) {
        const s = order()
        await s.press('q1')
        await s.vq.onPhase({ phase: 'accepted', id: 'q1' })
        if (heard) s.spoken[0]!.played?.(ACK, false)
        const b = await s.press('q2')
        b.answer({ ok: true, intent: 'box_repair', box: { outcome: 'repeated', of: 'q1' } })
        await b.ended
        expect(s.spoken.map(x => x.text)).toEqual(heard ? [ACK] : [ACK, ACK])
        if (heard) continue
        s.spoken[0]!.played?.(ACK, false)                // both were waiting: one is enough (Fable 22/12)
        expect(s.spoken[1]!.current()).toBe(false)
      }
    })
  })
  it('shows a pending mic and a disconnected wheel without contaminating a retry', async () => {
    const stop = vi.fn(async () => pcm(1))
    let open!: () => void
    const vq = useVoiceQuestions({ api: () => ({}), lang: () => 'it', speak: vi.fn(), session: () => 1,
      fast: () => ({ isFresh: true, speedKmh: 0 }), startRecording: () => new Promise(resolve => { open = () => resolve({ stop }) }) })
    try {
      resetDemo(true)
      await vq.onPhase({ phase: 'start', id: 'a' })
      await vq.onPhase({ phase: 'stop', id: 'a' })
      expect(voiceDemo.status).toBe('mic_open_pending')
      resetDemo(true)
      open()
      await Promise.resolve()
      await vq.onPhase({ phase: 'start', id: 'b' })
      voiceDemo.level = 0.6
      await vq.onPhase({ phase: 'cancel', id: 'b' })
      expect(voiceDemo.status).toBe('demo_retry')
      expect(voiceDemo.level).toBe(0)
      open()
      await Promise.resolve()
      await Promise.resolve()
      expect(stop).toHaveBeenCalledTimes(2)
    } finally { resetDemo() }
  })

  it('closes the actual micCapture stream when getUserMedia resolves after release', async () => {
    let grant!: (value: unknown) => void
    const stop = vi.fn()
    const close = vi.fn(async () => {})
    const voiceQuestionTranscribe = vi.fn()
    const getUserMedia = vi.fn(() => new Promise(resolve => { grant = resolve }))
    vi.stubGlobal('navigator', { mediaDevices: { getUserMedia } })
    vi.stubGlobal('AudioContext', class {
      sampleRate = 48000
      close = close
      createMediaStreamSource() { return { connect: vi.fn(), disconnect: vi.fn() } }
      createScriptProcessor() { return { connect: vi.fn(), disconnect: vi.fn() } }
    })
    try {
      const vq = useVoiceQuestions({ api: () => ({ voiceQuestionTranscribe }), lang: () => 'en', session: () => 'race',
        fast: () => ({}), speak: vi.fn() })
      await vq.onPhase({ id: 'late', phase: 'start' })
      await vq.onPhase({ id: 'late', phase: 'stop' })
      grant({ getTracks: () => [{ stop }] })
      await vi.waitFor(() => expect(close).toHaveBeenCalledOnce())
      expect(stop).toHaveBeenCalledOnce()
      expect(voiceQuestionTranscribe).not.toHaveBeenCalled()
    } finally { vi.unstubAllGlobals() }
  })

  it('release while opening permits another press and closes the late stream without transcribing it', async () => {
    let open!: (mic: { stop: () => Promise<Int16Array> }) => void
    const late = vi.fn(async () => pcm(1))
    const fresh = vi.fn(async () => pcm(1))
    const startRecording = vi.fn().mockImplementationOnce(() => new Promise(resolve => { open = resolve }))
      .mockResolvedValueOnce({ stop: fresh })
    const voiceQuestionTranscribe = vi.fn(async () => ({ ok: true, intent: 'box_repair', box: { outcome: 'done' } }))
    const record = vi.fn()
    const vq = useVoiceQuestions({ api: () => ({ voiceQuestionTranscribe }), lang: () => 'en', session: () => 'race',
      fast: () => ({}), speak: vi.fn(), startRecording, record })
    await vq.onPhase({ id: 'old', phase: 'start' })
    const released = vq.onPhase({ id: 'old', phase: 'stop' })
    await vq.onPhase({ id: 'new', phase: 'start' })
    open({ stop: late })
    await released
    await vq.onPhase({ id: 'new', phase: 'stop' })
    expect(startRecording).toHaveBeenCalledTimes(2)
    expect(late).toHaveBeenCalledOnce()
    expect(fresh).toHaveBeenCalledOnce()
    expect(voiceQuestionTranscribe).toHaveBeenCalledOnce()
    expect(record).toHaveBeenCalledWith(expect.objectContaining({ correlationId: 'old', outcome: 'mic_open_pending' }))
  })
  it('does not answer or report a later rejection from a released microphone', async () => {
    let reject!: () => void
    const speak = vi.fn()
    const record = vi.fn()
    const vq = useVoiceQuestions({ api: () => ({}), lang: () => 'en', session: () => 'race',
      fast: () => ({}), speak, record, startRecording: () => new Promise((_, fail) => { reject = () => fail(new Error('late')) }) })
    await vq.onPhase({ id: 'old', phase: 'start' })
    await vq.onPhase({ id: 'old', phase: 'stop' })
    reject()
    await Promise.resolve()
    expect(speak).not.toHaveBeenCalled()
    expect(record.mock.calls.map(([r]) => r.outcome)).toEqual(['start', 'stop', 'mic_open_pending'])
  })

  it('press records, release runs the order in the app and says its outcome once', async () => {
    const { vq, api, spoken } = setup({ ok: true, intent: 'box_litres', box: { outcome: 'done', litres: 10 } })
    const ask = async (result?: unknown) => {
      if (result) api.voiceQuestionTranscribe.mockResolvedValueOnce(result)
      await vq.onPhase({ phase: 'start' }); await vq.onPhase({ phase: 'stop' })
    }
    await ask()
    expect(api.voiceQuestionTranscribe).toHaveBeenCalledWith(expect.objectContaining({ lang: 'it', demo: false }))
    await ask({ ok: true, intent: 'ck_fuel_minutes', ctrlk: { outcome: 'done', minutes: 20 } })
    await ask({ ok: true, intent: 'box_no_tyres', box: { outcome: 'refused', code: 'mandatory-tyres' } })
    await ask({ ok: true, intent: 'ck_fuel_full', ctrlk: { outcome: 'refused', code: 'no-press' } })     // not his press: silent
    await ask({ ok: true, intent: null })
    await ask({ ok: false, error: 'loading' })
    expect(spoken).toEqual(['Dieci litri messi.', 'Benzina per venti minuti impostata.', 'Non posso toglierle, il cambio gomme è obbligatorio.',
      'Non ho capito, ripeti.', "Un attimo, sto preparando l'ascolto."])
  })

  it('a second order said while the first is being written is recorded, sent and answered in turn (Astra + Fable 21/12)', async () => {
    const { vq, api, spoken } = setup({ ok: true, intent: 'box_litres', box: { outcome: 'done', litres: 10 } })
    let first!: (v: unknown) => void
    api.voiceQuestionTranscribe.mockImplementationOnce(() => new Promise(r => { first = r }))
    await vq.onPhase({ id: 'question-1', phase: 'start' })
    const writing = vq.onPhase({ id: 'question-1', phase: 'stop' })
    await new Promise(r => setTimeout(r, 0))
    await vq.onPhase({ id: 'question-2', phase: 'start' })
    first({ ok: true, intent: 'box_no_tyres', box: { outcome: 'done' } }); await writing       // answered while the key is held again
    await vq.onPhase({ id: 'question-2', phase: 'stop' })
    expect(api.voiceQuestionTranscribe.mock.calls.map((c: any[]) => c[0].id)).toEqual(['question-1', 'question-2'])
    expect(spoken).toEqual(['Gomme tolte.', 'Dieci litri messi.'])
  })

  it('a session change drops the answer of an order still being written', async () => {
    const { vq, api, spoken, setSession } = setup({ ok: true, intent: 'box_repair', box: { outcome: 'done' } })
    let release!: (v: unknown) => void
    api.voiceQuestionTranscribe.mockImplementationOnce(() => new Promise(r => { release = r }))
    await vq.onPhase({ phase: 'start' })
    const first = vq.onPhase({ phase: 'stop' })
    await new Promise(r => setTimeout(r, 0))
    setSession('B')
    release({ ok: true, intent: 'box_repair', box: { outcome: 'done' } }); await first
    expect(spoken).toEqual([])
    expect(api.voiceQuestionTranscribe).toHaveBeenCalledOnce()
  })

  it('a press too short is ignored; closing the page closes the microphone', async () => {
    const { vq, api, spoken, stops } = setup({ ok: true, intent: 'stops_left' }, { seconds: 0.1 })
    await vq.onPhase({ phase: 'start' }); await vq.onPhase({ phase: 'stop' })
    expect(api.voiceQuestionTranscribe).not.toHaveBeenCalled()
    expect(spoken).toEqual([])
    const off = vq.attach()
    await vq.onPhase({ phase: 'start' })
    off()
    await new Promise(r => setTimeout(r, 0))
    expect(stops).toHaveLength(2)
  })

  it('a session change while the sentence waits drops it (Astra 14/12)', async () => {
    const { vq, currents, setSession } = setup({ ok: true, intent: 'ck_fuel_full', ctrlk: { outcome: 'done' } })
    await vq.onPhase({ phase: 'start' }); await vq.onPhase({ phase: 'stop' })
    expect(currents[0]!()).toBe(true)
    setSession('B')
    expect(currents[0]!()).toBe(false)
  })

  it('a cancelled question closes the microphone and is never sent (Sol 14/12)', async () => {
    const { vq, api, spoken, stops } = setup({ ok: true, intent: 'box_repair', box: { outcome: 'done' } })
    await vq.onPhase({ phase: 'start' }); await vq.onPhase({ phase: 'cancel' })
    await new Promise(r => setTimeout(r, 0))
    await vq.onPhase({ phase: 'stop' })
    expect(stops).toHaveLength(1)
    expect(api.voiceQuestionTranscribe).not.toHaveBeenCalled()
    expect(spoken).toEqual([])
  })

  it('pressed in one session and released in the next: not answered (Sol 14/12)', async () => {
    const { vq, api, spoken, setSession } = setup({ ok: true, intent: 'box_repair', box: { outcome: 'done' } })
    await vq.onPhase({ phase: 'start' })
    setSession('B')
    await vq.onPhase({ phase: 'stop' })
    expect(api.voiceQuestionTranscribe).not.toHaveBeenCalled()
    expect(spoken).toEqual([])
  })

})

it('delivers only the audio region press/release through the shared surface and closes the mic', async () => {
  const { createSurfaceRegionBridge } = await import('~/services/overlay/surfaceRegionBridge')
  let emit!: (e: unknown) => void
  const off = vi.fn()
  const bridge = createSurfaceRegionBridge({
    onOverlaySurfaceEvent: (f: typeof emit) => { emit = f; return off },
    voiceQuestionTranscribe: async () => ({ ok: true, intent: 'box_repair', box: { outcome: 'done' } }),
  }, 'audio')
  const speak = vi.fn(), stop = vi.fn(async () => pcm(1)), record = vi.fn()
  const startRecording = vi.fn(async () => ({ stop }))
  const detach = useVoiceQuestions({ api: () => bridge, lang: () => 'en', session: () => 'race',
    fast: () => ({}), speak, startRecording, record }).attach()
  const send = (phase: string, id = 'audio') => emit({ id, channel: 'voice-question:phase', payload: { phase, at: 123 } })
  send('start', 'other')
  expect(startRecording).not.toHaveBeenCalled()
  send('start')
  send('stop')
  await vi.waitFor(() => expect(speak).toHaveBeenCalledOnce())
  expect(stop).toHaveBeenCalledOnce()
  expect(speak.mock.calls[0]![0]).toBe('Repairs on.')
  expect(record.mock.calls.map(([r]) => r.outcome)).toEqual(expect.arrayContaining(['start', 'stop', 'captured', 'recognized']))
  detach()
  expect(off).toHaveBeenCalledOnce()
})

it('recovers a lost release, ignores late stop and answers in English', async () => {
  const stop = vi.fn(async () => pcm(1))
  const speak = vi.fn()
  const voiceQuestionTranscribe = vi.fn().mockResolvedValueOnce({ ok: true, intent: 'box_no_tyres', box: { outcome: 'done' } })
    .mockResolvedValueOnce({ ok: true, intent: null })
  const vq = useVoiceQuestions({ api: () => ({ voiceQuestionTranscribe }), lang: () => 'en',
    session: () => 'race', fast: () => ({}), speak, startRecording: async () => ({ stop }) })
  await vq.onPhase({ id: 'one', phase: 'start' })
  await vq.onPhase({ id: 'two', phase: 'start' })
  await vq.onPhase({ id: 'one', phase: 'stop' })
  expect(voiceQuestionTranscribe).not.toHaveBeenCalled()
  await vq.onPhase({ id: 'two', phase: 'stop' })
  await vq.onPhase({ id: 'three', phase: 'start' })
  await vq.onPhase({ id: 'three', phase: 'stop' })
  expect(stop).toHaveBeenCalledTimes(3)
  expect(speak.mock.calls.map(args => args[0])).toEqual(['Tyres off.', "Didn't catch that, say again."])
})

// PIP-807 (owner 16/12): a radio squelch when the microphone is really open, another when the question is closed.
describe('radio squelch on the talk button (PIP-807)', () => {
  const make = (opening: () => Promise<{ stop: () => Promise<Int16Array> }>) => {
    const cues: string[] = []
    const diary: string[] = []
    const vq = useVoiceQuestions({ api: () => ({ voiceQuestionTranscribe: vi.fn(async () => ({ ok: true, intent: null })) }), lang: () => 'it',
      speak: () => {}, session: () => 'A', fast: () => ({}), startRecording: opening, radioCue: kind => cues.push(kind),
      record: (e: { outcome?: string }) => { if (e.outcome?.startsWith('squelch')) diary.push(e.outcome) } })
    return { vq, cues, diary }
  }
  it('opens only when the microphone is open, and closes on release', async () => {
    let open!: (mic: { stop: () => Promise<Int16Array> }) => void
    const { vq, cues, diary } = make(() => new Promise(resolve => { open = resolve }))
    await vq.onPhase({ phase: 'start', id: 'question-1' })
    expect(cues).toEqual([])                          // pressed, microphone not open yet: no "speak now"
    open({ stop: async () => pcm(1) })
    await Promise.resolve(); await Promise.resolve()
    expect(cues).toEqual(['open'])
    await vq.onPhase({ phase: 'stop', id: 'question-1' })
    expect(cues).toEqual(['open', 'close'])
    expect(diary).toEqual(['squelch_open', 'squelch_close'])          // counted in the diary
  })
  it('no squelch when the microphone never opened', async () => {
    const { vq, cues } = make(() => Promise.reject(new Error('denied')))
    await vq.onPhase({ phase: 'start', id: 'question-2' })
    await Promise.resolve(); await Promise.resolve()
    await vq.onPhase({ phase: 'stop', id: 'question-2' })
    expect(cues).toEqual([])
  })
})

it('the diary keeps the sentence that PLAYED and the outcome behind it', async () => {
  const record = vi.fn()
  let result: unknown = { ok: true, intent: 'box_repair', box: { outcome: 'done' } }
  let fallback = false
  const vq = useVoiceQuestions({ api: () => ({ voiceQuestionTranscribe: async () => result as never }), lang: () => 'it', session: () => 'A', fast: () => ({}), record,
    speak: (t, _current, _trace, played) => { played?.(t, fallback) }, startRecording: async () => ({ stop: async () => pcm(1) }) })
  const ask = async () => {
    await vq.onPhase({ phase: 'start' }); await vq.onPhase({ phase: 'stop' })
    return record.mock.calls.map(([r]) => r).filter(r => ['answered', 'silent'].includes(r.outcome)).at(-1)
  }
  expect(await ask()).toMatchObject({ scenarioId: 'box_repair', reason: 'box:done', answer: 'Riparazioni messe.' })
  result = { ok: true, intent: 'ck_fuel_full', ctrlk: { outcome: 'refused', code: 'on-track' } }
  expect(await ask()).toMatchObject({ reason: 'ctrlk:refused:on-track', answer: 'Non sono riuscita ad applicarla, riprova.' })
  result = { ok: true, intent: null }
  expect(await ask()).toMatchObject({ reason: 'not_understood', answer: 'Non ho capito, ripeti.' })
  result = { ok: true, intent: null, reason: 'silence' }          // owner 22/12: nothing said, nothing answered
  expect(await ask()).toMatchObject({ outcome: 'silent', reason: 'nothing_said' })
  result = { ok: true, intent: null, reason: 'empty' }
  fallback = true
  expect(await ask()).toMatchObject({ reason: 'clip_error' })
  result = { ok: true, intent: 'ck_fuel_full', ctrlk: { outcome: 'refused', code: 'no-press' } }
  expect(await ask()).toMatchObject({ outcome: 'silent', reason: 'ctrlk:refused:no-press' })
})
