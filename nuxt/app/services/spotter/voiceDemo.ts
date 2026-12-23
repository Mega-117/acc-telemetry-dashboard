import { reactive } from 'vue'
import { orderAnswer, type AnswerLang } from './voiceAnswers'
import { FIXED } from './answerPieces'
import { numberWords } from './spokenPieces'
import { voicePanelRows } from './voicePanel'

/** What the spotter understood in a rehearsal: the order and its number (litres or minutes). */
export interface HeardOrder { intent: string, value: number | null }

// Both regions share the overlay renderer. No microphone data crosses IPC here.
export const voiceDemo = reactive({
  available: false, active: false, generation: 0, level: 0, status: '', id: '',
  // PIP-817: the order understood and the sentence said for it (never run in the game)
  heard: null as HeardOrder | null, said: '',
  // rule O8: the rehearsal's own Pit Wall, as its last answer left it (nothing really opens); null = as the real one
  pitwallOpen: null as boolean | null,
})
export function resetDemo(active = false) {
  Object.assign(voiceDemo, { active, generation: voiceDemo.generation + 1, level: 0, status: '', id: '', heard: null, said: '', pitwallOpen: null })
}
export function demoStationary(state: { isFresh?: boolean, speedKmh?: number | null, cockpit?: string | null }) {
  return state.isFresh === true && typeof state.speedKmh === 'number' && Math.abs(state.speedKmh) <= 0.5
}

/** Owner 23/12 (PIP-817, rule R3): with the car going the talk key gives real orders; anywhere else - the game's menus, the
 * pause, the game closed, the pits, the grid - with the guide open it only rehearses. */
export function demoMoving(state: { isFresh?: boolean, speedKmh?: number | null, cockpit?: string | null }) {
  return state.isFresh === true && typeof state.speedKmh === 'number' && Math.abs(state.speedKmh) > 0.5
    && state.cockpit === 'cockpit'          // the logger's own answer: never a real order on a guess (Astra 23/12)
}

/** Rule O8: "Il Pit Wall" without its verb (`bare`) does the opposite of what the rehearsal last answered. */
export function demoPitwall(intent: string, bare: boolean): string {
  return bare && voiceDemo.pitwallOpen !== null ? (voiceDemo.pitwallOpen ? 'ck_pitwall_close' : 'ck_pitwall_open') : intent
}

const LISTS = ['driving', 'stopped'] as const
const taught = new Set(LISTS.flatMap(list => voicePanelRows(list, 'it').map(row => row.intent)))

/** The rehearsal's answer (PIP-817 rule N5): what the spotter says when the order is done; '' = not one of the sentences taught. */
export function demoAnswer(order: HeardOrder, lang: AnswerLang): string {
  if (!taught.has(order.intent)) return ''
  if (order.intent === 'box_now') return FIXED[lang].stopSet
  const said = orderAnswer(order.intent, { outcome: 'done', litres: order.value ?? undefined, minutes: order.value ?? undefined, newSet: true }, lang)
  return said === FIXED[lang].failed ? '' : said        // litres or minutes out of range
}

/** The list and the row of the sentence just said; null when its number is not the one written there. */
export function heardRow(order: HeardOrder, lang: AnswerLang) {
  for (const list of LISTS) {
    const row = voicePanelRows(list, lang).find(r => r.intent === order.intent && (r.value === null || r.value === order.value))
    if (row) return { list, key: row.key, text: row.parts.map(part => part.text).join('') }
  }
  return null
}

/** The driver's words, as the list writes them - with their own number when it is another one. */
export function heardSentence(order: HeardOrder, lang: AnswerLang): string {
  const row = heardRow(order, lang)
  if (row) return row.text
  if (order.value === null) return ''
  const n = numberWords(order.value, lang)
  if (order.intent === 'box_litres') return lang === 'it' ? `Metti ${n} litri` : `Add ${n} litres`
  return lang === 'it' ? `Metti la benzina per ${n} minuti` : `Fuel for ${n} minutes`
}
