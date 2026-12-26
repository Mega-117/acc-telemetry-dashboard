// PIP-823: the list found again when going back from a session, and only then.
import { beforeEach, describe, expect, it } from 'vitest'
import { forgetSessionList, joinSessionPages, keepSessionList, takeSessionList, type SessionListMemory } from '~/services/ui/sessionListMemory'
import type { SessionDocument } from '~/types/telemetry'

const doc = (sessionId: string) => ({ sessionId }) as SessionDocument
const memory: SessionListMemory = { owner: 'pilot|acc', sessionId: '2026 spa', filters: { type: 'race' }, serverFilters: { gameId: 'acc' }, earlier: [doc('a')], page: 2, scrollTop: 640 }

describe('the list of sessions kept for one return', () => {
  beforeEach(() => { forgetSessionList() })
  it('comes back from that very session, whatever its address carries, and only once', () => {
    keepSessionList(memory)
    expect(takeSessionList('pilot|acc', '/sessioni/2026%20spa?tab=telemetria#giro')).toEqual(memory)
    expect(takeSessionList('pilot|acc', '/sessioni/2026%20spa')).toBeNull()
  })
  it.each([
    ['another pilot or game', 'other|acc', '/sessioni/2026%20spa'],
    ['another session', 'pilot|acc', '/sessioni/2026%20monza'],
    ['a way in that is not a return', 'pilot|acc', undefined],
    ['an address that cannot be read', 'pilot|acc', '/sessioni/%E0%A4%A'],
  ])('does not come back for %s', (_case, owner, forward) => {
    keepSessionList(memory)
    expect(takeSessionList(owner, forward)).toBeNull()
  })
  it('is forgotten when the account changes', () => {
    keepSessionList(memory)
    forgetSessionList()
    expect(takeSessionList('pilot|acc', '/sessioni/2026%20spa')).toBeNull()
  })
  it('joins the pages in order, each session once', () => {
    expect(joinSessionPages([doc('a'), doc('b')], [doc('b'), doc('c')]).map(s => s.sessionId)).toEqual(['a', 'b', 'c'])
  })
})
