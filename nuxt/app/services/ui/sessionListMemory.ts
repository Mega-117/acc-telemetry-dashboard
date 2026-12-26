// PIP-823 (rule T5): on a phone the list grows while scrolling, so "back" from a session must land on the same row, with
// the same filters. Kept in memory only, for one return: written when a session is opened, read once by the list that
// appears by going BACK from that very session. Any other way in starts from the top.
import type { SessionPagerFilters } from '~/composables/useSessionPager'
import type { SessionDocument } from '~/types/telemetry'

export interface SessionListMemory {
  owner: string
  sessionId: string
  filters: Record<string, string>
  serverFilters: SessionPagerFilters
  earlier: SessionDocument[]
  page: number
  scrollTop: number
}

let kept: SessionListMemory | null = null

export const keepSessionList = (memory: SessionListMemory) => { kept = memory }

/** Another account must not find the rows of the one before. */
export const forgetSessionList = () => { kept = null }

/** The list to restore, or null. `forward` is the entry ahead in the browser history: the session just left. */
export function takeSessionList(owner: string, forward: unknown): SessionListMemory | null {
  const memory = kept
  kept = null
  if (!memory || memory.owner !== owner || typeof forward !== 'string') return null
  const id = forward.split(/[?#]/)[0]!.split('/').pop()!
  try { return decodeURIComponent(id) === memory.sessionId ? memory : null } catch { return null }
}

/** Pages read so far, each session once: a page can move by one row when a new session arrives meanwhile. */
export function joinSessionPages(earlier: readonly SessionDocument[], current: readonly SessionDocument[]): SessionDocument[] {
  const seen = new Set<string>()
  return [...earlier, ...current].filter(s => !seen.has(s.sessionId) && !!seen.add(s.sessionId))
}
