// PIP-813 (owner 21/12): one sentence for each outcome of a voice order; what cannot be done says its reason (PIP-816).
import { describe, expect, it } from 'vitest'
import { failureAnswer, orderAnswer } from '~/services/spotter/voiceAnswers'

const FAILED = 'Non sono riuscita ad applicarla, riprova.'
const done = { outcome: 'done' }

describe('the outcome of a voice order', () => {
  it.each([
    ['box_no_tyres', done, 'Gomme tolte.'], ['box_tyres', done, 'Gomme da asciutto impostate.'], ['box_tyres', { ...done, compound: 'wet' }, 'Gomme da bagnato impostate.'],
    ['box_tyres', { ...done, newSet: true }, 'Gomme nuove impostate.'], ['box_tyres', { ...done, newSet: false }, 'Gomme da asciutto impostate.'],
    ['box_tyres_wet', done, 'Gomme da bagnato impostate.'], ['box_tyres_dry', done, 'Gomme da asciutto impostate.'],
    ['box_litres', { outcome: 'done', litres: 10 }, 'Dieci litri messi.'], ['box_litres', { outcome: 'done', litres: 1 }, 'Un litro messo.'], ['box_litres', { outcome: 'done', litres: 0 }, 'Benzina tolta.'],
    ['box_repair', done, 'Riparazioni messe.'], ['box_no_repair', done, 'Riparazioni tolte.'],
    ['box_yes', done, 'Ricevuto, sosta impostata.'], ['box_no', { outcome: 'declined' }, 'Va bene, niente sosta.'],
    ['ck_pressure_estimate', done, 'Pressioni stimate e impostate.'], ['ck_pressure_fix', done, 'Correzione pressioni applicata.'],
    ['ck_pressure_fix', { outcome: 'declined' }, 'Va bene, lascio le pressioni.'],
    ['ck_fuel_minutes', { outcome: 'done', minutes: 20 }, 'Benzina per venti minuti impostata.'],
    ['ck_fuel_session', done, 'Benzina per tutta la sessione impostata.'],
    ['ck_fuel_session', { outcome: 'done', capped: true }, 'Metto il pieno: non basta per tutta la sessione.'],
    ['ck_fuel_full', done, 'Pieno impostato.'], ['ck_pitwall_open', { outcome: 'done', open: true }, 'Pit Wall aperto.'],
    ['ck_pitwall_open', { outcome: 'unchanged', open: true }, 'Pit Wall aperto.'],
    ['ck_pitwall_open', { outcome: 'done', open: true, opening: true }, 'Sto aprendo il Pit Wall.'],
    ['ck_pitwall_close', { outcome: 'unchanged', open: false }, 'Pit Wall chiuso.'],
  ])('%s %o', (intent, order, sentence) => { expect(orderAnswer(intent, order, 'it')).toBe(sentence) })

  it.each([
    ['box_litres', { code: 'over-tank', max: 120 }, 'Sono troppi litri, il massimo è centoventi.', "That's too many litres, the maximum is a hundred and twenty."],
    ['box_litres', { code: 'over-tank', max: 104 }, 'Sono troppi litri, il massimo è centoquattro.', "That's too many litres, the maximum is a hundred and four."],
    ['box_litres', { code: 'over-tank' }, FAILED, "I couldn't apply it, try again."],           // tank not read: no maximum made up
    ['box_litres', { code: 'over-tank', max: 12 }, FAILED, "I couldn't apply it, try again."],
    ['box_no_tyres', { code: 'mandatory-tyres' }, 'Non posso toglierle, il cambio gomme è obbligatorio.', "Can't do that, tyres are mandatory."],
    ['box_tyres_wet', { code: 'dry-track' }, 'La pista è asciutta, servono gomme da asciutto.', 'The track is dry, you need dry tyres.'],
    ['box_repair', { code: 'in-pits' }, 'Sei già ai box, non posso cambiarla.', "You're already in the pits, I can't change it."],
    ['ck_pressure_fix', { code: 'pressure-not-ready' }, 'La correzione non è ancora pronta.', "The correction isn't ready yet."],
    ['box_now', { code: 'not-needed' }, 'La benzina basta fino alla fine.', 'Fuel is good to the end.'],
  ])('%s refused %o: its reason', (intent, facts, it_, en) => {
    expect(orderAnswer(intent, { outcome: 'refused', ...facts }, 'it')).toBe(it_)
    expect(orderAnswer(intent, { outcome: 'refused', ...facts }, 'en')).toBe(en)
  })

  it('said twice, or "Sosta ora" taken: nothing more to say here', () => {
    expect(orderAnswer('box_repair', { outcome: 'repeated', of: 'q1' }, 'it')).toBe('')
    expect(orderAnswer('box_now', { outcome: 'started' }, 'it')).toBe('')
  })

  it('any other reason is one sentence - never a "done"', () => {
    for (const code of ['expired', 'pressures-unknown', 'mfd-not-read', 'not-confirmed', 'no-question', 'moving', 'on-track', 'busy', 'error', 'stale', undefined])
      for (const intent of ['box_litres', 'box_yes', 'box_no', 'ck_fuel_full', 'ck_pitwall_open']) expect(orderAnswer(intent, { outcome: 'refused', code, litres: 10 }, 'it')).toBe(FAILED)
    expect(orderAnswer('box_litres', undefined, 'it')).toBe(FAILED)
    expect(orderAnswer('box_litres', { outcome: 'done' }, 'it')).toBe(FAILED)            // done without its litres: never a number made up
    expect(orderAnswer('unheard_of', done, 'it')).toBe(FAILED)
  })

  it('silent when it was not an order of this press', () => {
    for (const code of ['no-press', 'auth', 'not-a-command']) expect(orderAnswer('box_litres', { outcome: 'refused', code }, 'it')).toBe('')
    expect(orderAnswer('box_litres', { outcome: 'demo' }, 'it')).toBe('')
  })

  it('not understood, or the listening not ready', () => {
    expect(failureAnswer(undefined, 'it')).toBe('Non ho capito, ripeti.')
    expect(failureAnswer('loading', 'it')).toBe("Un attimo, sto preparando l'ascolto.")
    expect(failureAnswer('unavailable', 'en')).toBe('Voice commands are not available on this PC.')
  })
})
