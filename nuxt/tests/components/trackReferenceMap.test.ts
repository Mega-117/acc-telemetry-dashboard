// @vitest-environment jsdom
// Owner 14/12 (PIP-801): the audio-reference map - a click on the road places a point, off the road nothing, a drag
// moves a point along the track.
import { mount } from '@vue/test-utils'
import { describe, expect, it } from 'vitest'
import TrackReferenceMap from '~/components/voice/TrackReferenceMap.vue'

// A straight 1000 m along x, 12 m wide; no rotation, so screen x grows with world x.
const centre = Array.from({ length: 101 }, (_, i) => [i * 10, 0] as const)
const edges = { left: centre.map(([x]) => [x, -6] as const), right: centre.map(([x]) => [x, 6] as const) }
const identity = (x: number, y: number) => [x, y] as [number, number]

function make(references = [{ id: 'a', n: 1, position: 0.5 }]) {
  return mount(TrackReferenceMap, { props: { centre, edges, rotationDeg: 0, references, clientToSvg: identity } })
}

describe('track reference map', () => {
  it('a click on the road adds a point at its lap position, off the road nothing', async () => {
    const w = make()
    const vm = w.vm as unknown as { toScreen: (p: readonly [number, number]) => [number, number] }
    const [sx, sy] = vm.toScreen([250, 2])
    await w.get('[data-testid="track-ref-map"]').trigger('click', { clientX: sx, clientY: sy })
    expect((w.emitted('add')![0]![0] as number)).toBeCloseTo(0.25, 2)
    const [gx, gy] = vm.toScreen([250, 60])
    await w.get('[data-testid="track-ref-map"]').trigger('click', { clientX: gx, clientY: gy })
    expect(w.emitted('add')).toHaveLength(1)
  })

  it('a point is drawn where its lap position is, and a drag moves it along the track', async () => {
    const w = make()
    const vm = w.vm as unknown as { toScreen: (p: readonly [number, number]) => [number, number] }
    const circle = w.get('[data-ref-id="a"] circle')
    expect(Number(circle.attributes('cx'))).toBeCloseTo(vm.toScreen([500, 0])[0], 0)
    await w.get('[data-ref-id="a"]').trigger('pointerdown', { pointerId: 1 })
    expect(w.emitted('select')![0]).toEqual(['a'])
    const [tx, ty] = vm.toScreen([700, 30])                       // dragged beside the track: it follows the track
    // (jsdom has no PointerEvent: a mouse event of the same type carries the coordinates)
    w.get('[data-testid="track-ref-map"]').element.dispatchEvent(new MouseEvent('pointermove', { clientX: tx, clientY: ty, bubbles: true }))
    await w.vm.$nextTick()
    await w.get('[data-testid="track-ref-map"]').trigger('pointerup')
    const [id, position] = w.emitted('move')![0] as [string, number]
    expect(id).toBe('a')
    expect(position).toBeCloseTo(0.7, 2)
  })
})
