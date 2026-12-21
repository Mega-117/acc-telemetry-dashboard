// Owner 21/12 (decisions/2026-12-21-sara-esito-comandi-ctrlk.md): main asks "Correzione pressioni pronta, la applico?"
// once per correction (desktop-app main.js checkPressureAsk); this window says it only while the car is still stopped
// (Astra 21/12) and tells main when it finished saying it - the yes/no window runs from there.
import { FIXED } from './answerPieces'
import type { AnswerLang } from './voiceAnswers'

type Speak = (text: string, canPlay: () => boolean, ids: { correlationId: string, scenarioId: string }, refresh?: undefined,
  played?: (spoken: string, fallback: boolean) => void) => Promise<unknown> | unknown
type Api = { onPressureAsk?: (cb: (event: unknown) => void) => () => void, pressureAskHeard?: (planId: string) => Promise<unknown> } | null | undefined

export function attachPressureAsk(api: Api, speak: Speak, canPlay: () => boolean, lang: () => AnswerLang): (() => void) | undefined {
  return api?.onPressureAsk?.((event: unknown) => {
    const planId = (event as { planId?: unknown } | null)?.planId
    if (typeof planId !== 'string' || !canPlay()) return
    void speak(FIXED[lang()].ckPressureAsk, canPlay, { correlationId: `pressure-ask:${planId.slice(0, 64)}`, scenarioId: 'pressure_ask' },
      undefined, (_spoken, fallback) => { if (!fallback) void api?.pressureAskHeard?.(planId) })
  })
}
