import { existsSync } from 'node:fs'
import { expect, it } from 'vitest'
import { voiceAnswerParts } from '~/services/spotter/voiceAnswerClips'
import { answerQuestion, type AnswerData } from '~/services/spotter/voiceAnswers'
import { SPOTTER_VOICES, spotterIsEnglish } from '~/services/spotter/spotterRadioVoice'
import { normalizeFastState } from '~/services/telemetry/fastStateIngress'
import { answerDataFrom, failureAnswer } from '~/composables/useVoiceQuestions'

const intents = 'brakes_status tyres_status tyre_pressures race_status time_left fuel_status gap_ahead gap_behind pace_ahead pace_behind catching_ahead catching_behind push backmarkers_ahead being_lapped ahead_on_track penalty_status stops_left'.split(' ')
const me = { position: 2, spline: 0.3, laps: 5, inPit: false, lastLapMs: 91000 }
const data: AnswerData = {
  me, myLapMs: 91000, timeLeftMs: 510000, fuelLapsLeft: 12, lapsLeft: 10, isRace: true, penalty: 1, missingStops: 2,
  tyres: Array.from({ length: 4 }, () => ({ pressurePsi: 26.4, coreTempC: 84, pressureLossPsi: 0.2, brakeTempC: 621, padLifePct: 90 })),
  cars: [{ ...me, position: 1, spline: 0.32, lastLapMs: 65000, gapMs: 2300 }, { ...me, position: 3, spline: 0.29, lastLapMs: 89900, gapMs: -1300 }],
}
const empty: AnswerData = { me: null, myLapMs: null, timeLeftMs: null, fuelLapsLeft: null, lapsLeft: null, penalty: null, missingStops: null, tyres: [], cars: [] }

it.each(SPOTTER_VOICES)('covers all intents, missing data and service failures on disk for %s', voice => {
  const lang = spotterIsEnglish(voice) ? 'en' : 'it'
  const check = (text: string) => {
    const parts = voiceAnswerParts(text, voice)
    expect(parts.length, text).toBeGreaterThan(0)
    for (const piece of parts) expect(existsSync('public' + piece.path), piece.path).toBe(true)
  }
  check(lang === 'it' ? 'Microfono non disponibile.' : 'Microphone not available.')
  for (const missingStops of [0, 1, 2, 255]) check(answerQuestion('stops_left', { ...data, missingStops }, lang))
  expect(intents).toHaveLength(18)
  for (const intent of intents) {
    const unavailable = answerQuestion(intent, empty, lang)
    expect(unavailable).toMatch(/Non ho ancora il dato|don't have that yet/)
    check(unavailable)
    for (const sample of [data, { ...data, lapsLeft: null, fuelLapsLeft: 1 }, { ...data, cars: data.cars.map(c => ({ ...c, laps: c.position === 1 ? 4 : 6, gapEstimated: true })) }])
      check(answerQuestion(intent, sample, lang))
  }
  for (let penalty = 0; penalty <= 20; penalty++) check(answerQuestion('penalty_status', { ...data, penalty }, lang))
  for (const error of [undefined, 'unavailable', 'loading']) check(failureAnswer(error, lang))
})

it('preserves leading zero, decimal and hundreds, rejects partial answers', () => {
  const ids = (s: string) => voiceAnswerParts(s, 'am_michael').map(p => p.path.split('/').pop()!.split('-')[0])
  expect(ids('1 05 point 2')).toEqual(['n1', 'n0', 'n5', 'point', 'n2'])
  expect(ids('1246')).toEqual(['n1200', 'n46'])
  expect(ids('26.7')).toEqual(['n26', 'point', 'n7'])
  expect(ids('26 unknownword')).toEqual([])
})

it('preserves both Donington race snapshots across ingress and discards stale or missing values', () => {
  const snapshot = (remaining: number | null, age = 0) => answerDataFrom(normalizeFastState({
    ts: Date.now() / 1000 - age, penalty: remaining === null ? null : 0, missing_mandatory_pits: remaining,
  }), null)
  expect(answerQuestion('stops_left', snapshot(1), 'it')).toBe('Ne manca una.')
  expect(answerQuestion('stops_left', snapshot(0), 'en')).toBe('Mandatory stops done.')
  for (const frame of [snapshot(null), snapshot(0, 10)]) {
    expect(answerQuestion('penalty_status', frame, 'it')).toBe('Non ho ancora il dato.')
    expect(answerQuestion('stops_left', frame, 'en')).toBe("I don't have that yet.")
  }
})

it('rejects unsupported numbers as a whole and plays the unknown clip in the right voice', async () => {
  const { playableVoiceAnswer } = await import('~/services/spotter/voiceAnswerClips')
  for (const voice of SPOTTER_VOICES) {
    const answer = playableVoiceAnswer('2001', voice)
    expect(answer.missing).toBe(true)
    expect(answer.parts.map(p => p.path)).toEqual(['/voice/answers/unknown-' + voice + '.ogg'])
  }
})
