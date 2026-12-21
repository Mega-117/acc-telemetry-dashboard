// PIP-801 (owner 14/12): the spotter's answers to voice questions; never an invented number (Sol 14/12 cases).
import { describe, expect, it } from 'vitest'
import { answerQuestion, boxCommandAnswer, ctrlkCommandAnswer, type AnswerData, type RivalView } from '~/services/spotter/voiceAnswers'
import { answerVocabulary } from '~/services/spotter/answerPieces'

const car = (position: number, laps: number, spline: number, lastLapMs: number | null, gapMs: number | null,
  extra: Partial<RivalView> = {}): RivalView => ({ position, laps, spline, lastLapMs, inPit: false, gapMs, ...extra })

function data(over: Partial<AnswerData> = {}): AnswerData {
  return {
    me: car(5, 10, 0.50, 100000, null), myLapMs: 100000, lapsLeft: 8, timeLeftMs: null, fuelLapsLeft: 12, penalty: 0, missingStops: 255, carCount: 20, isRace: true,
    cars: [car(4, 10, 0.52, 100500, 2300), car(6, 10, 0.47, 99200, -3100), car(12, 9, 0.55, 104000, 5200)],
    tyres: [{ pressurePsi: 27.4, coreTempC: 85, pressureLossPsi: 0.2, brakeTempC: 520, padLifePct: 92 },
      { pressurePsi: 27.5, coreTempC: 86, brakeTempC: 530, padLifePct: 91 },
      { pressurePsi: 27.1, coreTempC: 82, brakeTempC: 410, padLifePct: 95 },
      { pressurePsi: 27.2, coreTempC: 83, brakeTempC: 405, padLifePct: 96 }],
    ...over,
  }
}

describe('voice answers', () => {
  it('gaps are the measured ones the standings publish, a lap is said as a lap, an estimate as "circa"', () => {
    expect(answerQuestion('gap_ahead', data(), 'it')).toBe('Quello davanti è a due secondi e tre.')
    expect(answerQuestion('gap_behind', data(), 'en')).toBe('The car behind is three seconds back.')
    const lapAhead = data({ cars: [car(4, 11, 0.52, 100500, null, { gapLaps: 1 }), car(6, 10, 0.47, 99200, -3100)] })
    expect(answerQuestion('gap_ahead', lapAhead, 'it')).toBe('Quello davanti è a un giro.')
    const estimated = data({ cars: [car(4, 10, 0.52, 100500, 2300, { gapEstimated: true }), car(6, 10, 0.47, 99200, -3100)] })
    expect(answerQuestion('gap_ahead', estimated, 'it')).toBe('Quello davanti è a due secondi e tre.')
    expect(answerQuestion('gap_ahead', data({ cars: [car(4, 10, 0.52, 100500, null)] }), 'it')).toBe('Ancora non lo so.')
  })

  it('a physical gap on the wrong side of the standings is not the race gap (Astra 14/12)', () => {
    const almostLapped = data({ cars: [car(4, 10, 0.45, 99000, -5000), car(6, 10, 0.47, 99200, -3100)] })   // P4 a lap ahead, 5 s behind me on track
    expect(answerQuestion('gap_ahead', almostLapped, 'it')).toBe('Ancora non lo so.')
    expect(answerQuestion('push', almostLapped, 'it')).not.toContain('lo prendi')
    const noGaps = data({ cars: [car(4, 10, 0.52, 100500, null), car(6, 10, 0.47, 101000, null)] })
    expect(answerQuestion('push', noGaps, 'it')).toBe('Ancora non lo so.')
    const behindUnknown = data({ cars: [car(4, 10, 0.52, 99800, 2300), car(6, 10, 0.47, 99200, null)] })
    expect(answerQuestion('push', behindUnknown, 'it')).toBe('Ancora non lo so.')   // a known car ahead does not clear an unknown one behind (Astra 14/12)   // (Sol 14/12: no 'gestisci' without a usable gap)
  })

  it('P5 with P4 missing from the data is not "sei primo"', () => {
    expect(answerQuestion('gap_ahead', data({ cars: [car(6, 10, 0.47, 99200, -3100)] }), 'it')).toBe('Ancora non lo so.')
    expect(answerQuestion('gap_ahead', data({ me: car(1, 10, 0.5, 100000, null) }), 'it')).toBe('Sei in testa, nessuno davanti.')
  })

  it('catching: the subject and the sign are right on both sides', () => {
    expect(answerQuestion('catching_ahead', data(), 'it')).toBe('Sì, gli prendi mezzo secondo al giro.')      // P4 0.5 s slower
    expect(answerQuestion('catching_behind', data(), 'it')).toBe('Sì, ti prende otto decimi al giro.')     // P6 0.8 s faster
    const slowBehind = data({ cars: [car(4, 10, 0.52, 100500, 2300), car(6, 10, 0.47, 101000, -3100)] })
    expect(answerQuestion('catching_behind', slowBehind, 'it')).toBe('No, gli prendi tu più di un secondo al giro.')
  })

  it('push only on measured gaps; fuel short first', () => {
    expect(answerQuestion('push', data(), 'it')).toBe('Spingi, quello dietro ti prende in quattro giri.')
    expect(answerQuestion('push', data({ fuelLapsLeft: 6 }), 'it')).toBe('Gestisci, con questa benzina non arrivi.')   // 8 laps to go: as 'quanta benzina' says
    const estimated = data({ cars: [car(4, 10, 0.52, 100500, 2300, { gapEstimated: true }), car(6, 10, 0.47, 99200, -3100, { gapEstimated: true })] })
    expect(answerQuestion('push', estimated, 'it')).toBe('Ancora non lo so.')   // estimates only: no verdict (Sol 14/12)
  })

  it('a timed race counts from where the car is (Sol 14/12: Spa, half way, 9:05 left, 2:18 laps = 4.5)', () => {
    const spa = data({ me: car(5, 10, 0.5, 138000, null), myLapMs: 138000, lapsLeft: 0, timeLeftMs: 545000, fuelLapsLeft: 4.2 })
    expect(answerQuestion('fuel_status', spa, 'it')).toBe('Non arrivi in fondo, ti manca un giro di benzina.')
    // P5 with the leader not in the data: one more lap possible (4.5 or 5.5) - 4.6 is not known, 5.6 makes it (Astra 14/12)
    expect(answerQuestion('fuel_status', data({ ...spa, fuelLapsLeft: 4.6 } as never), 'it')).toBe('Ancora non lo so.')
    expect(answerQuestion('fuel_status', data({ ...spa, fuelLapsLeft: 9 } as never), 'it')).toBe('Ancora non lo so.')   // leader unknown: never "arrivi" (Sol 14/12)
    expect(answerQuestion('fuel_status', data({ ...spa, fuelLapsLeft: 5.6, cars: [car(1, 11, 0.2, 138000, null, { gapLaps: 1 })] } as never), 'it')).toBe('Arrivi in fondo, giusto giusto.')   // leader known
    // the clock at zero, not the leader: maybe one more lap after the line (Sol 14/12)
    const zero = { me: car(5, 10, 0.8, 100000, null), myLapMs: 100000, lapFraction: 0.8, lapsLeft: 0, timeLeftMs: 0 }
    expect(answerQuestion('fuel_status', data({ ...zero, fuelLapsLeft: 0.5 }), 'it')).toBe('Ancora non lo so.')
    expect(answerQuestion('push', data({ ...zero, fuelLapsLeft: 0.5 }), 'it')).toBe('Ancora non lo so.')   // same judgement: the end is not known (Astra, Sol 14/12)
    // the leader 97 % round at zero: 3 % to go, or a whole lap if ACC already counted it - half a lap of fuel is not "non arrivi" (Sol 14/12)
    expect(answerQuestion('fuel_status', data({ ...zero, me: car(1, 10, 0.97, 100000, null), lapFraction: 0.97, fuelLapsLeft: 0.5 }), 'it')).toBe('Ancora non lo so.')
    // 97 % round, 10 s left, 100 s laps: 1.03 or 1 lap - never an inverted range that says "arrivi" with 1.01 (Astra 14/12)
    expect(answerQuestion('fuel_status', data({ me: car(1, 10, 0.97, 100000, null), myLapMs: 100000, lapFraction: 0.97, lapsLeft: 0, timeLeftMs: 10000, fuelLapsLeft: 1.01 }), 'it')).toBe('Ancora non lo so.')
    // 3 s left, the leader crosses in 1 s, me in 10 s: the leader starts one more lap, so do I (Astra 14/12)
    const before = { me: car(2, 10, 0.9, 100000, null), myLapMs: 100000, lapFraction: 0.9, lapsLeft: 0, timeLeftMs: 3000, cars: [car(1, 11, 0.99, 100000, 50000)] }
    expect(answerQuestion('fuel_status', data({ ...before, fuelLapsLeft: 0.5 }), 'it')).toBe('Non arrivi in fondo, ti manca un giro di benzina.')   // he surely crosses before the zero: 1.1 laps for sure (Sol 14/12)
    expect(answerQuestion('fuel_status', data({ ...before, fuelLapsLeft: 1.2 }), 'it')).toBe('Arrivi in fondo, giusto giusto.')
    // the leader already finished (logger): my next crossing ends it - 0.2 laps (Sol 14/12)
    const done = { ...zero, me: car(2, 10, 0.8, 100000, null), cars: [car(1, 11, 0.1, 99000, null, { gapLaps: 1 })], leaderFinished: true }
    expect(answerQuestion('fuel_status', data({ ...done, fuelLapsLeft: 0.5 }), 'it')).toBe('Arrivi in fondo, giusto giusto.')
    // the leader's place 4 s old at 95 %, me at 90 %, 3 s left: he is really 1 s from the line, starts one more lap (Astra 14/12)
    const aged = { me: car(2, 10, 0.9, 100000, null), myLapMs: 100000, lapFraction: 0.9, lapsLeft: 0, timeLeftMs: 3000, cars: [car(1, 11, 0.95, 100000, null, { gapLaps: 1, ageMs: 4000 })] }
    expect(answerQuestion('fuel_status', data({ ...aged, fuelLapsLeft: 0.5 }), 'it')).toBe('Non arrivi in fondo, ti manca un giro di benzina.')   // age-corrected he surely crosses before the zero
    // far from the knife edge it still says it: leader 40 % round, fresh - he crosses long after the zero, so do I once
    const clear = { me: car(2, 10, 0.9, 100000, null), myLapMs: 100000, lapFraction: 0.9, lapsLeft: 0, timeLeftMs: 3000, cars: [car(1, 11, 0.4, 100000, null, { gapLaps: 1, ageMs: 0 })] }
    expect(answerQuestion('fuel_status', data({ ...clear, fuelLapsLeft: 1.2 }), 'it')).toBe('Arrivi in fondo, giusto giusto.')
    // 10 s left, the leader estimated 10.2 s from the line: he may cross at 9.9 s and start one more lap - up to ~1.9 laps
    // for me; 1.5 laps of fuel is not "arrivi" (Sol 14/12: the worst case fell between three samples)
    const edge = { me: car(2, 10, 0.92, 100000, null), myLapMs: 100000, lapFraction: 0.92, lapsLeft: 0, timeLeftMs: 10000, cars: [car(1, 11, 0.898, 100000, null, { gapLaps: 1, ageMs: 0 })] }
    expect(answerQuestion('fuel_status', data({ ...edge, fuelLapsLeft: 1.5 }), 'it')).toBe('Ancora non lo so.')   // 1.08 to 2.08 laps
    expect(answerQuestion('fuel_status', data({ ...edge, fuelLapsLeft: 2.2 }), 'it')).toBe('Arrivi in fondo, giusto giusto.')
    // lapped, clock at zero, 90 s laps, 9 s to the line, the leader not known (he finishes at 108 s): up to 2.1 laps (Astra 14/12)
    const lapped = { me: car(9, 9, 0.9, 90000, null), myLapMs: 90000, lapFraction: 0.9, lapsLeft: 0, timeLeftMs: 0, cars: [] }
    expect(answerQuestion('fuel_status', data({ ...lapped, fuelLapsLeft: 1.5 }), 'it')).toBe('Ancora non lo so.')
    // qualifying: no leader rule - 30 s left, 100 s laps, 3 laps of fuel is plenty (Sol 14/12)
    const quali = { isRace: false, me: car(2, 10, 0.5, 100000, null), myLapMs: 100000, lapFraction: 0.5, lapsLeft: 0, timeLeftMs: 30000, cars: [car(1, 11, 0.6, null, null)] }
    expect(answerQuestion('fuel_status', data({ ...quali, fuelLapsLeft: 3 }), 'it')).toBe('Arrivi in fondo, con due giri di margine.')
    // clock at zero, me 20 s from the line, the leader 28.7-30.7 s: I owe one more lap for sure - 1.2 laps, fuel 0.5 (Sol 14/12)
    const sure = { me: car(2, 10, 0.8, 100000, null), myLapMs: 100000, lapFraction: 0.8, lapsLeft: 0, timeLeftMs: 0, cars: [car(1, 11, 0.703, 100000, null, { gapLaps: 1, ageMs: 0 })] }
    expect(answerQuestion('fuel_status', data({ ...sure, fuelLapsLeft: 0.5 }), 'it')).toBe('Non arrivi in fondo, ti manca un giro di benzina.')
    expect(answerQuestion('push', data({ ...sure, fuelLapsLeft: 0.5 }), 'it')).toBe('Gestisci, con questa benzina non arrivi.')
    // past the zero, the leader at 98 % four seconds ago: he may have finished already - not "non arrivi" (Astra 14/12)
    const maybe = { me: car(2, 10, 0.8, 100000, null), myLapMs: 100000, lapFraction: 0.8, lapsLeft: 0, timeLeftMs: 0, cars: [car(1, 11, 0.98, 100000, null, { gapLaps: 1, ageMs: 4000 })] }
    expect(answerQuestion('fuel_status', data({ ...maybe, fuelLapsLeft: 0.5 }), 'it')).toBe('Ancora non lo so.')
    // the leader without a valid lap: never my pace for his - one more lap possible (Astra 14/12)
    const noLap = { me: car(2, 10, 0.8, 120000, null), myLapMs: 120000, lapFraction: 0.8, lapsLeft: 0, timeLeftMs: 10000, cars: [car(1, 11, 0.91, null, null, { gapLaps: 1 })] }
    expect(answerQuestion('fuel_status', data({ ...noLap, fuelLapsLeft: 0.5 }), 'it')).toBe('Ancora non lo so.')
    // the leader's place is 6 s old: not used - one more lap possible (Sol 14/12)
    const old = { ...zero, me: car(2, 10, 0.8, 100000, null), cars: [car(1, 11, 0.99, 99000, null, { gapLaps: 1, stale: true })] }
    expect(answerQuestion('fuel_status', data({ ...old, fuelLapsLeft: 0.5 }), 'it')).toBe('Ancora non lo so.')
    // P2 0.2 laps to the line, a rival 0.6 s behind gaining 1 s a lap: with the extra lap he may catch me (Sol 14/12)
    const p2 = { ...zero, me: car(2, 10, 0.8, 100000, null), fuelLapsLeft: 3, cars: [car(1, 11, 0.7, 99000, null, { gapLaps: 1 }), car(3, 10, 0.79, 99000, -600)] }   // the leader crosses after me
    expect(answerQuestion('push', data(p2), 'it')).toBe('Spingi, quello dietro ti prende in un giro.')
    expect(answerQuestion('fuel_status', data({ ...zero, fuelLapsLeft: 2.3 }), 'it')).toBe('Ancora non lo so.')   // leader unknown: no bound (Sol 14/12)
    expect(answerQuestion('push', data({ ...zero, fuelLapsLeft: 2.3 }), 'it')).toBe('Ancora non lo so.')   // never "sei al limite" on an unknown end
    expect(answerQuestion('push', data({ ...zero, timeLeftMs: 100000, fuelLapsLeft: 1 }), 'it')).toBe('Gestisci, con questa benzina non arrivi.')   // 2 laps at least, fuel for 1: as 'quanta benzina' (Sol 14/12)
    expect(answerQuestion('fuel_status', data({ ...zero, timeLeftMs: 100000, fuelLapsLeft: 1 }), 'it')).toBe('Non arrivi in fondo, ti manca un giro di benzina.')
    expect(answerQuestion('push', data({ ...p2, fuelLapsLeft: 0.5 }), 'it')).toBe('Gestisci, con questa benzina non arrivi.')   // he crosses after me for sure: 1.2 laps (Sol 14/12)
    const close = { ...p2, cars: [car(1, 11, 0.8, 99000, null, { gapLaps: 1, ageMs: 0 }), car(3, 10, 0.79, 99000, -600)] }   // he crosses with me, +-1 s
    expect(answerQuestion('push', data({ ...close, fuelLapsLeft: 0.5 }), 'it')).toBe('Gestisci, sei al limite con la benzina.')   // 0.2 to 1.2 laps
    expect(answerQuestion('fuel_status', data({ ...zero, fuelLapsLeft: 0.1 }), 'it')).toBe('Non arrivi in fondo, ti manca un giro di benzina.')
    expect(answerQuestion('fuel_status', data({ ...zero, me: car(1, 10, 0.8, 100000, null), fuelLapsLeft: 0.5 }), 'it')).toBe('Arrivi in fondo, giusto giusto.')   // the leader ends it
    // the clock at zero half way round the last lap: half a lap still to drive (Sol 14/12)
    expect(answerQuestion('fuel_status', data({ me: null, myLapMs: 138000, lapFraction: 0.5, lapsLeft: 0, timeLeftMs: 0, fuelLapsLeft: 0.4 }), 'it')).toBe('Non arrivi in fondo, ti manca un giro di benzina.')
    expect(answerQuestion('fuel_status', data({ me: null, myLapMs: 138000, lapFraction: 0.5, lapsLeft: 0, timeLeftMs: 545000, fuelLapsLeft: 4.2 }), 'it')).toBe('Non arrivi in fondo, ti manca un giro di benzina.')   // no standings
  })

  it('a timed race with the lap counter at 0 is not "nothing to go"', () => {
    const timed = data({ lapsLeft: 0, timeLeftMs: 180000, fuelLapsLeft: 0.7 })
    expect(answerQuestion('fuel_status', timed, 'it')).toBe('Non arrivi in fondo, ti mancano due giri di benzina.')   // 3 minutes at 1:40 = 2 laps, fuel for 0.7
    expect(answerQuestion('fuel_status', data({ lapsLeft: 0, timeLeftMs: null, fuelLapsLeft: 4 }), 'it')).toBe('Hai benzina per quattro giri.')
  })

  it('traffic: the nearest lapping car named, a lapped car ahead', () => {
    expect(answerQuestion('backmarkers_ahead', data(), 'it')).toBe('Sì, hai un doppiato davanti, il primo è a cinque secondi.')
    const lappers = data({ cars: [car(1, 11, 0.40, 98000, -8000), car(2, 11, 0.49, 98000, -1000)] })
    expect(answerQuestion('being_lapped', lappers, 'it')).toBe('Sì, ti sta doppiando il secondo, ed è a un secondo.')
    expect(answerQuestion('being_lapped', data(), 'it')).toBe('No, nessuno ti sta doppiando.')
    // the leader a lap ahead, published in laps, 4 s behind me on the track at my pace (Sol 14/12)
    const leader = data({ cars: [car(1, 11, 0.46, 98000, null, { gapLaps: 1 }), car(4, 10, 0.52, 100500, 2300), car(6, 10, 0.47, 99200, -3100)] })
    expect(answerQuestion('being_lapped', leader, 'it')).toBe('Sì, ti sta doppiando il primo, ed è a quattro secondi.')
    const unavailable = data({ cars: [car(1, 11, 0.46, 98000, null), car(4, 10, 0.52, 100500, 2300), car(6, 10, 0.47, 99200, -3100)] })
    expect(answerQuestion('being_lapped', unavailable, 'it')).toBe('Ancora non lo so.')   // gap unavailable: no guess, and no "nobody" (Astra, Sol 14/12)
    // a backmarker published in laps, 4 s ahead on the track at my pace (Sol 14/12)
    const lappedInLaps = data({ cars: [car(15, 9, 0.54, 104000, null, { gapLaps: -1 }), car(4, 10, 0.52, 100500, 2300), car(6, 10, 0.47, 99200, -3100)] })
    expect(answerQuestion('backmarkers_ahead', lappedInLaps, 'it')).toBe('Sì, hai un doppiato davanti, il primo è a quattro secondi.')
    // a backmarker 1 s ahead published in laps is the first car ahead on track, not P4 (Astra 14/12)
    const lappedClose = data({ cars: [car(15, 9, 0.51, 104000, null, { gapLaps: -1 }), car(4, 10, 0.55, 100500, 5000), car(6, 10, 0.47, 99200, -3100)] })
    expect(answerQuestion('ahead_on_track', lappedClose, 'it')).toBe("Davanti in pista c'è il quindicesimo, ma non è per la posizione.")
    // a second backmarker in range with an unknown distance: no count (Astra 14/12)
    const secondUnknown = data({ cars: [car(15, 9, 0.54, 104000, 4000), car(16, 9, 0.56, 104000, null), car(4, 10, 0.52, 100500, 2300)] })
    expect(answerQuestion('backmarkers_ahead', secondUnknown, 'it')).toBe('Ancora non lo so.')
    // a car a lap ahead level with me, gap unknown: not "nobody" (Sol 14/12)
    const levelUnknown = data({ cars: [car(1, 11, 0.50, 98000, null), car(4, 10, 0.52, 100500, 2300), car(6, 10, 0.47, 99200, -3100)] })
    expect(answerQuestion('being_lapped', levelUnknown, 'it')).toBe('Ancora non lo so.')
    // qualifying: more laps done is not a lap ahead (Astra 14/12)
    const leader2 = data({ isRace: false, cars: [car(1, 11, 0.46, 98000, -4000), car(4, 10, 0.52, 100500, 2300)] })
    expect(answerQuestion('being_lapped', leader2, 'it')).toBe('Non sei in gara.')
    expect(answerQuestion('ahead_on_track', leader2, 'it')).toBe("In pista davanti hai il quarto.")
    expect(answerQuestion('backmarkers_ahead', data({ isRace: null }), 'it')).toBe('Ancora non lo so.')
    // P4 0.8 % ahead (its timing-line gap 1.5 s), P15 1 % ahead (in laps): P4 is the first car ahead (Sol 14/12)
    const mixed = data({ cars: [car(4, 10, 0.508, 100500, 1500), car(15, 9, 0.51, 104000, null, { gapLaps: -1 }), car(6, 10, 0.47, 99200, -3100)] })
    expect(answerQuestion('ahead_on_track', mixed, 'it')).toBe("Davanti in pista c'è il quarto, ed è per la posizione.")
    // P6 in the standings without a position yet: not "nessuno dietro" (Sol 14/12)
    expect(answerQuestion('gap_behind', data({ cars: [car(4, 10, 0.52, 100500, 2300)], carCount: 6 }), 'it')).toBe('Ancora non lo so.')
    expect(answerQuestion('gap_behind', data({ me: car(6, 10, 0.5, 100000, null), cars: [car(5, 10, 0.52, 100500, 2300)], carCount: 6 }), 'it')).toBe('Nessuno dietro di te.')
    expect(answerQuestion('ahead_on_track', data(), 'it')).toBe("Davanti in pista c'è il quarto, ed è per la posizione.")
  })

  it('not known is said, never turned into "no penalty" or "no stops"', () => {
    expect(answerQuestion('penalty_status', data({ penalty: null }), 'it')).toBe('Ancora non lo so.')
    expect(answerQuestion('penalty_status', data({ penalty: 4 }), 'it')).toBe('Sì, hai uno stop and go di trenta secondi.')
    expect(answerQuestion('stops_left', data({ missingStops: null }), 'it')).toBe('Ancora non lo so.')
    expect(answerQuestion('stops_left', data({ missingStops: 1 }), 'it')).toBe('Ti manca una sosta obbligatoria.')
    expect(answerQuestion('stops_left', data(), 'en')).toBe('No mandatory stops.')
  })

  it('tyre and brake questions are gone (owner 16/12); without data it says so', () => {
    expect(answerQuestion('tyre_pressures', data(), 'it')).toBe('Non ho capito, ripeti.')
    expect(answerQuestion('brakes_status', data(), 'en')).toBe("Didn't catch that, say again.")
    const empty = data({ me: null, myLapMs: null, tyres: [], fuelLapsLeft: null, lapsLeft: null })
    for (const intent of ['gap_ahead', 'pace_ahead', 'fuel_status', 'time_left', 'push', 'backmarkers_ahead']) {
      expect(answerQuestion(intent, empty, 'it')).toBe('Ancora non lo so.')
    }
    expect(answerQuestion(null, data(), 'it')).toBe('Non ho capito, ripeti.')
  })

  it('pace is the difference with me, never his lap time (owner 16/12)', () => {
    expect(answerQuestion('pace_ahead', data(), 'it')).toBe("Nell'ultimo giro è andato mezzo secondo più piano di te.")
  })
})


// PIP-807 (owner 16/12): Box by voice - what the stop has, when we stop, and the outcome of a command.
describe('Box answers', () => {
  const box = (over: Partial<NonNullable<AnswerData['box']>> = {}) => data({ box: { stop: null, stopSet: false, applied: null, nextStopInMin: null, ...over } })
  it('what is in the stop: set in the game first, else the one proposed, else when', () => {
    expect(answerQuestion('box_plan', box({ stopSet: true, applied: { fuelL: 31.6, tyres: true, repair: true } }), 'it'))
      .toBe('La sosta è impostata: trentadue litri di benzina, gomme nuove e riparazione.')
    expect(answerQuestion('box_plan', box({ stopSet: true }), 'it')).toBe('La sosta è già impostata.')
    expect(answerQuestion('box_plan', box({ stop: { fuelAddL: 0, tyres: false, repair: false } }), 'en')).toBe('At the next stop: no fuel added, no tyre change.')
    expect(answerQuestion('box_plan', box({ nextStopInMin: 25 }), 'it')).toBe("Non c'è nessuna sosta pronta. Ti fermi tra venticinque minuti.")
    expect(answerQuestion('box_plan', box(), 'it')).toBe('Nessuna sosta in programma.')
    expect(answerQuestion('box_plan', data(), 'it')).toBe('Ancora non lo so.')
    // Codex Astra 16/12: after "solo benzina" what was written, not the proposal; litres unknown is still a stop
    expect(answerQuestion('box_plan', box({ stopWritten: true, stop: { fuelAddL: 20, tyres: true, repair: false },
      applied: { fuelL: 20, tyres: false, repair: false } }), 'it')).toBe('La sosta è impostata: venti litri di benzina, senza cambiare gomme.')
    expect(answerQuestion('box_plan', box({ stop: { fuelAddL: null, tyres: true, repair: false } }), 'it')).toBe('La sosta è già pronta.')
    expect(answerQuestion('box_plan', box({ stopSet: true, applied: { fuelL: 100, tyres: false, repair: false } }), 'it'))
      .toBe('La sosta è impostata: cento litri di benzina, senza cambiare gomme.')
  })
  it('when we stop', () => {
    expect(answerQuestion('box_when', box({ nextStopInMin: 1 }), 'it')).toBe('Ti fermi tra un minuto.')
    expect(answerQuestion('box_when', box({ nextStopInMin: 23 }), 'en')).toBe('You stop in twenty-five minutes.')
    expect(answerQuestion('box_when', box({ nextStopInMin: 90 }), 'it')).toBe("Ti fermi tra più di un'ora.")
    expect(answerQuestion('box_when', box({ stop: { fuelAddL: 5, tyres: true, repair: false }, nextStopInMin: 3 }), 'it')).toBe('La sosta è già pronta.')
  })
  it('the outcome of a command: silent while Sara sets it, a reason for every refusal', () => {
    expect(boxCommandAnswer({ outcome: 'applying' }, 'it')).toBe('')
    expect(boxCommandAnswer({ outcome: 'declined' }, 'it')).toBe('Va bene, niente sosta.')
    expect(boxCommandAnswer({ outcome: 'stop-now' }, 'en')).toBe('')      // decision 9b: main says "ricevuto" once
    expect(boxCommandAnswer({ outcome: 'refused', code: 'not-needed' }, 'it')).toBe('Non serve una sosta: niente di obbligatorio da fare, e la benzina basta fino in fondo.')   // decision 12
    expect(boxCommandAnswer({ outcome: 'refused', code: 'no-question' }, 'it')).toBe("Non c'è nessuna domanda aperta.")
    expect(boxCommandAnswer({ outcome: 'refused', code: 'no-press' }, 'it')).toBe('Non sono riuscita a farlo.')
    expect(boxCommandAnswer(undefined, 'it')).toBe('Non sono riuscita a farlo.')
  })
})

// PIP-807 phase 2 (owner's race 16/12): "mi senti?", "quanti giri posso fare", weather
describe('radio check, fuel laps, weather', () => {
  it('answers them', () => {
    expect(answerQuestion('radio_check', data(), 'it')).toBe('Ti sento forte e chiaro.')
    expect(answerQuestion('fuel_laps', data({ fuelLapsLeft: 7.6 }), 'it')).toBe('Hai benzina per sette giri.')
    expect(answerQuestion('fuel_laps', data({ fuelLapsLeft: null }), 'it')).toBe('Ancora non lo so.')
    expect(answerQuestion('fuel_laps', data({ fuelLapsLeft: 0.3 }), 'it')).toBe('Hai benzina per meno di un giro.')
    expect(answerQuestion('weather', data({ rain: { now: 0, in10: 2, in30: 3 } }), 'it')).toBe('Adesso non piove, fra dieci minuti arriva pioggia leggera.')
    expect(answerQuestion('weather', data({ rain: { now: 3, in10: 3, in30: 0 } }), 'it')).toBe("Adesso c'è pioggia media, fra mezz'ora smette di piovere.")
    expect(answerQuestion('weather', data({ rain: { now: 1, in10: 1, in30: 1 } }), 'en')).toBe("It's drizzling right now, and no change coming.")
    expect(answerQuestion('weather', data({ rain: { now: null, in10: 2, in30: 2 } }), 'it')).toBe('Ancora non lo so.')
  })
})

describe('SARA-RISPOSTA-01/02 (owner 16/12 night)', () => {
  it('"ancora non lo so" carries the datum that was missing; the game data not fresh is said as such', async () => {
    const { answerWithReason } = await import('~/services/spotter/voiceAnswers')
    expect(answerWithReason('stops_left', data({ missingStops: null }), 'it')).toEqual({ text: 'Ancora non lo so.', missing: 'mandatory_stops' })
    expect(answerWithReason('penalty_status', data({ penalty: null }), 'it').missing).toBe('penalty')
    expect(answerWithReason('stops_left', data({ missingStops: null, stale: true }), 'it').missing).toBe('game_data_stale')
    expect(answerWithReason('stops_left', data({ missingStops: 1 }), 'it').missing).toBeNull()
  })
  it('"come sta la macchina?" - the damage ACC reports now', () => {
    expect(answerQuestion('car_status', data({ damage: { body: 0, suspension: 0 } }), 'it')).toBe('La macchina è a posto, nessun danno.')
    expect(answerQuestion('car_status', data({ damage: { body: 12, suspension: 0 } }), 'it')).toBe('Hai danni alla carrozzeria.')
    expect(answerQuestion('car_status', data({ damage: { body: 0, suspension: 3 } }), 'it')).toBe('Hai danni alle sospensioni.')
    expect(answerQuestion('car_status', data({ damage: { body: 4, suspension: 3 } }), 'en')).toBe('You have bodywork and suspension damage.')
    expect(answerQuestion('car_status', data({ damage: null }), 'it')).toBe('Ancora non lo so.')
  })
})

// owner 21/12 (decisions/2026-12-21-sara-esito-comandi-ctrlk.md): one sentence for each Ctrl+K voice order's outcome
describe('Ctrl+K voice orders: Sara says the outcome', () => {
  it('confirmations', () => {
    expect(ctrlkCommandAnswer('ck_pressure_fix', { outcome: 'done' }, 'it')).toBe('Pressioni corrette.')
    expect(ctrlkCommandAnswer('ck_pressure_estimate', { outcome: 'done' }, 'it')).toBe('Pressioni stimate e impostate.')
    expect(ctrlkCommandAnswer('ck_fuel_full', { outcome: 'done', fuel: 'full' }, 'it')).toBe('Pieno impostato.')
    expect(ctrlkCommandAnswer('ck_fuel_session', { outcome: 'done', fuel: 'session' }, 'it')).toBe('Benzina per tutta la sessione impostata.')
    expect(ctrlkCommandAnswer('ck_fuel_session', { outcome: 'done', fuel: 'session', capped: true }, 'it'))
      .toBe('Metto il pieno: non basta per tutta la sessione.')
    expect(ctrlkCommandAnswer('ck_fuel_minutes', { outcome: 'done', minutes: 20 }, 'it')).toBe('Benzina per venti minuti impostata.')
    expect(ctrlkCommandAnswer('ck_fuel_minutes', { outcome: 'done', minutes: 1 }, 'it')).toBe('Benzina per un minuto impostata.')
    expect(ctrlkCommandAnswer('ck_fuel_minutes', { outcome: 'done', minutes: 180 }, 'it')).toBe('Benzina per centottanta minuti impostata.')
    expect(ctrlkCommandAnswer('ck_fuel_minutes', { outcome: 'done', minutes: 108 }, 'it')).toBe('Benzina per centotto minuti impostata.')
    expect(ctrlkCommandAnswer('ck_fuel_minutes', { outcome: 'done', minutes: 120 }, 'en')).toBe('Fuel for a hundred and twenty minutes set.')
    expect(ctrlkCommandAnswer('ck_pitwall_open', { outcome: 'done', open: true }, 'it')).toBe('Pit Wall aperto.')
    expect(ctrlkCommandAnswer('ck_pitwall_open', { outcome: 'done', open: true, opening: true }, 'it')).toBe('Sto aprendo il Pit Wall.')
    expect(ctrlkCommandAnswer('ck_pitwall_close', { outcome: 'done', open: false }, 'it')).toBe('Pit Wall chiuso.')
    expect(ctrlkCommandAnswer('ck_pitwall_open', { outcome: 'unchanged', open: true }, 'it')).toBe('Il Pit Wall è già aperto.')
    expect(ctrlkCommandAnswer('ck_pitwall_close', { outcome: 'unchanged', open: false }, 'it')).toBe('Il Pit Wall è già chiuso.')
  })
  it('refusals say why; not the driver\'s press says nothing', () => {
    expect(ctrlkCommandAnswer('ck_pressure_fix', { outcome: 'refused', code: 'pressure-not-ready' }, 'it')).toBe('La correzione non è ancora pronta.')
    expect(ctrlkCommandAnswer('ck_fuel_full', { outcome: 'refused', code: 'moving' }, 'it')).toBe('Posso farlo solo da fermo, ai box o in griglia.')
    expect(ctrlkCommandAnswer('ck_fuel_full', { outcome: 'refused', code: 'state-unreadable' }, 'it')).toBe('Non riesco a leggere il setup.')
    expect(ctrlkCommandAnswer('ck_fuel_full', { outcome: 'refused', code: 'something-new' }, 'it')).toBe('Non sono riuscita a farlo.')
    for (const code of ['no-press', 'stale', 'auth']) expect(ctrlkCommandAnswer('ck_fuel_full', { outcome: 'refused', code }, 'it')).toBe('')
    expect(ctrlkCommandAnswer('ck_fuel_full', { outcome: 'demo' }, 'it')).toBe('')
    expect(ctrlkCommandAnswer('ck_fuel_full', null, 'it')).toBe('')
  })
  it('the pressure question: "no" and a correction that changed', () => {
    expect(ctrlkCommandAnswer('ck_pressure_fix', { outcome: 'declined' }, 'it')).toBe('Va bene, lascio le pressioni.')
    expect(ctrlkCommandAnswer('ck_pressure_fix', { outcome: 'refused', code: 'pressure-changed' }, 'it')).toBe('La correzione è cambiata, riprova.')
    expect(ctrlkCommandAnswer('ck_pressure_fix', { outcome: 'done' }, 'en')).toBe('Pressures corrected.')
  })
  it('every sentence is in the clip vocabulary, all 180 minutes in both languages', () => {
    const vocab = { it: new Set(answerVocabulary('it')), en: new Set(answerVocabulary('en')) }
    for (const lang of ['it', 'en'] as const)
      for (let m = 1; m <= 180; m++) expect(vocab[lang].has(ctrlkCommandAnswer('ck_fuel_minutes', { outcome: 'done', minutes: m }, lang))).toBe(true)
  })
})
