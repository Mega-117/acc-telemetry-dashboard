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

// (jsdom has no PointerEvent: mouse events of the same type carry the coordinates)
function fire(el: Element, type: string, x: number, y: number) {
  el.dispatchEvent(new MouseEvent(type, { clientX: x, clientY: y, bubbles: true }))
}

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
    const [dx, dy] = vm.toScreen([-100, 0])
    fire(w.get('[data-ref-id="a"]').element, 'pointerdown', dx, dy); await w.vm.$nextTick()
    expect(w.emitted('select')![0]).toEqual(['a'])
    const [tx, ty] = vm.toScreen([-98, -15])                     // dragged a bit on, beside the track: it follows it
    fire(w.get('[data-testid="track-ref-map"]').element, 'pointermove', tx, ty)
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
    const [dx, dy] = vm.toScreen([-100, 0])
    fire(w.get('[data-ref-id="a"]').element, 'pointerdown', dx, dy)
    const [tx, ty] = vm.toScreen([-98, -15])
    fire(map.element, 'pointermove', tx, ty)
    await map.trigger('pointercancel')
    expect(w.emitted('move')).toBeUndefined()
    fire(w.get('[data-ref-id="a"]').element, 'pointerdown', dx, dy)
    fire(map.element, 'pointermove', tx, ty)
    await map.trigger('pointerup')
    expect(w.emitted('move')).toHaveLength(1)
    await new Promise(r => setTimeout(r, 350))
    const [sx, sy] = vm.toScreen([0, 101])
    await map.trigger('click', { clientX: sx, clientY: sy })
    expect(w.emitted('add')).toHaveLength(1)
  })

  it('a click with a tremble does not move the point; a grab off the dot\'s centre moves it only by the drag (Sol 14/12)', async () => {
    const w = make()
    const vm = w.vm as unknown as { toScreen: (p: readonly [number, number]) => [number, number] }
    const map = w.get('[data-testid="track-ref-map"]')
    const [dx, dy] = vm.toScreen([-100, 0])
    fire(w.get('[data-ref-id="a"]').element, 'pointerdown', dx, dy)
    fire(map.element, 'pointermove', dx + 1, dy + 1)                  // a tremble
    await map.trigger('pointerup')
    expect(w.emitted('move')).toBeUndefined()
    const [ox, oy] = vm.toScreen([-100, -6])                          // grabbed 6 m along from the dot's centre...
    fire(w.get('[data-ref-id="a"]').element, 'pointerdown', ox, oy)
    const [mx, my] = vm.toScreen([-99.9, -16])                        // ...and dragged 10 m on
    fire(map.element, 'pointermove', mx, my)
    await map.trigger('pointerup')
    const moved = (w.emitted('move')![0] as [string, number])[1]
    expect(moved - 0.5).toBeCloseTo(10 / (2 * Math.PI * 100), 2)      // by the drag only, not jumped to the pointer
  })
})

// PIP-807 phase 4 (owner 16/12): a wider band to click, a pointer where a point can go, no point right after the line
describe('easier clicks and the zone after the line', () => {
  it('a click just off the drawn road still adds a point; far off, nothing', async () => {
    const w = make()
    const vm = w.vm as unknown as { toScreen: (p: readonly [number, number]) => [number, number] }
    const [sx, sy] = vm.toScreen([0, 108])                        // 2 m outside the edge
    await w.get('[data-testid="track-ref-map"]').trigger('click', { clientX: sx, clientY: sy })
    expect(w.emitted('add')).toHaveLength(1)
    const [fx, fy] = vm.toScreen([0, 140])
    await w.get('[data-testid="track-ref-map"]').trigger('click', { clientX: fx, clientY: fy })
    expect(w.emitted('add')).toHaveLength(1)
  })
  it('right after the line a point is refused with a notice; before the line it is placed', async () => {
    const w = mount(TrackReferenceMap, { props: { centre, edges, rotationDeg: 0, references: [], clientToSvg: identity, lineZoneM: 60 } })
    const vm = w.vm as unknown as { toScreen: (p: readonly [number, number]) => [number, number] }
    expect(w.find('[data-testid="track-ref-line-zone"]').exists()).toBe(true)
    const after = vm.toScreen([100 * Math.cos(0.3), 100 * Math.sin(0.3)])   // 30 m after the line (lap 628 m)
    await w.get('[data-testid="track-ref-map"]').trigger('click', { clientX: after[0], clientY: after[1] })
    expect(w.emitted('add')).toBeUndefined()
    expect(w.emitted('blocked')).toHaveLength(1)
    expect(w.text()).toContain('Troppo vicino al traguardo')
    const before = vm.toScreen([100 * Math.cos(-0.3), 100 * Math.sin(-0.3)])
    await w.get('[data-testid="track-ref-map"]').trigger('click', { clientX: before[0], clientY: before[1] })
    expect(w.emitted('add')).toHaveLength(1)
  })
  it('a point already inside the zone is named so it can be moved', () => {
    const w = mount(TrackReferenceMap, { props: { centre, edges, rotationDeg: 0, clientToSvg: identity, lineZoneM: 60,
      references: [{ id: 'a', n: 1, position: 0.05 }, { id: 'b', n: 2, position: 0.5 }] } })
    expect(w.get('[data-testid="track-ref-zone-dots"]').text()).toContain('Il punto 1')
  })
})
