// Owner 11/12 (live, Monza): Ctrl+K opened as the grid appears - the Suite takes ~2 s to get the first live data, and
// "Nessuna proposta: serve ACC in pista" showed meanwhile. The empty Box screen is loading for the first 3 s after
// opening, and while ACC is in a session with no Box answer at all - at most 15 s (Codex round 2: a tracker that never
// answers must not spin for ever). On track in practice the tracker answers "nothing" on purpose: that is final.
import { computed, onBeforeUnmount, ref } from 'vue'

export const OPENING_GRACE_MS = 3_000
export const READING_GAME_MAX_MS = 15_000

export function useBoxLoadingGame(source: () => { gameLive?: boolean, engineer: unknown }) {
  const opening = ref(true)
  const over = ref(false)
  const timers = [
    setTimeout(() => { opening.value = false }, OPENING_GRACE_MS),
    setTimeout(() => { over.value = true }, READING_GAME_MAX_MS),
  ]
  onBeforeUnmount(() => timers.forEach(clearTimeout))
  return computed(() => {
    const s = source()
    return (!!s.gameLive && !s.engineer && !over.value) || opening.value
  })
}
