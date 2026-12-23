// PIP-632: una riga nel diario diagnostico quando si usa una funzione nuova, per sapere cosa
// usano davvero i tester e verificare la checklist dai pacchetti R2. Solo nome e conteggi:
// il programma accetta una lista chiusa di eventi e scarta tutto il resto. Nel browser non fa nulla.
import type { OnboardingNote } from '~/services/onboarding/onboardingSeen'

export type FeatureUseNote =
  /** PIP-817: a point of "Novità" opened in Ctrl+K; the demonstration on the references page. */
  | { event: 'news.point', point: number }
  | { event: 'refs.demo', phase: number, changed: number }
  | { event: 'stats.opened', sessions: number }
  | { event: 'telemetry.opened', laps: number }
  | { event: 'laps.share_pasted', laps: number }
  /** PIP-650: other drivers' laps loaded as references, and those discarded as not believable. */
  | { event: 'laps.library_loaded', laps: number, rejected: number }
  /** dev.10 spies (the program's list says what each number means). */
  | { event: 'laps.reference_pick', origin: number, relaxed: number, kindWrong: number }
  | { event: 'laps.coach_loaded', laps: number, otherCar: number, failed: number }
  | { event: 'laps.ideal_built', segments: number, joinsSkipped: number, gainTenthsPct: number }
  | { event: 'laps.stint_card', kind: number, reference: number, bestMismatch: number }
  /** PIP-737 (dev.12): segments moved before the braking, and the Panoramica entered with the last visit's data. */
  | { event: 'laps.segments', segments: number, badBounds: number }
  /** PIP-751: the shown pair against ACC's lap times (comparable 0/1, ms always >= 0). */
  | { event: 'laps.gap_check', comparable: number, spanGapMs: number, mismatch: number }
  | { event: 'overview.remembered', changed: number, older: number }
  /** PIP-767: "Ultima sessione" clicked (newer: a session newer than the page showed; behind/fallback: the KO). */
  | { event: 'overview.last_session', newer: number, behind: number, fallback: number }
  /** PIP-743: the Dati page's laps against the logger's counters and the Sessioni list summary. */
  | { event: 'data.session_check', laps: number, lapsOff: number, validOff: number, off: number, bestOff: number }
  /** PIP-742: a page of the main window appearing after a click (page: closed list of codes). */
  | { event: 'page.shown' | 'page.slow', page: number, ms: number, startup?: number }
  /** PIP-740: one sync cycle towards Firebase (stuck: a session failing two cycles in a row while online). */
  | { event: 'sync.sessions', uploaded: number, unchanged: number, skipped: number, errors: number, stuck: number, offline: number, cycleFailed?: number, failCode?: number }
  /** PIP-784 point 8: the voice alerts kept on, language and voice (codes: services/usage/voiceSettingsNote.ts). */
  | { event: 'voice.settings', voice: number, lang: number, laps: number, refs: number, pressure: number, target: number, spotter: number }
  /** The window "Novità": reason 1 by itself after the update, 2 from Impostazioni. */
  | { event: 'news.opened', reason: number }
  /** PIP-757: the introduction opened, stayed closed thanks to the profile, or opened twice for the account (KO). */
  | OnboardingNote

type Bridge = { noteFeatureUse?: (note: FeatureUseNote) => void }

let paused = 0
/**
 * PIP-793 (Sol 13/12): while a page shows data that must stay on this PC (iRacing), no note leaves for the diagnostic
 * journal. Returns the release; nested pauses are counted.
 */
export function pauseFeatureNotes(): () => void {
  paused++
  let released = false
  return () => { if (!released) { released = true; paused-- } }
}

export function noteFeatureUse(note: FeatureUseNote) {
  if (paused > 0) return
  // Una traccia non deve mai disturbare la pagina.
  try { (typeof window === 'undefined' ? null : (window as Window & { electronAPI?: Bridge }).electronAPI)?.noteFeatureUse?.(note) } catch { /* osservazione */ }
}
