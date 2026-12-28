import { expect, it, vi } from 'vitest'
import { invalidateTelemetryCaches } from '~/services/cache/telemetryCacheInvalidationService'
import { scheduleRankingUpdate } from '~/services/telemetry/rankingRevision'

vi.mock('~/services/telemetry/rankingRevision', () => ({ scheduleRankingUpdate: vi.fn() }))
vi.mock('~/composables/useTelemetryGateway', () => ({ clearTelemetryGatewayCache: vi.fn() }))
vi.mock('~/composables/useSessionPager', () => ({ clearSessionPagerCache: vi.fn() }))
vi.mock('~/composables/useSessionLoader', () => ({ clearSessionLoaderCache: vi.fn() }))
vi.mock('~/composables/useFirebaseAuth', () => ({ useFirebaseAuth: vi.fn() }))
vi.mock('~/repositories/coachDirectoryRepository', () => ({ clearCoachDirectoryCache: vi.fn() }))
vi.mock('~/repositories/coachLessonsRepository', () => ({ clearCoachLessonsCache: vi.fn() }))
vi.mock('~/repositories/raceCalendarRepository', () => ({ clearRaceCalendarCache: vi.fn() }))
vi.mock('~/repositories/telemetryProjectionRepository', () => ({ clearTelemetryProjectionRepositoryCache: vi.fn() }))
vi.mock('~/repositories/ownerDocumentRepository', () => ({ clearOwnerDocumentCache: vi.fn() }))
vi.mock('~/services/sync/syncMirrorService', () => ({ invalidateSyncMirror: vi.fn() }))

it('only schedules a ranking read for a signed-in sync or profile update', () => {
  invalidateTelemetryCaches({ scope: 'sync' })
  invalidateTelemetryCaches({ uid: 'a', scope: 'calendar' })
  expect(scheduleRankingUpdate).not.toHaveBeenCalled()
  invalidateTelemetryCaches({ uid: 'a', scope: 'sync' })
  invalidateTelemetryCaches({ uid: 'b', scope: 'profile' })
  expect(vi.mocked(scheduleRankingUpdate).mock.calls).toEqual([['a'], ['b']])
})
