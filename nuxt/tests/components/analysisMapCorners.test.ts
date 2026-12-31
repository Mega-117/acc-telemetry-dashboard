// @vitest-environment jsdom
// 01/11: corner numbers easier to hit, and the time lost or gained written beside each one (Track Titan).
import { describe, expect, it, vi } from 'vitest'
import { mount } from '@vue/test-utils'
import { setLocale } from '~/i18n'
import AnalysisMap from '~/components/session-detail/analysis/AnalysisMap.vue'
import { normalizeLapTrace } from '~/services/telemetry/lapTraceChart'

vi.mock('~/composables/useTrackEdges', () => ({ useTrackEdges: () => null }))
setLocale('it')

function trace() {
  const n = 120
  return normalizeLapTrace({ schema: 'acc.laptrace.v1', grid_step_m: 2,
    meta: { track: 'Hungaroring', car: 'ferrari_296_gt3', source: 'logger', lap_time_s: 100, complete: true, valid: true, recorded_at: '20261025_175240', extra: { lap_number: 5, session_token: '20261025_175240' } },
    channels: { time_s: Array.from({ length: n }, (_, i) => i), speed_kmh: Array.from({ length: n }, () => 150), brake_pct: Array.from({ length: n }, () => 0), throttle_pct: Array.from({ length: n }, () => 100),
      pos_x: Array.from({ length: n }, (_, i) => Math.cos(i / n * 2 * Math.PI) * 300), pos_z: Array.from({ length: n }, (_, i) => Math.sin(i / n * 2 * Math.PI) * 200) } })!
}
const corners = [
  { number: 1, start: 0.1, apex: 0.15, end: 0.2, minSpeedKmh: 90 },
  { number: 2, start: 0.4, apex: 0.45, end: 0.5, minSpeedKmh: 80 },
  { number: 3, start: 0.7, apex: 0.75, end: 0.8, minSpeedKmh: 70 },
]

describe('AnalysisMap corner numbers', () => {
  it('zooms with two touches and releases both after cancellation', async () => {
    const view=mount(AnalysisMap,{props:{lap:trace(),reference:trace(),corners,cursor:null,zoomControls:true}})
    const svg=view.get('svg.map')
    svg.element.getBoundingClientRect=()=>new DOMRect(0,0,320,240)
    const span=()=>Number(svg.attributes('viewBox').split(' ')[2])
    const touch=(type:string,pointerId:number,clientX:number)=>{
      svg.element.dispatchEvent(new PointerEvent(type,{pointerType:'touch',pointerId,clientX,clientY:120,button:0}))
      return view.vm.$nextTick()
    }
    const initial=span()
    await touch('pointerdown',1,110)
    await touch('pointerdown',2,210)
    await touch('pointermove',2,290)
    expect(span()).toBeLessThan(initial)
    await touch('pointercancel',2,290)
    await touch('pointerup',1,110)
    expect(document.documentElement.classList.contains('map-grabbing')).toBe(false)
    view.unmount()
  })
  it('writes the time beside every corner in thousandths, as the list (loss red, gain green) and keeps a large click area', async () => {
    const view = mount(AnalysisMap, { props: { lap: trace(), reference: trace(), corners, cursor: null, cornerDeltas: { 1: 0.069, 2: -0.031, 3: 0.004 } } })
    const gaps = view.findAll('.map-corner__gap')
    expect(gaps.map(g => [g.text(), g.classes().includes('loss') ? 'loss' : 'gain'])).toEqual([['+0.069', 'loss'], ['−0.031', 'gain'], ['+0.004', 'loss']])
    const hit = view.findAll('.map-corner__hit')
    expect(hit).toHaveLength(3)
    expect(Number(hit[0]!.attributes('r'))).toBeGreaterThan(Number(view.findAll('.map-corner circle:not(.map-corner__hit)')[0]!.attributes('r')))
    await view.findAll('.map-corner')[1]!.trigger('click')
    expect(view.emitted('select')).toEqual([[2]])
    view.unmount()
  })

  it('on a zoomed corner writes neither numbers nor times (they belonged to corners out of sight)', () => {
    const view = mount(AnalysisMap, { props: { lap: trace(), reference: trace(), corners, cursor: null, selected: 2, zoom: true, cornerDeltas: { 1: 0.069, 2: -0.031, 3: 0.004 } } })
    expect(view.findAll('.map-corner')).toHaveLength(0)
    expect(view.findAll('.map-corner__gap')).toHaveLength(0)
    view.unmount()
  })

  it('without times only the numbers', () => {
    const view = mount(AnalysisMap, { props: { lap: trace(), reference: null, corners, cursor: null } })
    expect(view.findAll('.map-corner__gap')).toHaveLength(0)
    expect(view.findAll('.map-corner')).toHaveLength(3)
    view.unmount()
  })
})

describe('AnalysisMap corner times stay inside the map (01/11, Codex)', () => {
  it('every time label lies inside the drawn area, even for a bend on the edge', () => {
    const edge = [{ number: 1, start: 0.2, apex: 0.25, end: 0.3, minSpeedKmh: 90 }, { number: 2, start: 0.7, apex: 0.75, end: 0.8, minSpeedKmh: 80 }]
    const view = mount(AnalysisMap, { props: { lap: trace(), reference: trace(), corners: edge, cursor: null, cornerDeltas: { 1: 0.12, 2: -0.2 } } })
    const [x0, y0, w, h] = view.get('svg.map').attributes('viewBox')!.split(' ').map(Number) as [number, number, number, number]
    for (const label of view.findAll('.map-corner__gap')) {
      const x = Number(label.attributes('x')), y = Number(label.attributes('y'))
      expect(x).toBeGreaterThanOrEqual(x0); expect(x).toBeLessThanOrEqual(x0 + w)
      expect(y).toBeGreaterThanOrEqual(y0); expect(y).toBeLessThanOrEqual(y0 + h)
    }
    view.unmount()
  })
})

describe('AnalysisMap with a reference without coordinates (dev.11)', () => {
  it('draws your lap alone instead of no map, and says nothing about your lap', () => {
    const old = trace()
    delete (old.channels as Record<string, unknown>).pos_x
    delete (old.channels as Record<string, unknown>).pos_z
    const view = mount(AnalysisMap, { props: { lap: trace(), reference: old, corners, cursor: 0.3 } })
    expect(view.find('svg.map').exists()).toBe(true)
    expect(view.find('.map-none').exists()).toBe(false)
    view.unmount()
    // Your lap without coordinates: then the map really is unavailable for this lap.
    const none = mount(AnalysisMap, { props: { lap: old, reference: null, corners, cursor: null } })
    expect(none.find('.map-none').exists()).toBe(true)
    none.unmount()
  })
})

describe('AnalysisMap reference line (Codex 05/11)', () => {
  it('never draws a reference line for a reference without coordinates', () => {
    const old = trace()
    delete (old.channels as Record<string, unknown>).pos_x
    delete (old.channels as Record<string, unknown>).pos_z
    const view = mount(AnalysisMap, { props: { lap: trace(), reference: old, corners, cursor: null, colorMode: 'laps' } })
    expect(view.find('.map-ref').exists()).toBe(false)
    view.unmount()
    const both = mount(AnalysisMap, { props: { lap: trace(), reference: trace(), corners, cursor: null, colorMode: 'laps' } })
    expect(both.find('.map-ref').exists()).toBe(true)
    both.unmount()
  })
})

describe('AnalysisMap worst bend (05/11)', () => {
  it('pulses on the bend that loses the most, none when nothing is lost or when zoomed', () => {
    const view = mount(AnalysisMap, { props: { lap: trace(), reference: trace(), corners, cursor: null, cornerDeltas: { 1: 0.069, 2: -0.031, 3: 0.004 } } })
    expect(view.findAll('[data-testid="map-worst"]')).toHaveLength(1)
    view.unmount()
    const gains = mount(AnalysisMap, { props: { lap: trace(), reference: trace(), corners, cursor: null, cornerDeltas: { 1: -0.05, 2: 0.004 } } })
    expect(gains.find('[data-testid="map-worst"]').exists()).toBe(false)
    gains.unmount()
    const zoomed = mount(AnalysisMap, { props: { lap: trace(), reference: trace(), corners, cursor: null, selected: 1, zoom: true, cornerDeltas: { 1: 0.069 } } })
    expect(zoomed.find('[data-testid="map-worst"]').exists()).toBe(false)
    zoomed.unmount()
  })
})
