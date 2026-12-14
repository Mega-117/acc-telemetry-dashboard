// @vitest-environment jsdom
// Owner 14/12 (PIP-801): the audio-reference map - a click on the road places a point, off the road nothing, a drag
// moves a point along the track.
import { mount } from '@vue/test-utils'
import { describe, expect, it } from 'vitest'
import TrackReferenceMap from '~/components/voice/TrackReferenceMap.vue'

// A round track (centre radius 100 m, edges 94/106 m), no rotation.
const ring = (r: number) => Array.from({ length: 721 }, (_, i) => [r * Math.cos(i * Math.PI / 360), r * Math.sin(i * Math.PI / 360)] as const)
const centre = ring(100)
const edges = { left: ring(106).slice(0, -1), right: ring(94).slice(0, -1) }
const identity = (x: number, y: number) => [x, y] as [number, number]

function make(references = [{ id: 'a', n: 1, position: 0.5 }]) {
  return mount(TrackReferenceMap, { props: { centre, edges, rotationDeg: 0, references, clientToSvg: identity } })
}

describe('track reference map', () => {
  it('a click on the road adds a point at its lap position, off the road nothing', async () => {
    const w = make()
    const vm = w.vm as unknown as { toScreen: (p: readonly [number, number]) => [number, number] }
    const [sx, sy] = vm.toScreen([0, 101])
    await w.get('[data-testid="track-ref-map"]').trigger('click', { clientX: sx, clientY: sy })
    expect((w.emitted('add')![0]![0] as number)).toBeCloseTo(0.25, 2)
    const [gx, gy] = vm.toScreen([0, 60])
    await w.get('[data-testid="track-ref-map"]').trigger('click', { clientX: gx, clientY: gy })
    expect(w.emitted('add')).toHaveLength(1)
  })

  it('a point is drawn where its lap position is, and a drag moves it along the track', async () => {
    const w = make()
    const vm = w.vm as unknown as { toScreen: (p: readonly [number, number]) => [number, number] }
    const circle = w.get('[data-ref-id="a"] circle')
    expect(Number(circle.attributes('cx'))).toBeCloseTo(vm.toScreen([-100, 0])[0], 0)
    await w.get('[data-ref-id="a"]').trigger('pointerdown', { pointerId: 1 })
    expect(w.emitted('select')![0]).toEqual(['a'])
    const [tx, ty] = vm.toScreen([-98, -15])                     // dragged a bit on, beside the track: it follows it
    // (jsdom has no PointerEvent: a mouse event of the same type carries the coordinates)
    w.get('[data-testid="track-ref-map"]').element.dispatchEvent(new MouseEvent('pointermove', { clientX: tx, clientY: ty, bubbles: true }))
    await w.vm.$nextTick()
    await w.get('[data-testid="track-ref-map"]').trigger('pointerup')
    const [id, position] = w.emitted('move')![0] as [string, number]
    expect(id).toBe('a')
    expect(position).toBeCloseTo(0.5 + Math.atan2(15, 98) / (2 * Math.PI), 2)
  })

  it('a cancelled drag saves nothing, and after a drag the next click on the road still adds a point', async () => {
    const w = make()
    const vm = w.vm as unknown as { toScreen: (p: readonly [number, number]) => [number, number] }
    const map = w.get('[data-testid="track-ref-map"]')
    await w.get('[data-ref-id="a"]').trigger('pointerdown', { pointerId: 1 })
    const [tx, ty] = vm.toScreen([-98, -15])
    map.element.dispatchEvent(new MouseEvent('pointermove', { clientX: tx, clientY: ty, bubbles: true }))
    await map.trigger('pointercancel')
    expect(w.emitted('move')).toBeUndefined()
    await w.get('[data-ref-id="a"]').trigger('pointerdown', { pointerId: 1 })
    map.element.dispatchEvent(new MouseEvent('pointermove', { clientX: tx, clientY: ty, bubbles: true }))
    await map.trigger('pointerup')
    expect(w.emitted('move')).toHaveLength(1)
    await new Promise(r => setTimeout(r, 350))
    const [sx, sy] = vm.toScreen([0, 101])
    await map.trigger('click', { clientX: sx, clientY: sy })
    expect(w.emitted('add')).toHaveLength(1)
  })
})
