// PIP-728 (21/12): when the background refresh rewrote local session summaries (new best rules), the lists computed
// from the old ones are dropped and reload. Wired here so the repository does not import the cache service.
import { LOCAL_SUMMARIES_REWRITTEN } from '~/repositories/telemetryLocalRepository'
import { invalidateTelemetryCaches } from '~/services/cache/telemetryCacheInvalidationService'

export default defineNuxtPlugin(() => {
  window.addEventListener(LOCAL_SUMMARIES_REWRITTEN, (event) => {
    const uid = (event as CustomEvent<{ uid: string | null }>).detail?.uid ?? undefined
    invalidateTelemetryCaches({ uid, scope: 'local-summaries' })
  })
})
