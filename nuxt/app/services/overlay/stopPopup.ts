import type { SpotterEpisode } from '~/types/liveTelemetry'

// User 01/12 evening: when Sara proposes the stop ("preparo la sosta? ... conferma dal pannello box"), Ctrl+K shows
// the Box screen as a pop-up over whatever it showed (hidden Ctrl+K stays hidden: the pop-up is there when it opens).
// Shown while the question is recent and not answered: no "sosta pronta" said after it (the stop was set up, from the
// panel or the wheel's OK) and not already handled in the pop-up (Conferma / No / Chiudi).
// Owner 05/12 evening (race 17:17: the pop-up vanished while he was about to confirm, 60 s after the question): the
// pop-up stays until the driver answers, the question is withdrawn (its stop changed, or the car is in the pit lane)
// or "sosta pronta" is said. Codex 05/12 evening: not beyond the logger's own check of the question (~126 s) - an
// unanswered question is asked again a lap later (a new episode keeps the pop-up open).
// Owner 12/12 (PIP-792): one minute on screen, then it goes; the proposal stays in Box with Conferma selected.
export const STOP_POPUP_MAX_AGE_S = 60

/** The id of Sara's stop question the Box pop-up should show now, or null. */
export function stopPopupAsk(
  episodes: readonly SpotterEpisode[] | undefined,
  withdrawn: readonly string[] | undefined,
  stopReady: boolean,
  handled: ReadonlySet<string>,
  nowSec: number,
  /** When the driver last said "No" (ms): Back on the wheel after the question closes the pop-up too (Codex review). */
  declinedAtMs: number | null = null,
  /** PIP-800 (owner 13/12): the spotter on and Box's proposals on - otherwise it never opens by itself. */
  proposalsOn = true,
  /** SARA-SOSTA-12 (logic-first 16/12): in the pit lane the question is over - the pop-up goes. */
  inPitLane = false,
  /** Box's stop now (tyres, compound, repair, reason): a withdrawn question stays only for a DIFFERENT stop. */
  stopNow: { tyres?: boolean, compound?: string | null, repair?: boolean, reason?: string | null } | null = null,
): string | null {
  if (!proposalsOn || !stopReady || !episodes?.length) return null
  let ask: SpotterEpisode | null = null
  for (let i = episodes.length - 1; i >= 0; i--) {
    const e = episodes[i]!
    if (e.kind === 'box_ask' && e.decision === 'announce') { ask = e; break }
  }
  // SARA-SOSTA-12 (logic-first 16/12): a question withdrawn because its stop changed keeps the pop-up - it shows the new
  // version with what changed (ControlKEngineerPanel), and only that one can be confirmed; the pit lane closes it
  // (Sol review P1.9) withdrawn with no new version (the repair ticked, the stop set up elsewhere): the question decayed
  const asked = (ask as { ask?: { tyres?: boolean, compound?: string | null, repair?: boolean, reason?: string | null } } | null)?.ask
  const same = (a: typeof stopNow, b: typeof stopNow) => !!a && !!b && !!a.tyres === !!b.tyres && !!a.repair === !!b.repair
    && (!a.tyres || a.compound === b.compound) && (a.reason ?? null) === (b.reason ?? null)
  const replaced = !!stopNow && !!asked && !same(asked, stopNow)
  if (!ask || ask.at === null || handled.has(ask.id)
    || ((withdrawn ?? []).includes(ask.id) && (inPitLane || !replaced))) return null
  if (nowSec - ask.at > STOP_POPUP_MAX_AGE_S || ask.at - nowSec > 2) return null
  if (declinedAtMs !== null && declinedAtMs >= ask.at * 1000) return null
  const setUp = episodes.some(e => e.kind === 'box_ready' && e.at !== null && e.at >= ask!.at!)
  return setUp ? null : ask.id
}
