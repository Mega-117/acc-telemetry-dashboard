// @vitest-environment jsdom
// PIP-801 (Sol 14/12): the map panel never shows the shape of a game/track answered late, after the choice changed.
import { flushPromises, mount } from '@vue/test-utils'
import { afterEach, describe, expect, it, vi } from 'vitest'
import VoiceReferenceMapPanel from '~/components/voice/VoiceReferenceMapPanel.vue'

const square = [[0, 0], [100, 0], [100, 100], [0, 100], [0, 0]]

afterEach(() => { delete (globalThis as any).electronAPI })

describe('voice reference map panel', () => {
  it('a late answer for the previous game is ignored', async () => {
    const answers: Array<(v: unknown) => void> = []
    ;(globalThis as any).electronAPI = {
      hudOverlayGetTrackMap: vi.fn(() => new Promise(r => answers.push(r))),
      hudOverlayGetTrackEdges: vi.fn(async () => null),
    }
    const w = mount(VoiceReferenceMapPanel, { props: { track: 'Spa', game: 'acc', variant: null, references: [], selectedId: null } })
    await w.setProps({ game: 'evo' })                      // the user switches game before ACC answers
    answers[0]!({ status: 'available', points: square, rotationDeg: 0 })   // ACC's late answer
    await flushPromises()
    expect(w.find('[data-testid="track-ref-map"]').exists()).toBe(false)
    answers[1]!({ status: 'available', points: square, rotationDeg: 0 })   // EVO's own answer
    await flushPromises()
    expect(w.find('[data-testid="track-ref-map"]').exists()).toBe(true)
  })
})
