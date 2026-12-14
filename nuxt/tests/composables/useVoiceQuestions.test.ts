// PIP-801 (owner 14/12): push-to-talk in the audio window - record on press, answer on release.
import { describe, expect, it, vi } from 'vitest'
import { answerDataFrom, useVoiceQuestions } from '~/composables/useVoiceQuestions'

const pcm = (seconds: number) => new Int16Array(Math.round(16000 * seconds))
const mic = (seconds = 1) => async () => ({ stop: async () => pcm(seconds) })

function setup(result: unknown, seconds = 1) {
  const spoken: string[] = []
  const api = { voiceQuestionTranscribe: vi.fn(async () => result), kokoroStart: vi.fn(async () => ({})) }
  const vq = useVoiceQuestions({ api: () => api, lang: () => 'it', speak: t => spoken.push(t), startRecording: mic(seconds),
    data: () => answerDataFrom({ penalty: 7, missingMandatoryPits: 1 }, null) })
  return { vq, api, spoken }
}

describe('useVoiceQuestions', () => {
  it('press records, release answers the question with the race data', async () => {
    const { vq, api, spoken } = setup({ ok: true, intent: 'penalty_status' })
    await vq.onPhase({ phase: 'start' }); await vq.onPhase({ phase: 'stop' })
    expect(api.voiceQuestionTranscribe).toHaveBeenCalledWith(expect.objectContaining({ lang: 'it' }))
    expect(api.kokoroStart).toHaveBeenCalledOnce()
    expect(spoken).toEqual(['Sì, drive-through.'])
  })

  it('"ripeti" says the last answer again; a failure says why, never a guess', async () => {
    const { vq, api, spoken } = setup({ ok: true, intent: 'stops_left' })
    await vq.onPhase({ phase: 'start' }); await vq.onPhase({ phase: 'stop' })
    api.voiceQuestionTranscribe.mockResolvedValueOnce({ ok: true, intent: 'repeat' })
    await vq.onPhase({ phase: 'start' }); await vq.onPhase({ phase: 'stop' })
    api.voiceQuestionTranscribe.mockResolvedValueOnce({ ok: false, error: 'loading' })
    await vq.onPhase({ phase: 'start' }); await vq.onPhase({ phase: 'stop' })
    expect(spoken).toEqual(['Ne manca una.', 'Ne manca una.', "Un attimo, sto preparando l'ascolto."])
  })

  it('a press too short to be a question is ignored', async () => {
    const { vq, api, spoken } = setup({ ok: true, intent: 'stops_left' }, 0.1)
    await vq.onPhase({ phase: 'start' }); await vq.onPhase({ phase: 'stop' })
    expect(api.voiceQuestionTranscribe).not.toHaveBeenCalled()
    expect(spoken).toEqual([])
  })

  it('the standings give me and the others; my lap is my last valid one', () => {
    const d = answerDataFrom({ bestLapMs: 101000, sessionLapsRemaining: 5 }, {
      session: { focused_car_index: 7 },
      cars: [{ car_index: 7, position: 3, laps: 4, spline_position: 0.2, last_lap: { time_ms: 100500 }, car_location: 1 },
        { car_index: 9, position: 2, laps: 4, spline_position: 0.25, last_lap: { time_ms: 100000, is_invalid: true }, car_location: 1 },
        { car_index: 11, position: 4, laps: 4, spline_position: 0.1, car_location: 2 }],
    })
    expect(d.me).toMatchObject({ position: 3, lastLapMs: 100500 })
    expect(d.myLapMs).toBe(100500)
    expect(d.cars.map(c => [c.position, c.lastLapMs, c.inPit])).toEqual([[2, null, false], [4, null, true]])
    expect(d.lapsLeft).toBe(5)
  })
})
