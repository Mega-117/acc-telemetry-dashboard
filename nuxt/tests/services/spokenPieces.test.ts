// PIP-807 (owner 16/12): answers in whole pieces, numbers in words, and the clip vocabulary generated from the same
// source. Run with UPDATE_VOICE_VOCAB=1 to rewrite app/config/voiceAnswerClips.json after changing the pieces.
import { readFileSync, writeFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'
import { answerVocabulary } from '~/services/spotter/answerPieces'
import { gapWords, numberWords, ordinalWords, paceWords } from '~/services/spotter/spokenPieces'
import { answerQuestion, type AnswerData, type RivalView } from '~/services/spotter/voiceAnswers'
import { voiceAnswerParts } from '~/services/spotter/voiceAnswerClips'

const FILE = 'app/config/voiceAnswerClips.json'

function slug(text: string) {
  return text.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '').slice(0, 70)
}
function vocabularyFile() {
  const out: Record<string, Record<string, string>> = {}
  for (const lang of ['it', 'en'] as const) {
    const table: Record<string, string> = {}
    for (const text of answerVocabulary(lang)) {
      let id = slug(text), k = 2
      while (table[id] !== undefined) id = `${slug(text)}-${k++}`
      table[id] = text
    }
    out[lang] = table
  }
  return out
}

describe('spoken pieces (PIP-807)', () => {
  it('the clip vocabulary file is the one the answers are built from', () => {
    const expected = vocabularyFile()
    if (process.env.UPDATE_VOICE_VOCAB) writeFileSync(FILE, JSON.stringify(expected, null, 2) + '\n')
    expect(JSON.parse(readFileSync(FILE, 'utf8'))).toEqual(expected)
  })

  it('a piece joined to others has at least three words; a whole short sentence at least two; never digits', () => {
    for (const lang of ['it', 'en'] as const) {
      for (const text of answerVocabulary(lang)) {
        expect(text, text).not.toMatch(/\d/)
        const whole = /^[A-ZÀ-Ý]/.test(text) && text.endsWith('.')
        expect(text.split(/\s+/).length, text).toBeGreaterThanOrEqual(whole ? 2 : 3)
      }
    }
  })

  it('numbers, ordinals and the radio scales', () => {
    expect(numberWords(23, 'it')).toBe('ventitré')
    expect(numberWords(41, 'it')).toBe('quarantuno')
    expect(ordinalWords(5, 'it')).toBe('quinto')
    expect(ordinalWords(23, 'it')).toBe('ventitreesimo')
    expect(ordinalWords(26, 'it')).toBe('ventiseiesimo')
    expect(ordinalWords(21, 'it')).toBe('ventunesimo')
    expect(ordinalWords(22, 'en')).toBe('twenty-second')
    expect(ordinalWords(40, 'en')).toBe('fortieth')
    expect(gapWords(200, 'it')).toBe(null)
    expect(gapWords(500, 'it')).toBe('mezzo secondo')
    expect(gapWords(1240, 'it')).toBe('un secondo e due')
    expect(gapWords(4600, 'it')).toBe('quattro secondi e mezzo')
    expect(gapWords(15000, 'it')).toBe('più di dieci secondi')
    expect(paceWords(-300, 'it')).toBe('tre decimi')
    expect(paceWords(1500, 'en')).toBe('more than a second')
  })
})

const rival = (position: number, gapMs: number | null, lastLapMs = 90000): RivalView =>
  ({ position, laps: 5, spline: 0.5, lastLapMs, inPit: false, gapMs })
const base = (me: RivalView, cars: RivalView[], extra: Partial<AnswerData> = {}): AnswerData => ({
  me, cars, carCount: 20, isRace: true, myLapMs: 90000, lapFraction: 0.5, lapsLeft: null, timeLeftMs: 600000,
  fuelLapsLeft: 12, tyres: [], penalty: 0, missingStops: 1, leaderFinished: false, ...extra,
})

describe('answers in whole pieces (PIP-807)', () => {
  const data = base(rival(5, 0), [rival(4, 1240, 89700), rival(6, -3500, 90400), rival(1, 20000, 90000)])

  it('reads like a radio call, positions in words', () => {
    expect(answerQuestion('race_status', data, 'it')).toBe('Adesso sei quinto, a un secondo e due da quello davanti, e a tre secondi e mezzo da quello dietro.')
    expect(answerQuestion('gap_ahead', data, 'it')).toBe('Quello davanti è a un secondo e due.')
    expect(answerQuestion('pace_ahead', data, 'it')).toBe("Nell'ultimo giro è andato tre decimi più forte di te.")
    expect(answerQuestion('pace_behind', data, 'it')).toBe("Nell'ultimo giro è andato quattro decimi più piano di te.")
    expect(answerQuestion('stops_left', data, 'it')).toBe('Ti manca una sosta obbligatoria.')
  })

  it('tyre and brake questions are gone (owner 16/12)', () => {
    for (const intent of ['tyres_status', 'tyre_pressures', 'brakes_status']) {
      expect(answerQuestion(intent, data, 'it')).toBe('Non ho capito, ripeti.')
    }
  })

  it('every answer over many situations is fully playable from the vocabulary, in both languages', () => {
    const intents = ['race_status', 'gap_ahead', 'gap_behind', 'pace_ahead', 'pace_behind', 'catching_ahead', 'catching_behind',
      'push', 'fuel_status', 'time_left', 'penalty_status', 'stops_left', 'ahead_on_track', 'being_lapped', 'backmarkers_ahead', null, 'x']
    for (const lang of ['it', 'en'] as const) {
      for (const pos of [1, 2, 5, 11, 20]) {
        for (const gap of [100, 400, 500, 1240, 2950, 4600, 9800, 25000]) {
          for (const pace of [-1500, -400, -50, 300, 900]) {
            const me = rival(pos, 0, 90000)
            const cars = [rival(pos - 1, gap, 90000 + pace), rival(pos + 1, -gap, 90000 - pace)].filter(c => c.position >= 1)
            for (const extra of [{}, { lapsLeft: 1 }, { lapsLeft: 37 }, { fuelLapsLeft: 3.2 }, { timeLeftMs: 59 * 60000 }, { timeLeftMs: 75 * 60000 },
              { penalty: 10 }, { missingStops: 3 }, { isRace: false }]) {
              const d = base(me, cars, { carCount: 20, ...extra })
              for (const intent of intents) {
                const text = answerQuestion(intent, d, lang)
                expect(voiceAnswerParts(text, lang === 'it' ? 'if_sara' : 'af_heart').length, `${lang} ${intent}: ${text}`).toBeGreaterThan(0)
              }
            }
          }
        }
      }
    }
  })
})
