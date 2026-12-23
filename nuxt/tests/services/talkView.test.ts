import { describe, expect, it } from 'vitest'
import { talkView, type TalkKey } from '~/services/news/talkView'
import { demoAnswer, heardRow, heardSentence } from '~/services/spotter/voiceDemo'
import { voicePanelRows } from '~/services/spotter/voicePanel'

const key = (over: Partial<TalkKey> = {}): TalkKey => ({ binding: { number: 8 }, toggle: false, wheel: true, waiting: false, last: null, ...over })
const still = { fresh: true, stationary: true }, quiet = { status: '', said: '' }
const of = (k: TalkKey, r: { status: string, said: string, available?: boolean } = quiet, car = still) => { const v = talkView(k, { available: true, ...r }, car); return [v.state, v.tone, v.button] }

describe('the card "Parla con lo spotter" (N4-N6)', () => {
  it('one button in one place: Imposta, Annulla, Cambia; none while speaking and while the spotter answers', () => {
    expect(of(key({ binding: null }))).toEqual(['empty', 'red', 'set'])
    expect(of(key({ binding: null, waiting: true }))).toEqual(['wait', 'yellow', 'cancel'])
    expect(of(key())).toEqual(['hold', 'yellow', 'change'])
    expect(of(key(), { status: 'demo_start', said: '' })).toEqual(['listen', 'yellow', null])
    expect(of(key(), { status: 'recognized', said: '' })).toEqual(['think', 'yellow', null])
    for (const status of ['recognized', 'playback_started']) expect(of(key(), { status, said: 'Pieno impostato.' })).toEqual(['answer', 'green', null])
    expect(of(key(), { status: 'playback_ended', said: 'Pieno impostato.' })).toEqual(['again', 'yellow', 'change'])
  })
  it('says what went wrong', () => {
    expect(of(key(), { status: 'too_short', said: '' })[0]).toBe('unheard')
    expect(of(key(), { status: 'demo_retry', said: '' })[0]).toBe('unknown')
    expect(of(key(), { status: 'mic_unavailable', said: '' })).toEqual(['mic', 'red', 'change'])
    expect(of(key(), { status: 'missing_phrase', said: 'x' })[0]).toBe('broken')
    expect(of(key({ binding: null, wheel: false }))[0]).toBe('noWheel')
    const taken = { last: { outcome: 'failed', reason: 'binding_conflict' } }
    expect(of(key(taken))).toEqual(['taken', 'yellow', 'change'])
    expect(of(key({ ...taken, binding: null }))).toEqual(['taken', 'yellow', 'set'])
  })
  it('a wrong choice is past as soon as the key is used, or the car moves', () => {
    const taken = key({ last: { outcome: 'failed', reason: 'binding_conflict' } })
    expect(of(taken, { status: 'demo_start', said: '' })[0]).toBe('listen')
    expect(of(taken, quiet, { fresh: true, stationary: false })[0]).toBe('moving')
    expect(of(taken)[0]).toBe('taken')
  })
  it('where nobody listens it does not ask to press: the key would give a real order', () => {
    expect(of(key(), { ...quiet, available: false })).toEqual(['off', 'grey', 'change'])
  })
  it('never offers a rehearsal with the car moving or without fresh data', () => {
    expect(of(key(), { status: 'demo_start', said: '' }, { fresh: true, stationary: false })).toEqual(['moving', 'grey', 'change'])
    expect(of(key(), quiet, { fresh: false, stationary: false })[0]).toBe('noGame')
  })
})

describe('the rehearsal answers (N5)', () => {
  it.each(['it', 'en'] as const)('every sentence of the lists has its answer and lights its own row (%s)', (lang) => {
    for (const list of ['driving', 'stopped'] as const) {
      for (const row of voicePanelRows(list, lang)) {
        const order = { intent: row.intent, value: row.value }
        expect(demoAnswer(order, lang), row.key).not.toBe('')
        const text = row.parts.map(p => p.text).join('')
        expect(heardRow(order, lang)?.text).toBe(text)
        expect(heardSentence(order, lang)).toBe(text)
      }
    }
  })
  it('another number is said back, with no row lit; a yes with no question is not an order', () => {
    const order = { intent: 'box_litres', value: 35 }
    expect(demoAnswer(order, 'it')).toBe('Trentacinque litri messi.')
    expect(heardRow(order, 'it')).toBeNull()
    expect(heardSentence(order, 'it')).toBe('Metti trentacinque litri')
    expect(demoAnswer({ intent: 'box_yes', value: null }, 'it')).toBe('')
  })
})
