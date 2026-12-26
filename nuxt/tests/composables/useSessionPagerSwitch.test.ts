// PIP-823 (Astra 26/12): what is on screen while a list is replaced by another, by a failure or by an answer in memory.
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { ref } from 'vue'
import { useSessionPager } from '~/composables/useSessionPager'

const fake = vi.hoisted(() => ({ next: null as null | (() => Promise<unknown>) }))
vi.mock('~/config/firebase', () => ({ db: {} }))
vi.mock('~/composables/useFirebaseAuth', () => ({ useFirebaseAuth: () => ({ profileUser: ref({ uid: 'coach' }), cloudSessionReady: ref(true) }) }))
vi.mock('~/repositories/ownerDocumentRepository', () => ({ loadOwnerDocument: async () => ({ exists: false }) }))
vi.mock('~/repositories/telemetryLocalRepository', () => ({ loadLocalTelemetrySessions: async () => [] }))
vi.mock('~/services/sync/sessionListProjectionService', () => ({ loadSessionListProjection: async () => null, clearSessionListProjectionCache: () => {} }))
vi.mock('~/services/monitoring/firebaseOpsJournal', () => ({ checkFirebaseCacheFreshness: () => true }))
vi.mock('firebase/firestore', async (original) => ({
  ...await original<typeof import('firebase/firestore')>(),
  collection: () => ({}), query: () => ({}), where: () => ({}), orderBy: () => ({}), limit: () => ({}), startAfter: () => ({}),
}))
const row = { id: 's1', meta: { gameId: 'acc', session_type: 2, date_start: '2026-12-20', track: 'Spa', car: 'QA' }, summary: { laps: 3 } }
vi.mock('~/composables/useFirebaseTracker', () => ({
  trackedGetDoc: vi.fn(), trackedGetCountFromServer: vi.fn(),
  trackedGetDocs: async () => fake.next ? fake.next() : { docs: [{ id: row.id, data: () => row }] },
}))
const filters = { gameId: 'acc' }
beforeEach(() => { fake.next = null; vi.spyOn(console, 'error').mockImplementation(() => {}) })

describe('one list in place of another', () => {
  it('a pilot whose list cannot be read never shows the sessions of the one before', async () => {
    const pager = useSessionPager()
    await pager.loadPage('pilot-a', { reset: true, filters })
    expect(pager.sessions.value.map(s => s.sessionId)).toEqual(['s1'])
    fake.next = async () => { throw new Error('offline') }
    await pager.loadPage('pilot-b', { page: 1, filters })
    expect(pager.error.value).toBeTruthy()
    expect(pager.sessions.value).toEqual([])
  })
  it('a page already in memory ends the loading of the request it replaces', async () => {
    const pager = useSessionPager()
    await pager.loadPage('pilot-a', { reset: true, filters })
    let answer = (_: unknown) => {}
    fake.next = () => new Promise((resolve) => { answer = resolve })
    const slow = pager.loadPage('pilot-a', { page: 2, filters })
    expect(pager.state.value.loading).toBe(true)
    await pager.loadPage('pilot-a', { page: 1, filters })
    expect(pager.state.value.loading).toBe(false)
    await Promise.resolve(); answer({ docs: [] }); await slow
    expect(pager.state.value.loading).toBe(false)
    expect(pager.sessions.value.map(s => s.sessionId)).toEqual(['s1'])
  })
})
