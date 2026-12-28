import { shallowRef } from 'vue'

// No global subscription. Coalesce successive sync batches while the server updates its projection.
export const rankingRevision = shallowRef({ uid: '' })
let timer: ReturnType<typeof setTimeout> | undefined
export function markRankingChanged(uid: string) {
  rankingRevision.value = { uid }
}
export function scheduleRankingUpdate(uid: string) {
  if (import.meta.env.VITE_ACC_RANKING_PROJECTION !== '1') return
  clearTimeout(timer)
  timer = setTimeout(() => {
    markRankingChanged(uid)
    // One bounded retry for cold starts. Only an open ranking performs a read.
    timer = setTimeout(() => markRankingChanged(uid), 19000)
  }, 6000)
}
