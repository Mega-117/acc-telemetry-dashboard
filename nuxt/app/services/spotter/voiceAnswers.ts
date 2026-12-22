import { FIXED, fuelMinutesSentence, litresSentence, MAX_LITRES, MAX_MINUTES } from './answerPieces'

// PIP-813 (owner 21/12, docs/wiki/decisions/2026-12-21-comandi-vocali-ridotti.md): a voice order runs in the desktop app
// (main.js runVoiceBoxCommand, runVoiceCtrlKCommand); here its outcome becomes the one sentence Sara says. Done has its
// own sentence, everything else that was asked and did not happen has the same one. Pure.
export type AnswerLang = 'it' | 'en'
type Fixed = keyof typeof FIXED.it

/** What main answered to a voice order (intent ids: logger_core/voice_commands/intents.py). */
export interface OrderOutcome { outcome: string, code?: string, litres?: number, minutes?: number, capped?: boolean, open?: boolean, opening?: boolean, newSet?: boolean | null, compound?: string }

const DONE: Record<string, Fixed> = {
  box_no_tyres: 'noTyres', box_tyres_wet: 'wet', box_tyres_dry: 'dry',
  box_repair: 'repair', box_no_repair: 'noRepair', box_yes: 'stopSet',
  ck_pressure_fix: 'pressureFixed', ck_pressure_estimate: 'pressureEstimated', ck_fuel_full: 'fuelFull',
}
// Nobody's order (no press of the talk key, signed out): Sara says nothing. An order the stop or the game left behind
// ('stale') is a failure like the others (owner 21/12); after a change of session the page itself drops the sentence.
const SILENT = new Set(['no-press', 'auth', 'not-a-command'])

const between = (n: number | undefined, max: number): n is number => Number.isInteger(n) && n! >= 1 && n! <= max

/** The sentence for an order's outcome; '' = silent. */
export function orderAnswer(intent: string, order: OrderOutcome | null | undefined, lang: AnswerLang): string {
  const F = FIXED[lang]
  if (order?.outcome === 'demo' || SILENT.has(order?.code ?? '')) return ''
  if (order?.outcome === 'declined') return intent === 'box_no' ? F.stopDeclined : F.pressureDeclined
  // the Pit Wall already as asked counts as done
  if (order?.outcome !== 'done' && order?.outcome !== 'unchanged') return F.failed
  switch (intent) {
    // owner 22/12: "new" only for a set proven unused; else the tyres are ticked and she says which ones
    case 'box_tyres': return order.compound === 'wet' ? F.wet : order.newSet === true ? F.tyres : F.dry
    case 'box_litres': return between(order.litres, MAX_LITRES) ? litresSentence(order.litres, lang) : F.failed
    case 'ck_fuel_minutes': return between(order.minutes, MAX_MINUTES) ? fuelMinutesSentence(order.minutes, lang) : F.failed
    case 'ck_fuel_session': return order.capped ? F.fuelCapped : F.fuelSession
    case 'ck_pitwall_open': return order.opening ? F.pitwallOpening : F.pitwallOpen
    case 'ck_pitwall_close': return F.pitwallClosed
    default: return DONE[intent] ? F[DONE[intent]] : F.failed
  }
}

/** Nothing understood, or the listening itself failed. */
export function failureAnswer(error: string | undefined, lang: AnswerLang): string {
  return FIXED[lang][error === 'loading' ? 'loading' : error === 'unavailable' ? 'offline' : 'repeat']
}
