<script setup lang="ts">
import ReferenceNumber from './ReferenceNumber.vue'
// Owner 14/12 (PIP-801): audio references on the track map - a click on the road places one, a drag moves it along the
// track, a click off the road does nothing. Positions are ACC's lap positions (trackReferenceGeometry.ts); the map is
// drawn as ACC shows it (the track map's own rotation).
import { computed, ref } from 'vue'
import { useI18n } from '~/i18n'
import { lapPositionOnRoad, pointAtLap, projectOnLap, type WorldPoint } from '~/services/voice/trackReferenceGeometry'

export interface MapReference { id: string, n: number, position: number, selected?: boolean, muted?: boolean }

const { t } = useI18n()
const props = withDefaults(defineProps<{
  centre: ReadonlyArray<WorldPoint>
  edges?: { left: ReadonlyArray<WorldPoint>, right: ReadonlyArray<WorldPoint> } | null
  offsetM?: number
  rotationDeg?: number
  references: ReadonlyArray<MapReference>
  /** Screen -> SVG coordinates; the browser's own by default (tests give a plain one: no layout there). */
  clientToSvg?: ((x: number, y: number, svg: SVGSVGElement) => [number, number] | null) | null
  /** PIP-807 phase 4 (owner 16/12): metres after the finish line where no reference may be placed - one there would
   * be said over the lap time; placed before the line it is said, then the line, then the lap time. 0 = none. */
  lineZoneM?: number
  /** Only to look at (window "Novità", owner 22/12): the same drawing, without tools, clicks or drags. */
  viewOnly?: boolean
  /** With `viewOnly`: empty room on each side of the circuit, for what the slot draws there. */
  sideRoom?: number
}>(), { edges: null, offsetM: 0, rotationDeg: 270, clientToSvg: null, lineZoneM: 0, viewOnly: false, sideRoom: 0 })

const emit = defineEmits<{ select: [id: string], add: [position: number], move: [id: string, position: number], blocked: [] }>()

const W = 560, H = 520, PAD = 16
// Without edges a click counts within this distance of the centre line.
const NO_EDGES_HALF_WIDTH_M = 7
// PIP-807 phase 4 (owner 16/12): the road is thin on the map - a click this many screen pixels off it still counts
const HIT_EXTRA_PX = 12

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
  if (props.viewOnly) return `${insetX - props.sideRoom} ${insetY} ${W - 2 * insetX + 2 * props.sideRoom} ${H - 2 * insetY}`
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

/** Where a lap position is on the drawing. */
function at(position: number): [number, number] | null {
  const p = pointAtLap(position, props.centre, props.offsetM)
  return p && frame.value ? toScreen(p) : null
}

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
  const exact = props.edges ? lapPositionOnRoad(world, props.centre, props.edges, props.offsetM) : null
  if (exact !== null) return exact
  const p = projectOnLap(world, props.centre, props.offsetM)
  if (!p || !frame.value) return null
  // a wider invisible band around the road: half its drawn width plus HIT_EXTRA_PX on screen
  const halfM = props.edges ? roadWidthPx.value / frame.value.scale / 2 : NO_EDGES_HALF_WIDTH_M
  return p.distance <= halfM + HIT_EXTRA_PX / (frame.value.scale * zoom.value) ? p.position : null
}

const lapLengthM = computed(() => {
  let total = 0
  const c = props.centre
  for (let i = 1; i < c.length; i++) total += Math.hypot(c[i]![0] - c[i - 1]![0], c[i]![1] - c[i - 1]![1])
  return total
})
/** The zone after the line as a lap fraction (0 = none). */
const lineZone = computed(() => (props.lineZoneM > 0 && lapLengthM.value > 0 ? Math.min(0.2, props.lineZoneM / lapLengthM.value) : 0))
const inLineZone = (position: number) => lineZone.value > 0 && position >= 0 && position < lineZone.value
const lineZonePath = computed(() => {
  if (!lineZone.value || !frame.value) return ''
  const pts: WorldPoint[] = []
  for (let i = 0; i <= 24; i++) {
    const at = pointAtLap((lineZone.value * i) / 24, props.centre, props.offsetM)
    if (at) pts.push(at)
  }
  return line(pts, false)
})
const hover = ref<'road' | 'blocked' | 'off'>('off')
/** Points already placed inside the zone (before the rule): said before the line automatically until moved. */
const dotsInZone = computed(() => props.references.filter(r => inLineZone(r.position)).map(r => r.n))
const zoneNotice = ref(false)
let zoneNoticeTimer: ReturnType<typeof setTimeout> | undefined

// (Codex 14/12: the click that ends a drag is swallowed once - and only for a moment, never the next real click)
let swallowClickUntil = 0
function onMapClick(event: MouseEvent) {
  if (performance.now() < swallowClickUntil) { swallowClickUntil = 0; return }
  const s = svgPoint(event)
  if (!s || !frame.value) return
  const position = onRoad(toWorld(s[0], s[1]))
  if (position === null) return                   // off the road: nothing (owner 14/12)
  if (inLineZone(position)) {                     // PIP-807 phase 4: right after the line - place it before the line
    emit('blocked')
    zoneNotice.value = true
    clearTimeout(zoneNoticeTimer)
    zoneNoticeTimer = setTimeout(() => { zoneNotice.value = false }, 3500)
    return
  }
  emit('add', position)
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
function onPointerMove(event: PointerEvent) {
  if (dragging.value) return onDrag(event)
  const s = svgPoint(event)
  const position = s && frame.value ? onRoad(toWorld(s[0], s[1])) : null
  hover.value = position === null ? 'off' : inLineZone(position) ? 'blocked' : 'road'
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
  const next = (((grab.from + delta) % 1) + 1) % 1
  // a dragged point never ends inside the zone after the line: it stops at its edge (or before the line)
  dragging.value = { ...dragging.value, position: inLineZone(next) ? (next < lineZone.value / 2 ? 0.999 : lineZone.value) : next }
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
  <div class="track-ref-map" :class="{ 'is-view-only': viewOnly }">
    <svg ref="svg" :viewBox="viewBox" data-testid="track-ref-map" :class="`is-${hover}`" @click="onMapClick" @pointermove="onPointerMove"
      @pointerleave="hover = 'off'" @pointerup="endDrag" @pointercancel="cancelDrag">
      <path v-if="road" class="track-ref-map__band" :d="centreLine" :stroke-width="roadWidthPx" />
      <path v-if="road" class="track-ref-map__road" :d="road" />
      <path class="track-ref-map__centre" :class="{ 'track-ref-map__centre--road': !road }" :d="centreLine" />
      <path v-if="lineZonePath" class="track-ref-map__line-zone" data-testid="track-ref-line-zone" :d="lineZonePath"
        :stroke-width="Math.max(4, roadWidthPx)" />
      <g v-for="dot in dots" :key="dot.id" class="track-ref-map__dot" :class="{ 'is-selected': dot.selected, muted: dot.muted }"
        :data-ref-id="dot.id" @pointerdown="startDrag($event, dot)" @mousedown.prevent @click.stop>
        <circle :cx="dot.xy[0]" :cy="dot.xy[1]" :r="(dot.selected ? 11 : 9) / zoom" />
        <ReferenceNumber :number="dot.n" :transform="`translate(${dot.xy[0]} ${dot.xy[1]}) scale(${0.68 / zoom})`" />
      </g>
      <slot :at="at" />
    </svg>
    <template v-if="!viewOnly">
    <div class="track-ref-map__tools">
      <button type="button" :aria-label="t('refsEditor.map.zoomIn')" @click="zoomBy(1.5)">＋</button>
      <button type="button" :aria-label="t('refsEditor.map.zoomOut')" @click="zoomBy(1 / 1.5)">－</button>
      <button type="button" @click="recentre">{{ t('refsEditor.map.centre') }}</button>
    </div>
    <p v-if="zoneNotice" class="track-ref-map__zone-notice" role="status">{{ t('refsEditor.map.tooClose') }}</p>
    <p v-else-if="dotsInZone.length" class="track-ref-map__zone-notice" role="status" data-testid="track-ref-zone-dots">
      {{ t(dotsInZone.length === 1 ? 'refsEditor.map.dotClose' : 'refsEditor.map.dotsClose', { n: dotsInZone.join(', ') }) }}
    </p>
    <p class="track-ref-map__hint">
      <span>{{ t('refsEditor.map.hintAdd') }}</span><span>{{ t('refsEditor.map.hintDrag') }}</span><span>{{ t('refsEditor.map.hintOff') }}</span>
    </p>
    </template>
  </div>
</template>

<style scoped>
.track-ref-map svg { display: block; width: 100%; max-width: 100%; aspect-ratio: 560 / 520; background: #101010; cursor: default; touch-action: none; }
.track-ref-map.is-view-only svg { aspect-ratio: auto; pointer-events: none; }
.track-ref-map svg.is-road { cursor: pointer; }
.track-ref-map svg.is-blocked { cursor: not-allowed; }
.track-ref-map__line-zone { fill: none; stroke: #ff002433; stroke-linecap: butt; pointer-events: none; }
.track-ref-map__zone-notice { margin: 6px 0 0; color: #ffb3bd; font-size: 12px; }
.track-ref-map__road { fill: #2b2b2b; fill-rule: evenodd; stroke: #4a4a4a; stroke-width: 1; }
.track-ref-map__band { fill: none; stroke: #2b2b2b; stroke-linejoin: round; stroke-linecap: round; }
.track-ref-map__centre { fill: none; stroke: #3a3a3a; stroke-width: 1; stroke-dasharray: 3 4; }
.track-ref-map__centre--road { stroke: #2b2b2b; stroke-width: 9; stroke-dasharray: none; stroke-linecap: round; }
.track-ref-map__dot { cursor: grab; }
.track-ref-map__dot circle { fill: #1b1b1b; stroke: #ff0024; stroke-width: 2; vector-effect: non-scaling-stroke; }
.track-ref-map__dot { color: var(--rc-ink); }
.track-ref-map__dot.is-selected circle { fill: #ff0024; stroke: #fff; }
.track-ref-map__tools { display: flex; gap: 6px; margin-top: 8px; }
.track-ref-map__tools button { border: 1px solid #333; background: #181818; color: var(--rc-ink-soft); padding: 4px 10px; cursor: pointer; }
.track-ref-map__hint { display: flex; gap: 14px; margin: 8px 0 0; color: #8a8a8a; font-size: 12px; }
</style>
