import { scheduleRankingUpdate } from '~/services/telemetry/rankingRevision'
import { clearTelemetryGatewayCache } from '~/composables/useTelemetryGateway'
import { clearSessionPagerCache } from '~/composables/useSessionPager'
import { clearSessionLoaderCache } from '~/composables/useSessionLoader'
import { useFirebaseAuth } from '~/composables/useFirebaseAuth'
import { clearCoachDirectoryCache } from '~/repositories/coachDirectoryRepository'
import { clearCoachLessonsCache } from '~/repositories/coachLessonsRepository'
import { clearRaceCalendarCache } from '~/repositories/raceCalendarRepository'
import { clearTelemetryProjectionRepositoryCache } from '~/repositories/telemetryProjectionRepository'
import { clearOwnerDocumentCache } from '~/repositories/ownerDocumentRepository'
import { invalidateSyncMirror } from '~/services/sync/syncMirrorService'

export type TelemetryCacheInvalidationScope =
  | 'sync'
  | 'profile'
  | 'manual-refresh'
  | 'calendar'
  | 'coach-lessons'
  | 'coach-directory'
  // PIP-555: la sessione cloud e' arrivata dopo l'ingresso con il profilo locale. Le liste
  // calcolate offline vanno rifatte; owner, proiezioni idratate dal disco e calendario restano.
  | 'cloud-ready'
  // PIP-728: local session summaries were rewritten in the background (new best rules): the lists recompute.
  | 'local-summaries'
  | 'all'

export interface TelemetryCacheInvalidationOptions {
  uid?: string
  scope?: TelemetryCacheInvalidationScope
  dispatchEvent?: boolean
}

export function invalidateTelemetryCaches(options: TelemetryCacheInvalidationOptions = {}) {
  const { uid, scope = 'all', dispatchEvent = true } = options

  if (scope === 'all' || scope === 'sync' || scope === 'profile' || scope === 'manual-refresh') {
    // PIP-442: il documento owner condiviso e' stato riscritto (sync/profilo) o l'utente
    // vuole dati freschi: la prossima lettura porta la revisione nuova.
    clearOwnerDocumentCache(uid)
    clearTelemetryProjectionRepositoryCache(uid)
    clearTelemetryGatewayCache(uid)
    clearSessionPagerCache(uid)
    clearSessionLoaderCache(uid)
  }
  if (scope === 'cloud-ready' || scope === 'local-summaries') {
    clearTelemetryGatewayCache(uid)
    clearSessionPagerCache(uid)
    clearSessionLoaderCache(uid)
  }

  // PIP-444: il mirror della sync sopravvive allo scope `sync` (lo pubblica la sync stessa
  // dopo il commit); logout, cambio account e refresh manuale lo svuotano. Chi riscrive i
  // riepiloghi fuori dal piano (manutenzione, rebuild) chiama `invalidateSyncMirror`.
  if (scope === 'all' || scope === 'manual-refresh') {
    invalidateSyncMirror(uid)
  }

  if (scope === 'all' || scope === 'calendar' || scope === 'manual-refresh') {
    clearRaceCalendarCache(uid)
  }

  if (scope === 'all' || scope === 'coach-lessons' || scope === 'manual-refresh') {
    clearCoachLessonsCache(uid)
  }

  if (scope === 'all' || scope === 'coach-directory' || scope === 'profile' || scope === 'manual-refresh') {
    clearCoachDirectoryCache()
  }

  if (scope === 'all' || scope === 'manual-refresh') {
    try {
      useFirebaseAuth().clearCachedUserProfile(uid)
    } catch {
      // The auth composable may be unavailable in isolated tests.
    }
  }

  if (uid && (scope === 'sync' || scope === 'profile')) scheduleRankingUpdate(uid)
  if (dispatchEvent && typeof window !== 'undefined') {
    window.dispatchEvent(new CustomEvent('acc:telemetry-cache-invalidated', {
      detail: { uid: uid || null, scope }
    }))
  }
}
