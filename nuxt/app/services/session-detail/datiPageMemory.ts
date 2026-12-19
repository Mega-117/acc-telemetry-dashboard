// List 18/12 point 9 (19/12): the Dati tab took 0.5-0.9 s at every opening, almost all of it waiting for the full
// session to load again. The last view of the page stays in memory for the same pilot: coming back shows it at once and
// the page refreshes it in the background (same data, never another pilot's).
import type { FullSession, SessionDocument } from '~/types/telemetry'

export type DatiView = {
  uid: string
  sessions: SessionDocument[]
  sessionId: string
  full: FullSession | null
  stint: number
  lap: number
  updatedAt: string
}

let last: DatiView | null = null

export function rememberDatiView(view: DatiView): void {
  last = view.uid ? view : null
}

/** The last view of this pilot, or null (another pilot, nothing yet). */
export function datiViewFor(uid: string | undefined | null): DatiView | null {
  return uid && last && last.uid === uid ? last : null
}

export function forgetDatiView(): void {
  last = null
}
