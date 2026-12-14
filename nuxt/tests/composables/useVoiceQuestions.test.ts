// PIP-801 (owner 14/12): push-to-talk in the audio window - record on press, answer on release (Sol 14/12 cases).
import { describe, expect, it, vi } from 'vitest'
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
  it('press records, release answers the question with the race data', async () => {
    const { vq, api, spoken } = setup({ ok: true, intent: 'penalty_status' })
    await vq.onPhase({ phase: 'start' }); await vq.onPhase({ phase: 'stop' })
    expect(api.voiceQuestionTranscribe).toHaveBeenCalledWith(expect.objectContaining({ lang: 'it' }))
    expect(api.kokoroStart).toHaveBeenCalledOnce()
    expect(spoken).toEqual(['Sì, drive-through.'])
  })

  it('"ripeti" says the last answer; a failure says why', async () => {
    const { vq, api, spoken } = setup({ ok: true, intent: 'stops_left' })
    await vq.onPhase({ phase: 'start' }); await vq.onPhase({ phase: 'stop' })
    api.voiceQuestionTranscribe.mockResolvedValueOnce({ ok: true, intent: 'repeat' })
    await vq.onPhase({ phase: 'start' }); await vq.onPhase({ phase: 'stop' })
    api.voiceQuestionTranscribe.mockResolvedValueOnce({ ok: false, error: 'loading' })
    await vq.onPhase({ phase: 'start' }); await vq.onPhase({ phase: 'stop' })
    expect(spoken).toEqual(['Ne manca una.', 'Ne manca una.', "Un attimo, sto preparando l'ascolto."])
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
    expect(order).toEqual(['Ne manca una.'])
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
