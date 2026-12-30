<script setup lang="ts">
// PIP-618: stacked channel charts on the lap distance, one shared cursor (MoTeC,
// Garage 61, Track Titan). You: blue line and filled dot. Reference: amber line
// and hollow dot. The delta row is red where you lose and green where you gain.
import { computed, ref, useId } from 'vue'
import { channelAt, formatDelta, type Corner } from '~/services/telemetry/lapAnalysis'
import type { LapTraceView } from '~/services/telemetry/lapTraceChart'
import { useI18n } from '~/i18n'
// `tr`: the template already uses `t` for the axis ticks.
const { t: tr } = useI18n()

export interface ChartChannel { name: string, color?: string, label?: string, scale?: number }
export interface ChartRow {
  key: string
  title: string
  unit?: string
  /** One channel per line; several lines (gas and brake, two tyres) can share a row. */
  channels: ChartChannel[]
  delta?: boolean
  height?: number
  digits?: number
  min?: number
  max?: number
  /** PIP-635: a fixed note after the title (the time in the stretch you look at), red or green. */
  note?: string
  noteTone?: 'loss' | 'gain' | null
}

const props = withDefaults(defineProps<{
  lap: LapTraceView
  reference: LapTraceView | null
  rows: ChartRow[]
  range?: [number, number]
  cursor: number | null
  /** Reference dot position: the same point, or where it was at the same time. */
  refCursor?: number | null
  /** Corner bands with their number along the lap (Tracce). */
  corners?: Corner[]
  /** PIP-635: what goes before the distance under the cursor (the corner, "C6"). */
  cursorTag?: string | null
  /** The km labels under the last chart (false: the delta above shows the one scale). The cursor tag always shows. */
  distances?: boolean
  /** Same height for every row (Tracce). */
  rowHeight?: number | null
  /** Garage 61 zoom: drag to zoom a stretch, wheel in and out, double click for the lap. */
  zoomable?: boolean
  /** 01/11 (the focus zone of Track Titan): the stretch to look at, highlighted at the same place on every chart. */
  focus?: [number, number] | null
}>(), { range: () => [0, 1], refCursor: null, corners: () => [], cursorTag: null, distances: true, rowHeight: null, zoomable: false, focus: null })
const emit = defineEmits<{ hover: [fraction: number | null], select: [corner: number], zoom: [range: [number, number] | null] }>()

const uid = useId()
const WIDTH = 1000
const SAMPLES = 500
// One colour per lap: you sky blue, the reference amber. Blue/orange stays readable on
// dark and for colour-blind drivers, and never clashes with green/red gain and loss.
const LAP = '#38bdf8'
const REF = '#fbbf24'
const at = computed(() => {
  const [start, end] = props.range
  return Array.from({ length: SAMPLES }, (_, i) => start + (end - start) * i / (SAMPLES - 1))
})
const xOf = (fraction: number) => ((fraction - props.range[0]) / Math.max(props.range[1] - props.range[0], 1e-9)) * WIDTH
// The focus band, clipped to the shown range; nothing when it is outside it.
function band(f: [number, number] | null) {
  if (!f) return null
  const a = Math.max(f[0], props.range[0]), b = Math.min(f[1], props.range[1])
  return b > a ? { x: xOf(a), width: Math.max(xOf(b) - xOf(a), 2) } : null
}
const focusBand = computed(() => band(props.focus))
const inRange = (fraction: number | null): fraction is number => fraction !== null && fraction >= props.range[0] && fraction <= props.range[1]
const valueAt = (trace: LapTraceView, channel: ChartChannel, fraction: number) => {
  const v = channelAt(trace, channel.name, fraction)
  return v === null ? null : v * (channel.scale ?? 1)
}
/** Round axis steps: 1, 2 or 5 × 10^n, about `count` of them across the range. */
function niceStep(min: number, max: number, count: number) {
  const raw = Math.max(max - min, 1e-9) / count
  const power = 10 ** Math.floor(Math.log10(raw))
  const unit = raw / power
  return (unit <= 1 ? 1 : unit <= 2 ? 2 : unit <= 5 ? 5 : 10) * power
}
function niceTicks(min: number, max: number, count: number) {
  const step = niceStep(min, max, count)
  const out: number[] = []
  for (let v = Math.ceil(min / step) * step; v <= max + step * 1e-6; v += step) out.push(Math.abs(v) < step * 1e-6 ? 0 : v)
  return out
}
function stepDigits(min: number, max: number, count: number, fallback: number) {
  const step = niceStep(min, max, count)
  return step >= 1 ? 0 : Math.max(fallback, Math.ceil(-Math.log10(step)))
}
const deltaAt = (fraction: number) => props.reference ? (channelAt(props.lap, 'time_s', fraction) ?? 0) - (channelAt(props.reference, 'time_s', fraction) ?? 0) : 0

const charts = computed(() => props.rows.map(row => {
  const height = props.rowHeight ?? row.height ?? 90
  // Delta relative to the start of the range: a zoomed corner shows its own loss.
  const origin = row.delta ? deltaAt(props.range[0]) : 0
  const lapSeries = row.channels.map(c => at.value.map(f => valueAt(props.lap, c, f)))
  const refSeries = props.reference ? row.channels.map(c => at.value.map(f => valueAt(props.reference!, c, f))) : []
  const delta = row.delta ? at.value.map(f => deltaAt(f) - origin) : []
  const values = (row.delta ? delta : [...lapSeries.flat(), ...refSeries.flat()]).filter((v): v is number => v !== null)
  let min = row.min ?? Math.min(...values), max = row.max ?? Math.max(...values)
  if (!Number.isFinite(min) || !Number.isFinite(max)) { min = 0; max = 1 }
  if (row.delta) { const m = Math.max(Math.abs(min), Math.abs(max), 0.05); min = -m; max = m }
  const pad = (max - min) * 0.08 || 1
  const y = (v: number) => height - 4 - ((v - (min - pad)) / (max - min + 2 * pad)) * (height - 8)
  const line = (list: (number | null)[]) => list.map((v, i) => v === null ? '' : `${(i / (SAMPLES - 1) * WIDTH).toFixed(1)},${y(v).toFixed(1)}`).filter(Boolean).join(' ')
  // One colour per lap in every chart.
  // PIP-635: the delta line itself is red where you lose and green where you gain (two clipped copies below).
  const lines = row.delta
    ? []
    : row.channels.flatMap((_, i) => [
      ...(props.reference ? [{ points: line(refSeries[i]!), color: REF, ref: true }] : []),
      { points: line(lapSeries[i]!), color: LAP, ref: false },
    ])
  // Graduated axis as Garage 61: round steps (0-20-40…100 for pedals) with a guide line each.
  const digits = row.delta ? 2 : (row.digits ?? 0)
  const tickCount = height < 55 ? 2 : row.delta ? 4 : height >= 120 ? 5 : 3
  // A short plot still needs two scale labels, especially 0 and 100 for pedals.
  const scale = height < 55 && max > min ? [min, max] : niceTicks(min, max, tickCount)
  const ticks = scale.map(value => ({
    y: y(value),
    label: `${row.delta && value > 0 ? '+' : ''}${value.toFixed(row.delta ? 2 : stepDigits(min, max, tickCount, digits))}`,
  })).filter((tick,index,all) => {
    if (!index) return true
    const spacing = Math.abs(all[1]!.y - all[0]!.y)
    return spacing > 0 && index % Math.ceil(13 / spacing) === 0
  })
  return { row, height, lines, deltaLine: row.delta ? line(delta) : '', zero: row.delta ? y(0) : null, origin, y, ticks }
}))

// Dots at the cursor, apart from the lines: moving the mouse never resamples the traces.
// Yours on your line, the reference's on its line at its own position.
const dots = computed(() => charts.value.map(chart => {
  const list: { x: number, y: number, color: string, ref: boolean }[] = []
  if (!chart.row.delta) {
    chart.row.channels.forEach(c => {
      if (inRange(props.cursor)) { const v = valueAt(props.lap, c, props.cursor); if (v !== null) list.push({ x: xOf(props.cursor), y: chart.y(v), color: LAP, ref: false }) }
      const refAt = props.refCursor ?? props.cursor
      if (props.reference && inRange(refAt)) { const v = valueAt(props.reference, c, refAt); if (v !== null) list.push({ x: xOf(refAt), y: chart.y(v), color: REF, ref: true }) }
    })
  } else if (inRange(props.cursor)) {
    const d = deltaAt(props.cursor) - chart.origin
    list.push({ x: xOf(props.cursor), y: chart.y(d), color: d > 0 ? '#ff5a6e' : d < 0 ? '#3ddc5a' : '#e6e6ea', ref: false })
  }
  return list
}))

const bands = computed(() => props.corners
  .filter(c => c.end >= props.range[0] && c.start <= props.range[1])
  .map(c => ({ number: c.number, x: xOf(Math.max(c.start, props.range[0])), width: xOf(Math.min(c.end, props.range[1])) - xOf(Math.max(c.start, props.range[0])), apex: xOf(c.apex) })))

// Track Titan header per chart: the values at the cursor, you and the reference, and the difference.
const headerValues = computed(() => charts.value.map(chart => {
  const f = props.cursor
  if (!inRange(f)) return null
  // The delta box takes the line's colour: red when you lose, green when you gain.
  if (chart.row.delta) { const d = deltaAt(f) - chart.origin; return props.reference ? { lap: `${formatDelta(d)} s`, ref: null, tone: d > 0 ? 'loss' : d < 0 ? 'gain' : null, width: 8 } : null }
  const c = chart.row.channels[0]
  if (!c) return null
  const digits = chart.row.digits ?? 0
  const unit = chart.row.unit ? ` ${chart.row.unit}` : ''
  const lap = valueAt(props.lap, c, f)
  const ref = props.reference ? valueAt(props.reference, c, props.refCursor ?? f) : null
  // 06/11 (user): no Δ readout - Tu and Rif. side by side already show it, and the delta chart above.
  return {
    lap: `${lap === null ? '--' : lap.toFixed(digits)}${unit}`,
    ref: props.reference ? `${ref === null ? '--' : ref.toFixed(digits)}${unit}` : null,
    // 05/11 (user): room for three digits (plus decimals and unit) whatever the value, so the numbers never move.
    width: 3 + (digits ? digits + 1 : 0) + unit.length,
  }
}))
const km = (fraction: number) => {
  const metres = fraction * props.lap.lengthM
  return metres >= 1000 ? `${(metres / 1000).toFixed(1)} km` : `${Math.round(metres)} m`
}
// 06/11 (user): the cursor tag always in metres ("1312 m", not "1.3 km"): the exact point on every chart.
const metresAt = (fraction: number) => `${Math.round(fraction * props.lap.lengthM)} m`
// Distance axis: round steps in metres along the shown range, with a faint vertical line each.
const xTicks = computed(() => {
  const [r0, r1] = props.range
  const length = Math.max(props.lap.lengthM, 1)
  const from = r0 * length, to = r1 * length
  const step = niceStep(from, to, 6)
  const ticks: { x: number, label: string }[] = []
  for (let m = Math.ceil(from / step) * step; m <= to + 1e-6; m += step) ticks.push({ x: xOf(m / length), label: km(m / length) })
  return ticks
})


function fractionOf(event: PointerEvent | WheelEvent | MouseEvent) {
  const rect = (event.currentTarget as SVGElement).getBoundingClientRect()
  const ratio = Math.min(Math.max((event.clientX - rect.left) / rect.width, 0), 1)
  return props.range[0] + (props.range[1] - props.range[0]) * ratio
}
// Zoom: Ctrl + wheel around the pointer, double click for the whole lap. 20 m is the smallest stretch.
// 02/11 (user): no drag across a stretch to zoom any more.
const minSpan = computed(() => 20 / Math.max(props.lap.lengthM, 1))
function zoomTo(start: number, end: number) {
  const span = Math.max(end - start, minSpan.value)
  const s = Math.min(Math.max(start, 0), 1 - span)
  emit('zoom', s <= 0 && span >= 1 ? null : [Math.max(s, 0), Math.min(s + span, 1)])
}
function onMove(event: PointerEvent) { emit('hover', fractionOf(event)) }
function onWheel(event: WheelEvent) {
  // Plain wheel scrolls the page; Ctrl + wheel zooms (as Google Maps), never both.
  if (!props.zoomable || !event.ctrlKey) return
  event.preventDefault()
  const f = fractionOf(event)
  const [start, end] = props.range
  const factor = event.deltaY > 0 ? 1.25 : 0.8
  const span = Math.min((end - start) * factor, 1)
  // Keep the point under the pointer where it is.
  const ratio = (f - start) / Math.max(end - start, 1e-9)
  zoomTo(f - span * ratio, f - span * ratio + span)
}
function onDouble() {
  if (props.zoomable) emit('zoom', null)
}
</script>

<template>
  <div class="charts">
    <svg v-if="bands.length" class="bands" :viewBox="`0 0 ${WIDTH} 18`" preserveAspectRatio="none">
      <g v-for="b in bands" :key="b.number" class="band" @click="emit('select', b.number)">
        <rect :x="b.x" y="0" :width="Math.max(b.width, 1)" height="18" />
        <text :x="b.apex" y="13">{{ b.number }}</text>
      </g>
    </svg>
    <!-- Garage 61 layout per chart: graduated Y axis on the left, distance below,
         channel name bottom right, value box at the cursor. -->
    <div v-for="(chart, index) in charts" :key="chart.row.key" class="chart">
      <!-- Track Titan header: the channel name, readable, and the values at the cursor. -->
      <div class="chart-head">
        <span class="chart-title">{{ chart.row.title }}<small v-if="chart.row.unit" class="chart-unit">({{ chart.row.unit }})</small></span>
        <span v-if="headerValues[index]" class="chart-values" :style="{ '--w': `${headerValues[index]!.width}ch` }">
          <span class="v" :class="'tone' in headerValues[index]! && headerValues[index]!.tone ? `v--${headerValues[index]!.tone}` : 'v--lap'">{{ tr('telemetry.you') }} <b>{{ headerValues[index]!.lap }}</b></span>
          <span v-if="headerValues[index]!.ref" class="v v--ref">{{ tr('telemetry.refShort') }} <b>{{ headerValues[index]!.ref }}</b></span>
        </span>
        <!-- 06/11 (user): the gap of the open stretch at the right end of the header (as Track Titan's "Diff"), out of the
             line name + values. -->
        <em v-if="chart.row.note" class="chart-note" :class="chart.row.noteTone ? `chart-note--${chart.row.noteTone}` : null">{{ chart.row.note }}<span v-if="chart.row.unit">&nbsp;{{ chart.row.unit }}</span></em>
      </div>
      <div class="chart-yaxis" :style="{ height: `${chart.height}px` }">
        <span v-for="(t, i) in chart.ticks" :key="i" :style="{ top: `${t.y}px` }">{{ t.label }}</span>
      </div>
      <div class="chart-plot" :style="{ height: `${chart.height}px` }">
        <svg :viewBox="`0 0 ${WIDTH} ${chart.height}`" preserveAspectRatio="none" :style="{ height: `${chart.height}px` }" @pointermove="onMove" @pointerleave="emit('hover', null)" @wheel="onWheel" @dblclick="onDouble">
          <rect v-for="b in bands" :key="b.number" :x="b.x" y="0" :width="Math.max(b.width, 1)" :height="chart.height" class="chart-band" />
          <rect v-if="focusBand" :x="focusBand.x" y="0" :width="focusBand.width" :height="chart.height" class="chart-focus" />
          <line v-for="(t, i) in chart.ticks" :key="`g${i}`" x1="0" :x2="WIDTH" :y1="t.y" :y2="t.y" class="chart-grid" />
          <line v-for="(t, i) in xTicks" :key="`x${i}`" :x1="t.x" :x2="t.x" y1="0" :y2="chart.height" class="chart-grid chart-grid--x" />
          <defs v-if="chart.row.delta">
            <linearGradient :id="'gain-'+uid+'-'+chart.row.key" x1="0" x2="0" y1="0" y2="1">
              <stop offset="0" stop-color="var(--trace-gain,var(--rc-success))" stop-opacity=".16"/>
              <stop offset="1" stop-color="var(--trace-gain,var(--rc-success))" stop-opacity="0"/>
            </linearGradient>
            <linearGradient :id="'fade-'+uid+'-'+chart.row.key" x1="0" x2="0" y1="0" y2="1">
              <stop offset="0" stop-color="var(--trace-loss,var(--rc-red))" stop-opacity=".18"/>
              <stop offset="1" stop-color="var(--trace-loss,var(--rc-red))" stop-opacity="0"/>
            </linearGradient>
            <clipPath :id="`above-${uid}-${chart.row.key}`"><rect x="0" y="0" :width="WIDTH" :height="chart.zero!" /></clipPath>
            <clipPath :id="`below-${uid}-${chart.row.key}`"><rect x="0" :y="chart.zero!" :width="WIDTH" :height="chart.height" /></clipPath>
          </defs>
          <template v-if="chart.row.delta">
            <polygon v-for="tone in ['above','below']" :key="tone" :points="'0,'+chart.zero+' '+chart.deltaLine+' '+WIDTH+','+chart.zero" :clip-path="'url(#'+tone+'-'+uid+'-'+chart.row.key+')'" :fill="'url(#'+(tone==='above'?'fade':'gain')+'-'+uid+'-'+chart.row.key+')'"/>
            <!-- Above zero you are behind (red), below you are ahead (green). -->
            <polyline :points="chart.deltaLine" stroke="var(--trace-loss, var(--rc-red))" class="chart-line" :clip-path="`url(#above-${uid}-${chart.row.key})`" />
            <polyline :points="chart.deltaLine" stroke="var(--trace-gain, var(--rc-success))" class="chart-line" :clip-path="`url(#below-${uid}-${chart.row.key})`" />
            <line x1="0" :x2="WIDTH" :y1="chart.zero!" :y2="chart.zero!" class="chart-zero" />
          </template>
          <polyline v-for="(line, i) in chart.lines" :key="i" :points="line.points" :stroke="line.color" :class="['chart-line', { 'chart-line--ref': line.ref }]" />
          <line v-if="inRange(cursor)" :x1="xOf(cursor!)" :x2="xOf(cursor!)" y1="0" :y2="chart.height" class="chart-cursor" />
        </svg>
        <!-- Dots in an overlay without aspect distortion: round whatever the chart width. -->
        <i v-for="(d, i) in dots[index]" :key="i" class="chart-dot" :class="{ ref: d.ref }" :style="{ left: `${d.x / WIDTH * 100}%`, top: `${d.y}px`, '--c': d.color }" />
      </div>
      <div class="chart-xaxis">
        <!-- 06/11 (user): the distances only once (under the last chart, or only on the delta above when it is there); the
             others keep the row (same heights) for the cursor tag, our strong point. -->
        <span v-for="(t, i) in distances && index === charts.length - 1 ? xTicks : []" :key="i" class="chart-xtick" :style="{ left: `${t.x / WIDTH * 100}%`, '--p': `${t.x / WIDTH * 100}%` }">{{ t.label }}</span>
        <span v-if="inRange(cursor)" class="chart-xcursor" :style="{ left: `${xOf(cursor!) / WIDTH * 100}%`, '--p': `${xOf(cursor!) / WIDTH * 100}%` }">{{ cursorTag ? `${cursorTag} · ` : '' }}{{ metresAt(cursor!) }}</span>
      </div>
    </div>
  </div>
</template>

<style scoped lang="scss">
.charts { display: grid; gap: 6px; min-width: 0; }
.bands { display: block; width: calc(100% - 51px); margin-left: 43px; height: 18px;
  .band { cursor: pointer; rect { fill: #ffffff0d; stroke: #ffffff1f; stroke-width: 1; vector-effect: non-scaling-stroke; } text { fill: #b3b3b8; font: 700 11px var(--font-primary); text-anchor: middle; } &:hover rect { fill: #ff002426; } } }
.chart { display: grid; grid-template-columns: 42px minmax(0, 1fr); grid-template-rows: auto auto 16px; padding: 6px 0 2px 0;
}
.chart-yaxis { position: relative;
  span { position: absolute; right: 6px; transform: translateY(-50%); color: var(--rc-ink-muted); font: 500 12px var(--font-primary); font-variant-numeric: tabular-nums; white-space: nowrap; } }
.chart-plot { position: relative; min-width: 0; }
svg { display: block; width: 100%; touch-action: pan-y pinch-zoom; cursor: crosshair; }
.chart-band { fill: #ffffff06; }
// The stretch to look at: a warm band with edges, the same on every chart (never the only signal: the bar names it).
.chart-focus { fill: #fbbf2414; stroke: #fbbf2466; stroke-width: 1; vector-effect: non-scaling-stroke; pointer-events: none; }
.chart-line { fill: none; stroke-width: 2.2; vector-effect: non-scaling-stroke; stroke-linejoin: round; &--ref { stroke-width: 2; } }
.chart-zero { stroke: #ffffff40; stroke-width: 1; vector-effect: non-scaling-stroke; }
.chart-cursor { stroke: #fff; stroke-width: 1; vector-effect: non-scaling-stroke; opacity: .55; }
// 06/11 (user): a fainter grid, so the lines breathe.
.chart-grid { stroke: #ffffff0b; stroke-width: 1; stroke-dasharray: 3 4; vector-effect: non-scaling-stroke; }
.chart-dot { position: absolute; width: 9px; height: 9px; margin: -4.5px 0 0 -4.5px; border-radius: 50%; background: var(--c); border: 1.5px solid #fff; pointer-events: none;
  &.ref { background: var(--rc-page); border: 2px solid var(--c); } }
// Track Titan header: name on the left in white, live values on the right in the lap colours.
// Altezza fissa: i riquadri dei valori compaiono e spariscono col cursore senza spostare nulla (niente
// scrollbar che lampeggia nella colonna centrale).
// 02/11 (user): the values at the cursor in the middle of the header, the channel name on the left.
// 06/11 (user: without boxes it was unclear whether the values belong to the chart above or below): the values follow
// the chart's own name on the left, as one line - "VELOCITÀ  ● Tu 218 km/h  ● Rif. 218 km/h".
.chart-head { grid-column: 1 / -1; display: flex; align-items: center; gap: 4px 12px; flex-wrap: wrap; min-height: 28px; padding: 0 0 8px;
}
.chart-title { display: inline-flex; gap: 8px; align-items: baseline; background: var(--rc-surface-2); padding: 4px 8px; color: var(--rc-ink); font: 600 14px var(--font-primary);
  small { color: var(--rc-ink-label); font: 500 12px var(--font-primary); text-transform: none; } }
// 06/11 (user): the gap of the open stretch well visible - any gain green, any loss red, even -0.002.
.chart-note { margin-left: auto; padding: 2px 8px; border: 1px solid #ffffff2e; color: #e6e6ea; font: normal 700 13px var(--font-primary); letter-spacing: 0; text-transform: none; font-variant-numeric: tabular-nums;
  &--loss { border-color: var(--rc-red); background: #e4002b; color: var(--rc-ink); } &--gain { border-color: #16a34a; background: #16a34a; color: var(--rc-ink); } }
// 06/11 (user, as Track Titan): no boxes and no Δ - a dot in the lap's colour, the label, the value in that colour.
// A fixed width per number, right-aligned: changing digits never move them.
.chart-values { display: flex; flex-wrap: wrap; gap: 4px 12px; font: 600 12px var(--font-primary); font-variant-numeric: tabular-nums; white-space: nowrap;
  .v { --vc: #e6e6ea; display: inline-flex; align-items: center; gap: 6px; height: 20px; color: #a1a1a8;
    &::before { content: ''; flex: none; width: 8px; height: 8px; border-radius: 50%; background: var(--vc); }
    b { display: inline-block; min-width: var(--w, 5ch); text-align: right; color: var(--vc); font-weight: 700; font-size: 13px; } }
  .v--lap { --vc: #38bdf8; } .v--ref { --vc: #fbbf24; } .v--loss { --vc: var(--trace-loss, var(--rc-red)); } .v--gain { --vc: var(--rc-success); } }
.chart-grid--x { stroke-dasharray: none; stroke: #ffffff08; }
.chart-xaxis { grid-column: 2; position: relative; overflow: hidden; height: 16px; color: var(--rc-ink-muted); font: 500 12px var(--font-primary); font-variant-numeric: tabular-nums; }
// Labels slide from left-aligned at the start to right-aligned at the end (--p), so the
// one at the cursor never sticks out of the chart: no scrollbar flashing on the far right.
.chart-xtick { position: absolute; top: 2px; transform: translateX(calc(-1 * var(--p, 50%))); white-space: nowrap; }
.chart-xcursor { position: absolute; top: 1px; transform: translateX(calc(-1 * var(--p, 50%))); padding: 0 4px; background: #e6e6ea; color: #0b0b10; font-weight: 700; white-space: nowrap; }
</style>
