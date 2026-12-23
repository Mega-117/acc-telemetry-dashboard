import { reactive } from 'vue'
import lists from '~/config/voicePanel.json'
import type { AnswerLang } from './voiceAnswers'

// PIP-813 (owner 21/12): the sentences shown while "Parla con Sara" is held (app/config/voicePanel.json: one source for
// this panel and for the recogniser's test, test_voice_commands.py - every sentence shown is one she understands).
export type VoicePanelList = keyof typeof lists | 'pressure'

/** The panel on screen now: Ctrl+K, in the same window, is hidden meanwhile (SurfaceRegion.vue). */
export const voicePanel = reactive({ shown: false })

export function voicePanelRows(list: VoicePanelList, lang: AnswerLang) {
  // rule N2: the pressure question open - its yes and no on top, the stopped orders still valid below
  const shown = list === 'pressure' ? [...lists.answer, ...lists.stopped] : lists[list]
  return shown.map((row, i) => ({
    key: `${row.intent}-${i}`,
    intent: row.intent, icon: row.icon,
    // the number inside the sentence: "dieci litri" and "la benzina" (0) are one order with different litres
    value: 'value' in row ? row.value as number : null,
    // "Metti |dieci litri|": the words between the bars are the ones that tell the orders apart, in bold
    parts: row[lang].split('|').map((text, i) => ({ text, bold: i % 2 === 1 })).filter(part => part.text),
  }))
}
