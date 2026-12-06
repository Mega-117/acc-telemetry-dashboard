// Owner 06/12, decision 13 (PIP-784): the Box fuel row in practice and qualifying. The litres come from the desktop app
// (engineer:fuel-choice -> setupFuelPlan.buildBoxFuelChoice); the last choice is kept for the session in this window
// (Fable 06/12: reopening the panel never jumps back to "Sessione").

export interface BoxFuelPreview {
  ok: boolean
  sessionUsable?: boolean
  litres?: number
  needed?: number
  capped?: boolean
  coveredMin?: number
  /** PIP-786: minutes a full tank lasts (same rule as the plan) */
  tankMin?: number
  contextKey?: string
  reason?: string | null
}

/** What goes with the Imposta click: the litres the driver saw, for this session only. */
export interface BoxFuelChoice { mode: 'auto' | 'minutes', minutes: number | null, litres: number, capped?: boolean, tankMin?: number | null, coveredMin?: number | null, contextKey: string }

let last: { key: string, mode: 'auto' | 'minutes', minutes: number } | null = null

export function rememberFuelChoice(key: string, choice: { mode: 'auto' | 'minutes', minutes: number }) {
  last = { key, mode: choice.mode, minutes: choice.minutes }
}

/** The driver's last choice in this window; a new session starts again from "Sessione" (checked by the caller's key). */
export function lastFuelChoice(key?: string | null): { key: string, mode: 'auto' | 'minutes', minutes: number } | null {
  if (!last || (key && last.key !== key)) return null
  return { ...last }
}

export function resetFuelChoiceForTests() { last = null }
