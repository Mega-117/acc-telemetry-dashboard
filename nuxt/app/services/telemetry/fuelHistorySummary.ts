import { BEST_RULES_VERSION } from './raceFuelClassification'
import type { SessionSummary } from '~/types/telemetry'
import { sessionGame } from './gameIdentity'
import type { SessionDocument } from '~/types/telemetry'

/** Cloud retains the original envelope. Consumers read an explicitly versioned view. */
export function readFuelHistory(summary: unknown, gameId: string): Partial<SessionSummary> {
  if (gameId !== 'evo' || !summary || typeof summary !== 'object') return {}
  const value = summary as Record<string, unknown>
  const history = value.fuel_history as Record<string, unknown> | undefined
  if (value.schema !== 'racercore.timing-summary' || value.version !== 1
    || !history || history.best_rules_version !== BEST_RULES_VERSION) return {}
  return Object.fromEntries(Object.entries(history).filter(([key]) => key.startsWith('best_'))) as Partial<SessionSummary>
}

/** Both session lists show session Q/G, independently of historical eligibility. */
export function sessionTiming(session: SessionDocument) {
  return summaryTiming(session.summary, sessionGame(session))
}

/** Session Q/G from a summary alone (e.g. the overview's last session), same rules as the lists. */
export function summaryTiming(sessionSummary: SessionSummary | null | undefined, game: string | null) {
  // PIP-793: iRacing's import already decided each lap's kind (the session, else the stint's share of the tank).
  if (sessionSummary && game === 'iracing') {
    const s = sessionSummary as SessionSummary & { best_qualy_ms?: number | null, best_race_ms?: number | null }
    return { qualyMs: s.best_qualy_ms || null, raceMs: s.best_race_ms || null }
  }
  if (!sessionSummary || (game !== 'acc' && game !== 'evo')) return { qualyMs: null, raceMs: null }
  const summary = { ...sessionSummary, ...readFuelHistory(sessionSummary, game) }
  return {
    qualyMs: summary.best_qualy_ms || null,
    raceMs: summary.best_session_race_ms || summary.best_race_ms || null
  }
}
