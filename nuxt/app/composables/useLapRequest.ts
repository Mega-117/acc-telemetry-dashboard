// The lap asked from the Sessione table to the Telemetria panel (owner 13/12). The panel follows a watch on the
// number: asking the same lap again (after choosing another one in the panel) must still reach it, so the value is
// cleared first and set on the next tick. One place for the ACC/EVO page and the local games' page.
import { nextTick, ref } from 'vue'

export function useLapRequest() {
  const lap = ref<number | null>(null)
  async function request(lapNumber: number | null) {
    lap.value = null
    await nextTick()
    lap.value = lapNumber
  }
  return { lap, request }
}
