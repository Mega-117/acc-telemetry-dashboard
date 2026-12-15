<script setup lang="ts">
import ReferenceNumber from './ReferenceNumber.vue'
// Owner 14/12 (PIP-801): audio references on the track map - a click on the road places one, a drag moves it along the
// track, a click off the road does nothing. Positions are ACC's lap positions (trackReferenceGeometry.ts); the map is
// drawn as ACC shows it (the track map's own rotation).
import { computed, ref } from 'vue'
import { lapPositionOnRoad, pointAtLap, projectOnLap, type WorldPoint } from '~/services/voice/trackReferenceGeometry'

export interface MapReference { id: string, n: number, position: number, selected?: boolean, muted?: boolean }

const props = withDefaults(defineProps<{
  centre: ReadonlyArray<WorldPoint>
  edges?: { left: ReadonlyArray<WorldPoint>, right: ReadonlyArray<WorldPoint> } | null
  offsetM?: number
  rotationDeg?: number
  references: ReadonlyArray<MapReference>
  /** Screen -> SVG coordinates; the browser's own by default (tests give a plain one: no layout there). */
  clientToSvg?: ((x: number, y: number, svg: SVGSVGElement) => [number, number] | null) | null
}>(), { edges: null, offsetM: 0, rotationDeg: 270, clientToSvg: null })

const emit = defineEmits<{ select: [id: string], add: [position: number], move: [id: string, position: number] }>()

const W = 560, H = 520, PAD = 16
// Without edges a click counts within this distance of the centre line.
const NO_EDGES_HALF_WIDTH_M = 7

function turn(p: WorldPoint, deg: number): WorldPoint {
  const r = (deg * Math.PI) / 180
  return [p[0] * Math.cos(r) - p[1] * Math.sin(r), p[0] * Math.sin(r) + p[1] * Math.cos(r)]
}

const frame = computed(() => {
  const all = [...props.centre, ...(props.edges?.left ?? []), ...(props.edges?.right ?? [])].map(p => turn(p, props.rotationDeg))
  if (!all.length) return null
  const xs = all.map(p => p[0]), ys = all.map(p => p[1])
  const x0 = Math.min(...xs), x1 = Math.max(...xs), y0 = Math.min(...ys), y1 = Math.max(...ys)
  const scale = Math.min((W - 2 * PAD) / Math.max(1, x1 - x0), (H - 2 * PAD) / Math.max(1, y1 - y0))
  const ox = PAD + ((W - 2 * PAD) - (x1 - x0) * scale) / 2, oy = PAD + ((H - 2 * PAD) - (y1 - y0) * scale) / 2
  return { x0, y0, scale, ox, oy }
})

const zoom = ref(1)
const focus = ref<[number, number]>([W / 2, H / 2])
const viewBox = computed(() => {
  // Fit the actual circuit bounds with room for the markers, even on a wide panel.
  const insetX = Math.max(0, (frame.value?.ox ?? PAD) - 32)
  const insetY = Math.max(0, (frame.value?.oy ?? PAD) - 32)
  const w = (W - 2 * insetX) / zoom.value, h = (H - 2 * insetY) / zoom.value
  const x = Math.min(Math.max(focus.value[0] - w / 2, insetX), W - w - insetX)
  const y = Math.min(Math.max(focus.value[1] - h / 2, insetY), H - h - insetY)
  return `${x} ${y} ${w} ${h}`
})

function toScreen(p: WorldPoint): [number, number] {
  const f = frame.value!, q = turn(p, props.rotationDeg)
  return [f.ox + (q[0] - f.x0) * f.scale, f.oy + (q[1] - f.y0) * f.scale]
}
function toWorld(sx: number, sy: number): WorldPoint {
  const f = frame.value!
  return turn([(sx - f.ox) / f.scale + f.x0, (sy - f.oy) / f.scale + f.y0], -props.rotationDeg)
}
function line(points: ReadonlyArray<WorldPoint>, close: boolean) {
  if (!frame.value || !points.length) return ''
  return 'M' + points.map(p => toScreen(p).map(v => v.toFixed(1)).join(',')).join(' L') + (close ? ' Z' : '')
}

const road = computed(() => props.edges ? `${line(props.edges.left, true)} ${line(props.edges.right, true)}` : '')
const centreLine = computed(() => line(props.centre, false))
// (Codex 14/12: the even-odd fill of the two edges has holes on some tracks - Oulton Park, Snetterton: the road is also
// drawn as a band along the centre line, as wide as the road's median width)
const roadWidthPx = computed(() => {
  const f = frame.value, e = props.edges
  if (!f || !e?.left.length || !e.right.length) return 9
  const widths: number[] = []
  for (let i = 0; i < e.left.length; i += Math.max(1, Math.floor(e.left.length / 60))) {
    const l = e.left[i]!
    let d = Infinity
    for (const r of e.right) d = Math.min(d, Math.hypot(r[0] - l[0], r[1] - l[1]))
    widths.push(d)
  }
  widths.sort((a, b) => a - b)
  return Math.max(2, widths[Math.floor(widths.length / 2)]! * f.scale)
})
const dragging = ref<{ id: string, position: number } | null>(null)
const dots = computed(() => props.references.map((ref) => {
  const position = dragging.value?.id === ref.id ? dragging.value.position : ref.position
  const at = pointAtLap(position, props.centre, props.offsetM)
  return at && frame.value ? { ...ref, xy: toScreen(at) } : null
}).filter((d): d is MapReference & { xy: [number, number] } => d !== null))

const svg = ref<SVGSVGElement | null>(null)
function svgPoint(event: PointerEvent | MouseEvent): [number, number] | null {
  const el = svg.value
  if (el && props.clientToSvg) return props.clientToSvg(event.clientX, event.clientY, el)
  const m = el?.getScreenCTM?.()
  if (!el || !m) return null
  const pt = new DOMPoint(event.clientX, event.clientY).matrixTransform(m.inverse())
  return [pt.x, pt.y]
}

function onRoad(world: WorldPoint): number | null {
  if (props.edges) return lapPositionOnRoad(world, props.centre, props.edges, props.offsetM)
  const p = projectOnLap(world, props.centre, props.offsetM)
  return p && p.distance <= NO_EDGES_HALF_WIDTH_M ? p.position : null
}

// (Codex 14/12: the click that ends a drag is swallowed once - and only for a moment, never the next real click)
let swallowClickUntil = 0
function onMapClick(event: MouseEvent) {
  if (performance.now() < swallowClickUntil) { swallowClickUntil = 0; return }
  const s = svgPoint(event)
  if (!s || !frame.value) return
  const position = onRoad(toWorld(s[0], s[1]))
  if (position !== null) emit('add', position)   // off the road: nothing (owner 14/12)
}

let dragMoved = false
// (Sol 14/12: a click with a tremble is not a move - a drag starts past DRAG_START_PX; the point then moves by as much as
// the pointer moved along the track, never jumping under the pointer from where the dot was grabbed)
const DRAG_START_PX = 4
let grab: { client: [number, number], lap: number, from: number } | null = null
function startDrag(event: PointerEvent, ref: MapReference) {
  event.stopPropagation()
  emit('select', ref.id)
  dragging.value = { id: ref.id, position: ref.position }
  dragMoved = false
  const s = svgPoint(event)
  const at = s ? projectOnLap(toWorld(s[0], s[1]), props.centre, props.offsetM, ref.position, 150) : null
  grab = s && at ? { client: [event.clientX, event.clientY], lap: at.position, from: ref.position } : null
  ;(event.target as Element).setPointerCapture?.(event.pointerId)
}
function onDrag(event: PointerEvent) {
  if (!dragging.value || !grab) return
  const s = svgPoint(event)
  if (!s) return
  // (Astra 14/12: real screen pixels, whatever the map's size)
  if (!dragMoved && Math.hypot(event.clientX - grab.client[0], event.clientY - grab.client[1]) < DRAG_START_PX) return
  // along the track, and on the stretch it started on (Codex 14/12: Suzuka's crossing)
  const p = projectOnLap(toWorld(s[0], s[1]), props.centre, props.offsetM, grab.lap, 150)
  if (!p) return
  const delta = ((p.position - grab.lap + 1.5) % 1) - 0.5
  dragging.value = { ...dragging.value, position: (((grab.from + delta) % 1) + 1) % 1 }
  dragMoved = true
}
function endDrag() {
  const d = dragging.value
  dragging.value = null
  if (d && dragMoved) {
    emit('move', d.id, d.position)
    swallowClickUntil = performance.now() + 300
  }
  dragMoved = false
}
function cancelDrag() {        // (Codex 14/12: a cancelled drag saves nothing)
  dragging.value = null
  grab = null
  dragMoved = false
}

function zoomBy(step: number) {
  const sel = dots.value.find(d => d.selected)
  if (sel) focus.value = sel.xy
  zoom.value = Math.min(6, Math.max(1, zoom.value * step))
}
function recentre() {
  zoom.value = 1
  focus.value = [W / 2, H / 2]
}

defineExpose({ toScreen, toWorld })
</script>

<template>
  <div class="track-ref-map">
    <svg ref="svg" :viewBox="viewBox" data-testid="track-ref-map" @click="onMapClick" @pointermove="onDrag" @pointerup="endDrag" @pointercancel="cancelDrag">
      <path v-if="road" class="track-ref-map__band" :d="centreLine" :stroke-width="roadWidthPx" />
      <path v-if="road" class="track-ref-map__road" :d="road" />
      <path class="track-ref-map__centre" :class="{ 'track-ref-map__centre--road': !road }" :d="centreLine" />
      <g v-for="dot in dots" :key="dot.id" class="track-ref-map__dot" :class="{ 'is-selected': dot.selected, muted: dot.muted }"
        :data-ref-id="dot.id" @pointerdown="startDrag($event, dot)" @mousedown.prevent @click.stop>
        <circle :cx="dot.xy[0]" :cy="dot.xy[1]" :r="(dot.selected ? 11 : 9) / zoom" />
        <ReferenceNumber :number="dot.n" :transform="`translate(${dot.xy[0]} ${dot.xy[1]}) scale(${0.68 / zoom})`" />
      </g>
    </svg>
    <div class="track-ref-map__tools">
      <button type="button" aria-label="Zoom avanti" @click="zoomBy(1.5)">＋</button>
      <button type="button" aria-label="Zoom indietro" @click="zoomBy(1 / 1.5)">－</button>
      <button type="button" @click="recentre">Centra</button>
    </div>
    <p class="track-ref-map__hint">
      <span>Clic sull'asfalto: nuovo punto</span><span>Trascina: sposta lungo la pista</span><span>Fuori pista: niente</span>
    </p>
  </div>
</template>

<style scoped>
.track-ref-map svg { display: block; width: 100%; max-width: 100%; aspect-ratio: 560 / 520; background: #101010; cursor: crosshair; touch-action: none; }
.track-ref-map__road { fill: #2b2b2b; fill-rule: evenodd; stroke: #4a4a4a; stroke-width: 1; }
.track-ref-map__band { fill: none; stroke: #2b2b2b; stroke-linejoin: round; stroke-linecap: round; }
.track-ref-map__centre { fill: none; stroke: #3a3a3a; stroke-width: 1; stroke-dasharray: 3 4; }
.track-ref-map__centre--road { stroke: #2b2b2b; stroke-width: 9; stroke-dasharray: none; stroke-linecap: round; }
.track-ref-map__dot { cursor: grab; }
.track-ref-map__dot circle { fill: #1b1b1b; stroke: #ff0024; stroke-width: 2; vector-effect: non-scaling-stroke; }
.track-ref-map__dot { color: #fff; }
.track-ref-map__dot.is-selected circle { fill: #ff0024; stroke: #fff; }
.track-ref-map__tools { display: flex; gap: 6px; margin-top: 8px; }
.track-ref-map__tools button { border: 1px solid #333; background: #181818; color: #ddd; padding: 4px 10px; cursor: pointer; }
.track-ref-map__hint { display: flex; gap: 14px; margin: 8px 0 0; color: #8a8a8a; font-size: 12px; }
</style>
