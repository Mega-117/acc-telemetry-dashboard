// PIP-801 (owner 14/12): the spotter's answers to voice questions, from real-shaped data; never an invented number.
import { describe, expect, it } from 'vitest'
import { answerQuestion, lapWords, type AnswerData, type RivalView } from '~/services/spotter/voiceAnswers'

const car = (position: number, laps: number, spline: number, lastLapMs: number | null = 100000): RivalView =>
  ({ position, laps, spline, lastLapMs, inPit: false })

function data(over: Partial<AnswerData> = {}): AnswerData {
  const me = car(5, 10, 0.50, 100000)
  return {
    me, myLapMs: 100000, lapsLeft: 8, timeLeftMs: null, fuelLapsLeft: 12, penalty: 0, missingStops: 255,
    cars: [car(4, 10, 0.52, 100500), car(6, 10, 0.47, 99200), car(12, 9, 0.55, 104000)],
    tyres: [{ pressurePsi: 27.4, coreTempC: 85, pressureLossPsi: 0.2, brakeTempC: 520, padLifePct: 92 },
      { pressurePsi: 27.5, coreTempC: 86, brakeTempC: 530, padLifePct: 91 },
      { pressurePsi: 27.1, coreTempC: 82, brakeTempC: 410, padLifePct: 95 },
      { pressurePsi: 27.2, coreTempC: 83, brakeTempC: 405, padLifePct: 96 }],
    ...over,
  }
}

describe('voice answers', () => {
  it('ahead and behind are the standings neighbours, gaps by distance at my pace', () => {
    expect(answerQuestion('gap_ahead', data(), 'it')).toBe('Davanti, P4, a 2 e 0.')
    expect(answerQuestion('gap_behind', data(), 'en')).toBe('Behind, P6, 3 point 0.')
    expect(answerQuestion('pace_ahead', data(), 'it')).toBe('P4 gira in 1 40 e 5.')
  })

  it('catching and push follow the lap times; fuel short wins over everything', () => {
    expect(answerQuestion('catching_ahead', data(), 'it')).toBe('Sì, 0 e 5 al giro.')         // P4 is 0.5 s slower
    expect(answerQuestion('catching_behind', data(), 'it')).toBe('Sì, 0 e 8 al giro.')        // P6 is 0.8 s faster
    expect(answerQuestion('push', data(), 'it')).toBe('Spingi: quello dietro ti prende in 4 giri.')
    expect(answerQuestion('push', data({ fuelLapsLeft: 6 }), 'it')).toBe('Gestisci: sei al limite con la benzina.')
  })

  it('tyres, brakes, fuel, time, penalty and stops', () => {
    expect(answerQuestion('tyre_pressures', data(), 'it')).toContain('Persi 0 e 2 sulla anteriore sinistra.')
    expect(answerQuestion('brakes_status', data(), 'en')).toBe('Brakes: fronts 530 degrees, rears 410. Pads at 91 percent.')
    expect(answerQuestion('fuel_status', data(), 'it')).toBe('Arrivi, 4 giri di margine.')
    expect(answerQuestion('time_left', data(), 'en')).toBe('8 laps to go.')
    expect(answerQuestion('penalty_status', data({ penalty: 4 }), 'it')).toBe('Sì, stop and go di trenta secondi.')
    expect(answerQuestion('stops_left', data({ missingStops: 1 }), 'it')).toBe('Ne manca una.')
    expect(answerQuestion('stops_left', data(), 'en')).toBe('No mandatory stops.')
  })

  it('traffic: a lapped car ahead, nobody lapping me', () => {
    expect(answerQuestion('backmarkers_ahead', data(), 'it')).toBe('Sì, uno a 5 e 0.')
    expect(answerQuestion('being_lapped', data(), 'it')).toBe('No, nessuno ti sta doppiando.')
    expect(answerQuestion('ahead_on_track', data(), 'it')).toBe('Davanti in pista P4, per la posizione.')
  })

  it('without the data it says so, never a number', () => {
    const empty = data({ me: null, myLapMs: null, tyres: [], fuelLapsLeft: null, lapsLeft: null })
    for (const intent of ['gap_ahead', 'pace_ahead', 'tyres_status', 'brakes_status', 'fuel_status', 'time_left', 'push', 'backmarkers_ahead']) {
      expect(answerQuestion(intent, empty, 'it')).toBe('Non ho ancora il dato.')
    }
    expect(answerQuestion(null, data(), 'it')).toBe('Non ho capito, ripeti.')
  })

  it('lap times read as the voice says them', () => {
    expect(lapWords(108300, 'it')).toBe('1 48 e 3')
    expect(lapWords(59900, 'en')).toBe('59 point 9')
  })
})
