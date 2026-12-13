// Owner 13/12: the same lap clicked again in the Sessione table reaches the Telemetria panel again.
import { describe, expect, it } from 'vitest'
import { nextTick, watch } from 'vue'
import { useLapRequest } from '~/composables/useLapRequest'

describe('useLapRequest', () => {
  it('asking the same lap twice is seen twice by a watcher (the panel)', async () => {
    const { lap, request } = useLapRequest()
    const seen: number[] = []
    watch(lap, v => { if (v !== null) seen.push(v) })
    await request(5)
    await nextTick()
    await request(5)
    await nextTick()
    expect(seen).toEqual([5, 5])
  })
})
