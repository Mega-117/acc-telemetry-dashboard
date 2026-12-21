// PIP-813: Sara's fixed sentences, numbers in words, and the clip vocabulary generated from the same source.
// Run with UPDATE_VOICE_VOCAB=1 to rewrite app/config/voiceAnswerClips.json after changing the pieces.
import { readFileSync, writeFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'
import { answerVocabulary, fuelMinutesSentence, litresSentence } from '~/services/spotter/answerPieces'
import { numberWords } from '~/services/spotter/spokenPieces'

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

  it('whole sentences of at least two words, never digits', () => {
    for (const lang of ['it', 'en'] as const) for (const text of answerVocabulary(lang)) {
      expect(text, text).toMatch(/^[A-ZÀ-Ý].*[.?]$/)
      expect(text, text).not.toMatch(/\d/)
      expect(text.split(/\s+/).length, text).toBeGreaterThanOrEqual(2)
    }
  })

  it('litres and minutes in words', () => {
    expect([1, 10, 21, 28, 33, 100, 108, 120].map(l => litresSentence(l, 'it'))).toEqual(['Un litro messo.', 'Dieci litri messi.',
      'Ventuno litri messi.', 'Ventotto litri messi.', 'Trentatré litri messi.', 'Cento litri messi.', 'Centotto litri messi.', 'Centoventi litri messi.'])
    expect([1, 45, 101].map(l => litresSentence(l, 'en'))).toEqual(['One litre set.', 'Forty-five litres set.', 'A hundred and one litres set.'])
    expect([1, 20, 180].map(m => fuelMinutesSentence(m, 'it'))).toEqual(['Benzina per un minuto impostata.', 'Benzina per venti minuti impostata.', 'Benzina per centottanta minuti impostata.'])
    expect(numberWords(41, 'it')).toBe('quarantuno')
  })
})
