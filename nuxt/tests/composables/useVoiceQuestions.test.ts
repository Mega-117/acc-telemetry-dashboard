// PIP-801 (owner 14/12): push-to-talk in the audio window - record on press, answer on release (Sol 14/12 cases).
import { describe, expect, it, vi } from 'vitest'
import { resetDemo, voiceDemo, demoStationary } from '~/services/spotter/voiceDemo'
import { answerDataFrom, useVoiceQuestions } from '~/composables/useVoiceQuestions'

const pcm = (seconds: number) => new Int16Array(Math.round(16000 * seconds))

function setup(result: unknown, opts: { seconds?: number, fast?: unknown, standings?: unknown } = {}) {
  const spoken: string[] = []
  const currents: Array<() => boolean> = []
  const stops: number[] = []
  let session = 'A'
  const api = {
    voiceQuestionTranscribe: vi.fn(async () => result),
    kokoroStart: vi.fn(async () => ({})),
    getStandingsState: vi.fn(async () => ({ status: 'available', snapshot: opts.standings ?? null })),
  }
  const vq = useVoiceQuestions({ api: () => api, lang: () => 'it', speak: (t, current) => { spoken.push(t); currents.push(current) }, session: () => session,
    fast: () => opts.fast ?? { penalty: 7, missingMandatoryPits: 1 },
    startRecording: async () => ({ stop: async () => { stops.push(1); return pcm(opts.seconds ?? 1) } }) })
  return { vq, api, spoken, stops, currents, setSession: (s: string) => { session = s } }
}

describe('useVoiceQuestions', () => {
  it('does not assume stopped on missing or stale telemetry', () => {
    expect(demoStationary({ cockpit: 'paused', isFresh: true, speedKmh: null })).toBe(false)
    expect(demoStationary({ isFresh: false, speedKmh: 0 })).toBe(false)
    expect(demoStationary({ cockpit: 'paused', isFresh: true, speedKmh: 80 })).toBe(false)
  })
  it('stationary demo ignores race data, does not replace Repeat and invalidates queued answers', async () => {
    const fast = { isFresh: true, speedKmh: 0, missingMandatoryPits: 1 }
    const result = { ok: true, intent: 'stops_left' }
    const { vq, spoken, currents, api } = setup(result, { fast })
    const ask = async () => {
      await vq.onPhase({ phase: 'start' })
      await vq.onPhase({ phase: 'stop' })
    }
    try {
      await ask()
      resetDemo(true)
      await ask()
      expect(spoken).toEqual(['Ti manca una sosta obbligatoria.', 'Ti mancano due soste obbligatorie.'])
      expect(currents[1]!()).toBe(true)
      fast.speedKmh = 15
      expect(currents[1]!()).toBe(false)
      await ask()
      expect(api.voiceQuestionTranscribe).toHaveBeenCalledTimes(2)
      fast.speedKmh = 0
      result.intent = 'repeat'
      await ask()
      expect(voiceDemo.status).toBe('demo_retry')
      resetDemo()
      expect(currents[1]!()).toBe(false)
      await ask()
      expect(spoken).toEqual(['Ti manca una sosta obbligatoria.', 'Ti mancano due soste obbligatorie.', 'Ti manca una sosta obbligatoria.'])
    } finally { resetDemo() }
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
    const voiceQuestionTranscribe = vi.fn(async () => ({ ok: true, intent: 'stops_left' }))
    const record = vi.fn()
    const vq = useVoiceQuestions({ api: () => ({ voiceQuestionTranscribe }), lang: () => 'en', session: () => 'race',
      fast: () => ({ missingMandatoryPits: 1 }), speak: vi.fn(), startRecording, record })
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

  it('press records, release answers the question with the race data', async () => {
    const { vq, api, spoken } = setup({ ok: true, intent: 'penalty_status' })
    await vq.onPhase({ phase: 'start' }); await vq.onPhase({ phase: 'stop' })
    expect(api.voiceQuestionTranscribe).toHaveBeenCalledWith(expect.objectContaining({ lang: 'it' }))
    expect(api.kokoroStart).not.toHaveBeenCalled()
    expect(spoken).toEqual(['Sì, hai un drive-through.'])
  })

  it('"ripeti" says the last answer; a failure says why', async () => {
    const { vq, api, spoken } = setup({ ok: true, intent: 'stops_left' })
    await vq.onPhase({ phase: 'start' }); await vq.onPhase({ phase: 'stop' })
    api.voiceQuestionTranscribe.mockResolvedValueOnce({ ok: true, intent: 'repeat' })
    await vq.onPhase({ phase: 'start' }); await vq.onPhase({ phase: 'stop' })
    api.voiceQuestionTranscribe.mockResolvedValueOnce({ ok: false, error: 'loading' })
    await vq.onPhase({ phase: 'start' }); await vq.onPhase({ phase: 'stop' })
    expect(spoken).toEqual(['Ti manca una sosta obbligatoria.', 'Ti manca una sosta obbligatoria.', "Un attimo, sto preparando l'ascolto."])
  })

  // PIP-807 (owner 16/12): Box by voice - main runs the command, the page says its outcome once
  it('a Box command says its outcome, nothing while Sara sets the stop, and "ripeti" never runs it again', async () => {
    const { vq, api, spoken } = setup({ ok: true, intent: 'box_decline', box: { outcome: 'declined' } })
    await vq.onPhase({ phase: 'start' }); await vq.onPhase({ phase: 'stop' })
    expect(api.voiceQuestionTranscribe).toHaveBeenCalledWith(expect.objectContaining({ demo: false }))
    api.voiceQuestionTranscribe.mockResolvedValueOnce({ ok: true, intent: 'box_set', box: { outcome: 'applying' } })
    await vq.onPhase({ phase: 'start' }); await vq.onPhase({ phase: 'stop' })
    api.voiceQuestionTranscribe.mockResolvedValueOnce({ ok: true, intent: 'box_no_tyres', box: { outcome: 'refused', code: 'mandatory-tyres' } })
    await vq.onPhase({ phase: 'start' }); await vq.onPhase({ phase: 'stop' })
    api.voiceQuestionTranscribe.mockResolvedValueOnce({ ok: true, intent: 'repeat' })
    await vq.onPhase({ phase: 'start' }); await vq.onPhase({ phase: 'stop' })
    expect(spoken).toEqual(['Va bene, niente sosta.', 'Le gomme sono obbligatorie, restano.', 'Non ho capito, ripeti.'])
  })

  // PIP-801 (owner 20/12): a Ctrl+K order runs in main as its button; Sara adds nothing and "ripeti" never repeats it
  it('a Ctrl+K order says its outcome once (owner 21/12), is never answered as a question or repeated', async () => {
    const { vq, api, spoken } = setup({ ok: true, intent: 'ck_fuel_minutes', minutes: 20, ctrlk: { outcome: 'done', fuel: 'minutes', minutes: 20 } })
    await vq.onPhase({ phase: 'start' }); await vq.onPhase({ phase: 'stop' })
    api.voiceQuestionTranscribe.mockResolvedValueOnce({ ok: true, intent: 'ck_pitwall_open', ctrlk: { outcome: 'refused', code: 'pitwall-unavailable' } })
    await vq.onPhase({ phase: 'start' }); await vq.onPhase({ phase: 'stop' })
    api.voiceQuestionTranscribe.mockResolvedValueOnce({ ok: true, intent: 'ck_fuel_full', ctrlk: { outcome: 'refused', code: 'no-press' } })
    await vq.onPhase({ phase: 'start' }); await vq.onPhase({ phase: 'stop' })
    api.voiceQuestionTranscribe.mockResolvedValueOnce({ ok: true, intent: 'repeat' })
    await vq.onPhase({ phase: 'start' }); await vq.onPhase({ phase: 'stop' })
    expect(spoken).toEqual(['Benzina per venti minuti impostata.', 'Il Pit Wall non è disponibile adesso.', 'Non ho capito, ripeti.'])
  })

  it('Box questions read the stop from the fast state', async () => {
    const fast = { tyreEngineer: { stop: { fuelAddL: 26.4, tyres: true, repair: false }, stopSet: false, applied: null,
      activePlan: { stops: [40], nextIndex: 0, elapsed: 28 * 60 + 10, left: null, window: null, scheduledOnly: false } } }
    const { vq, api, spoken } = setup({ ok: true, intent: 'box_plan' }, { fast })
    await vq.onPhase({ phase: 'start' }); await vq.onPhase({ phase: 'stop' })
    api.voiceQuestionTranscribe.mockResolvedValueOnce({ ok: true, intent: 'box_when' })
    await vq.onPhase({ phase: 'start' }); await vq.onPhase({ phase: 'stop' })
    expect(spoken).toEqual(['Alla prossima sosta: ventisei litri di benzina, e le gomme nuove.', 'La sosta è già pronta.'])
    expect(answerDataFrom({ tyreEngineer: { ...fast.tyreEngineer, stop: null } }, null).box?.nextStopInMin).toBe(12)
  })

  it('a second question while one is being answered is ignored; a session change drops the answer', async () => {
    const { vq, api, spoken, setSession } = setup({ ok: true, intent: 'stops_left' })
    let release!: (v: unknown) => void
    api.voiceQuestionTranscribe.mockImplementationOnce(() => new Promise(r => { release = r }))
    await vq.onPhase({ phase: 'start' })
    const first = vq.onPhase({ phase: 'stop' })
    await new Promise(r => setTimeout(r, 0))
    await vq.onPhase({ phase: 'start' }); await vq.onPhase({ phase: 'stop' })   // ignored: one at a time
    setSession('B')
    release({ ok: true, intent: 'stops_left' }); await first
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

  it('the local car is me, never the car on camera; gaps as published', () => {
    const d = answerDataFrom({ bestLapTimeMs: 101000, sessionLapsRemaining: 5 }, {
      session: { focused_car_index: 9, local_car_index: 7 },
      cars: [{ car_index: 7, position: 3, laps: 4, spline_position: 0.2, last_lap: { time_ms: 100500 }, car_location: 1, realtime_updated_at_ms: 1000 },
        { car_index: 9, position: 2, laps: 4, spline_position: 0.25, last_lap: { time_ms: 100000, is_invalid: true }, car_location: 1,
          relative_gap_kind: 'time', relative_gap_ms: 2100, relative_gap_reason: 'available', realtime_updated_at_ms: 1000 },
        { car_index: 11, position: 4, laps: 3, spline_position: 0.1, car_location: 2, relative_gap_kind: 'laps', relative_gap_laps: -1, realtime_updated_at_ms: 1000 }],
    }, 1500)
    expect(d.me).toMatchObject({ position: 3, lastLapMs: 100500 })
    expect(d.carCount).toBe(3)
    expect(d.isRace).toBeNull()
    expect(answerDataFrom({}, { session: { session_type: 10 }, cars: [] }).isRace).toBe(true)
    expect(answerDataFrom({}, { session: { leader_finished: true }, cars: [] }).leaderFinished).toBe(true)
    expect(answerDataFrom({}, { session: {}, cars: [] }).leaderFinished).toBeNull()
    expect(answerDataFrom({}, { session: { session_type: 4 }, cars: [] }).isRace).toBe(false)
    expect(d.cars.map(c => [c.position, c.lastLapMs, c.gapMs, c.gapLaps, c.inPit])).toEqual([[2, null, 2100, null, false], [4, null, null, -1, true]])
    expect(answerDataFrom({}, { session: { focused_car_index: 7 }, cars: [] }).me).toBeNull()
    expect(answerDataFrom({}, null).penalty).toBeNull()
  })

  it('a session change while the sentence is made drops it; "ripeti" never repeats another session (Astra 14/12)', async () => {
    const { vq, api, spoken, currents, setSession } = setup({ ok: true, intent: 'stops_left' })
    await vq.onPhase({ phase: 'start' }); await vq.onPhase({ phase: 'stop' })
    expect(currents[0]!()).toBe(true)
    setSession('B')
    expect(currents[0]!()).toBe(false)                         // the page does not queue it
    api.voiceQuestionTranscribe.mockResolvedValueOnce({ ok: true, intent: 'repeat' })
    await vq.onPhase({ phase: 'start' }); await vq.onPhase({ phase: 'stop' })
    expect(spoken.at(-1)).toBe('Non ho capito, ripeti.')
  })

  it('the next question waits until the answer is queued - answers never swap (Sol 14/12)', async () => {
    const order: string[] = []
    let release!: () => void
    const api = { voiceQuestionTranscribe: vi.fn(async () => ({ ok: true, intent: 'stops_left' })), getStandingsState: vi.fn(async () => null) }
    const vq = useVoiceQuestions({ api: () => api, lang: () => 'it', session: () => 'A', fast: () => ({ missingMandatoryPits: 1 }),
      speak: (t) => new Promise<void>(r => { release = () => { order.push(t); r() } }),
      startRecording: async () => ({ stop: async () => new Int16Array(16000) }) })
    await vq.onPhase({ phase: 'start' })
    const first = vq.onPhase({ phase: 'stop' })
    await new Promise(r => setTimeout(r, 0))
    await vq.onPhase({ phase: 'start' }); await vq.onPhase({ phase: 'stop' })   // refused: the first answer is still being made
    expect(api.voiceQuestionTranscribe).toHaveBeenCalledOnce()
    release(); await first
    expect(order).toEqual(['Ti manca una sosta obbligatoria.'])
  })

  it('a cancelled question closes the microphone and is never sent (Sol 14/12)', async () => {
    const { vq, api, spoken, stops } = setup({ ok: true, intent: 'stops_left' })
    await vq.onPhase({ phase: 'start' }); await vq.onPhase({ phase: 'cancel' })
    await new Promise(r => setTimeout(r, 0))
    await vq.onPhase({ phase: 'stop' })
    expect(stops).toHaveLength(1)
    expect(api.voiceQuestionTranscribe).not.toHaveBeenCalled()
    expect(spoken).toEqual([])
  })

  it('without standings the fast state still answers the fuel in a timed race (Sol 14/12)', () => {
    const d = answerDataFrom({ bestLapTimeMs: 138000, normalizedCarPosition: 0.5, sessionLapsRemaining: 0, sessionTimeLeftMs: 545000, fuelLapsRemaining: 4.2 }, null)
    expect(d.myLapMs).toBe(138000)
    expect(d.lapFraction).toBe(0.5)
  })

  it('pressed in one session and released in the next: not answered (Sol 14/12)', async () => {
    const { vq, api, spoken, setSession } = setup({ ok: true, intent: 'stops_left' })
    await vq.onPhase({ phase: 'start' })
    setSession('B')
    await vq.onPhase({ phase: 'stop' })
    expect(api.voiceQuestionTranscribe).not.toHaveBeenCalled()
    expect(spoken).toEqual([])
  })

  it('a car silent for more than 5 s keeps its place but not its lap or gap (Astra 14/12)', () => {
    const d = answerDataFrom({}, { session: { local_car_index: 7, updated_at_ms: 98000 }, cars: [   // session packet 2 s old (Sol 14/12)
      { car_index: 7, position: 3, laps: 4, spline_position: 0.2, last_lap: { time_ms: 100500 }, car_location: 1, realtime_updated_at_ms: 99900 },
      { car_index: 9, position: 2, laps: 4, spline_position: 0.25, last_lap: { time_ms: 99000 }, car_location: 1, realtime_updated_at_ms: 93900,
        relative_gap_kind: 'time', relative_gap_ms: 2100 }] }, 100000)
    expect(d.me).toMatchObject({ position: 3, lastLapMs: 100500 })
    expect(d.cars[0]).toMatchObject({ position: 2, lastLapMs: null, gapMs: null, stale: true })
    expect(d.carCount).toBe(2)
    // against now, not the freshest car: the leader 5.5 s silent, the last car 1 s ago (Sol 14/12)
    const e = answerDataFrom({}, { session: { local_car_index: 7 }, cars: [
      { car_index: 7, position: 2, laps: 4, spline_position: 0.2, car_location: 1, realtime_updated_at_ms: 99000 },
      { car_index: 1, position: 1, laps: 5, spline_position: 0.9, car_location: 1, realtime_updated_at_ms: 94500 }] }, 100000)
    expect(e.cars[0]).toMatchObject({ position: 1, stale: true })
  })
})

it('delivers only the audio region press/release through the shared surface and closes the mic', async () => {
  const { createSurfaceRegionBridge } = await import('~/services/overlay/surfaceRegionBridge')
  let emit!: (e: unknown) => void
  const off = vi.fn()
  const bridge = createSurfaceRegionBridge({
    onOverlaySurfaceEvent: (f: typeof emit) => { emit = f; return off },
    voiceQuestionTranscribe: async () => ({ ok: true, intent: 'penalty_status' }),
  }, 'audio')
  const speak = vi.fn(), stop = vi.fn(async () => pcm(1)), record = vi.fn()
  const startRecording = vi.fn(async () => ({ stop }))
  const detach = useVoiceQuestions({ api: () => bridge, lang: () => 'en', session: () => 'race',
    fast: () => ({ penalty: 7 }), speak, startRecording, record }).attach()
  const send = (phase: string, id = 'audio') => emit({ id, channel: 'voice-question:phase', payload: { phase, at: 123 } })
  send('start', 'other')
  expect(startRecording).not.toHaveBeenCalled()
  send('start')
  send('stop')
  await vi.waitFor(() => expect(speak).toHaveBeenCalledOnce())
  expect(stop).toHaveBeenCalledOnce()
  expect(speak.mock.calls[0]![0]).toContain('drive-through')
  expect(record.mock.calls.map(([r]) => r.outcome)).toEqual(expect.arrayContaining(['start', 'stop', 'captured', 'recognized']))
  detach()
  expect(off).toHaveBeenCalledOnce()
})

it('discards stale telemetry even when old tyre, fuel and penalty values remain', () => {
  const snapshot = { isFresh: false, penalty: 0, missingMandatoryPits: 0, fuelLapsRemaining: 8, tyres: [{ pressurePsi: 27 }] }
  expect(answerDataFrom(snapshot, null)).toMatchObject({ penalty: null, missingStops: null, fuelLapsLeft: null, tyres: [] })
})

it('rejects a future standings timestamp and never reuses a stale local position', () => {
  const car = { position: 1, laps: 0, spline_position: 0.1, car_index: 42, realtime_updated_at_ms: 99999 }
  expect(answerDataFrom(null, { session: { local_car_index: 42 }, cars: [car] }, 10000).me).toBeNull()
})

it('recovers a lost release, ignores late stop and repeats in English', async () => {
  const stop = vi.fn(async () => pcm(1))
  const speak = vi.fn()
  const voiceQuestionTranscribe = vi.fn().mockResolvedValueOnce({ ok: true, intent: 'stops_left' })
    .mockResolvedValueOnce({ ok: true, intent: 'repeat' })
  const vq = useVoiceQuestions({ api: () => ({ voiceQuestionTranscribe }), lang: () => 'en',
    session: () => 'race', fast: () => ({ missingMandatoryPits: 1 }), speak, startRecording: async () => ({ stop }) })
  await vq.onPhase({ id: 'one', phase: 'start' })
  await vq.onPhase({ id: 'two', phase: 'start' })
  await vq.onPhase({ id: 'one', phase: 'stop' })
  expect(voiceQuestionTranscribe).not.toHaveBeenCalled()
  await vq.onPhase({ id: 'two', phase: 'stop' })
  await vq.onPhase({ id: 'three', phase: 'start' })
  await vq.onPhase({ id: 'three', phase: 'stop' })
  expect(stop).toHaveBeenCalledTimes(3)
  expect(speak.mock.calls.map(args => args[0])).toEqual(['One mandatory stop to go.', 'One mandatory stop to go.'])
})

it('refreshes stops at the head of the queue, rejects a change during decoding', async () => {
  let stops = 1
  let refresh!: () => Promise<string>
  let eligible!: () => boolean
  const vq = useVoiceQuestions({
    api: () => ({ voiceQuestionTranscribe: async () => ({ ok: true, intent: 'stops_left' }) }),
    lang: () => 'it', session: () => 'same', fast: () => ({ missingMandatoryPits: stops }),
    startRecording: async () => ({ stop: async () => pcm(1) }),
    speak: (_, current, _trace, update) => { eligible = current; refresh = update! },
  })
  await vq.onPhase({ phase: 'start' })
  await vq.onPhase({ phase: 'stop' })
  stops = 0
  expect(await refresh()).toBe('Soste obbligatorie fatte.')
  expect(eligible()).toBe(true)
  stops = 1
  expect(eligible()).toBe(false)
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

describe('SARA-RISPOSTA-01 (owner 16/12 night): the diary keeps the answer said and the datum missing', () => {
  it('a known answer is "ok"; "ancora non lo so" names the datum; a question not understood says so', async () => {
    const record = vi.fn()
    let result: unknown = { ok: true, intent: 'stops_left' }
    let fast: unknown = { missingMandatoryPits: 1 }
    const api = { voiceQuestionTranscribe: vi.fn(async () => result), getStandingsState: vi.fn(async () => null) }
    const vq = useVoiceQuestions({ api: () => api, lang: () => 'it', session: () => 'A', fast: () => fast, record,
      speak: async (t, _current, _trace, refresh, played) => { const said = refresh ? await refresh() : t; played?.(said, false) },
      startRecording: async () => ({ stop: async () => pcm(1) }) })
    const answered = () => record.mock.calls.map(([r]) => r).filter(r => r.outcome === 'answered')
    await vq.onPhase({ phase: 'start' }); await vq.onPhase({ phase: 'stop' })
    expect(answered().at(-1)).toEqual(expect.objectContaining({ reason: 'ok', answer: 'Ti manca una sosta obbligatoria.' }))
    fast = { missingMandatoryPits: null }
    await vq.onPhase({ phase: 'start' }); await vq.onPhase({ phase: 'stop' })
    expect(answered().at(-1)).toEqual(expect.objectContaining({ reason: 'unknown:mandatory_stops', answer: 'Ancora non lo so.' }))
    result = { ok: true, intent: null }
    await vq.onPhase({ phase: 'start' }); await vq.onPhase({ phase: 'stop' })
    expect(answered().at(-1)).toEqual(expect.objectContaining({ reason: 'not_understood', answer: 'Non ho capito, ripeti.' }))
  })
})
