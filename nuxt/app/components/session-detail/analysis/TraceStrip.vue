<script setup lang="ts">
// Navigation sits outside the distance axis so the arrows never obscure a segment.
import { computed } from 'vue'
import { formatDelta } from '~/services/telemetry/lapAnalysis'
import { useI18n } from '~/i18n'

interface Placed { left: number, width: number }
const props = defineProps<{
  fixedKeys?: boolean
  worstCorner?: number
  tips?: string[]
  gaps?: {gap:number|null}[]
  sectors: (Placed & { index: number, start?: number, end?: number })[]
  corners: (Placed & { number: number, apex?: number, lost: number | null })[]
  selectedSector: number | null
  selectedCorner: number | null
  /** A sector or a corner is open: the arrows show. */
  canStep: boolean
  zoomed?: boolean
}>()
const emit = defineEmits<{ whole: [], sector: [index: number], corner: [number: number], step: [direction: -1 | 1] }>()
const { t } = useI18n()
// Group by apex, never by braking onset. A turn can start in the previous sector.
const keyLayout = computed(() => {
  const owners = new Map<number, number>()
  const spans = new Map<number, number>()
  const columns = new Map<number, number>()
  const tracks: string[] = []
  for (const [i, s] of props.sectors.entries()) {
    const start = s.start ?? s.left / 100
    const end = s.end ?? (s.left + s.width) / 100
    const group = props.corners.filter(c => {
      const apex = c.apex ?? (c.left + c.width / 2) / 100
      return apex >= start && (apex < end || (i === props.sectors.length - 1 && apex === end))
    })
    spans.set(s.index, Math.max(1, group.length))
    if (!group.length) tracks.push('minmax(84px,1fr)')
    for (const c of group) {
      owners.set(c.number, s.index)
      tracks.push(group.length === 1 ? 'minmax(84px,1fr)' : 'minmax(46px,1fr)')
      columns.set(c.number, tracks.length)
    }
  }
  for (const c of props.corners) {
    if (owners.has(c.number)) continue
    tracks.push('minmax(46px,1fr)')
    columns.set(c.number, tracks.length)
  }
  return { owners, spans, columns, tracks: tracks.join(' ') }
})
// The arrows step the open sector, else the open segment (useCornerStepper).
const stepLabel = (dir: 'Prev' | 'Next') => t(`telemetry.step${dir}${props.selectedSector !== null ? 'Sector' : 'Corner'}`)
function cornerLabel(c: { number: number, lost: number | null }) {
  const name = t('telemetry.corner', { n: c.number })
  return c.lost == null ? name : `${name}: ${formatDelta(c.lost)} s`
}
const tone = (s: number | null | undefined) => s === null || s === undefined ? '' : s >= 0.01 ? 'loss' : s <= -0.01 ? 'gain' : ''
</script>

<template>
  <div v-if="fixedKeys && (sectors.length || corners.length)" class="lap-keys">
    <button class="whole-lap" type="button" data-testid="whole-lap" :aria-pressed="!canStep && !zoomed" :title="t('telemetry.backWholeTitle')" @click="emit('whole')">{{ t('telemetry.wholeLapShort') }}</button>
    <div class="key-arrows">
      <button v-for="dir in ([-1,1] as const)" :key="dir" type="button" class="strip-step" :class="dir===-1?'strip-step--prev':'strip-step--next'" :data-testid="dir===-1?'strip-prev':'strip-next'" :disabled="!canStep" :title="stepLabel(dir===-1?'Prev':'Next')" :aria-label="stepLabel(dir===-1?'Prev':'Next')" @click="emit('step',dir)">
        <svg viewBox="0 0 16 16" aria-hidden="true"><path :d="dir===-1?'M10.5 3 5.5 8l5 5':'M5.5 3l5 5-5 5'" /></svg>
      </button>
    </div>
    <div class="key-index" :style="{ '--key-tracks':keyLayout.tracks }">
    <div v-if="sectors.length" class="key-row key-sectors">
      <button v-for="s in sectors" :key="s.index" type="button" data-testid="strip-sector"
        :style="{ gridColumn:'span ' + keyLayout.spans.get(s.index) }"
        :class="{ related:selectedCorner !== null && keyLayout.owners.get(selectedCorner) === s.index }"
        :title="tips?.[s.index] || t('telemetry.sectorN',{ n:s.index + 1 })" :aria-pressed="selectedSector === s.index" @click="emit('sector',s.index)">
        <span :aria-label="t('telemetry.sectorN',{ n:s.index + 1 })">S{{ s.index + 1 }}</span>
        <span v-if="gaps?.[s.index]?.gap != null" class="sector-time">{{ formatDelta(gaps[s.index]!.gap! / 1000) }} s</span>
      </button>
    </div>

    <div v-if="corners.length" class="key-row key-corners" role="group" :aria-label="t('telemetry.segments')">
      <button v-for="c in corners" :key="c.number" type="button" data-testid="strip-corner" :aria-pressed="selectedCorner === c.number" :style="{ gridColumn:keyLayout.columns.get(c.number) }"
        :class="{ 'key-worst': c.number === worstCorner && c.lost != null, related:selectedSector !== null && keyLayout.owners.get(c.number) === selectedSector }" :aria-label="cornerLabel(c)" :title="cornerLabel(c)" @click="emit('corner', c.number)">
        <span class="key-name">{{ c.number }}</span>
        <span v-if="c.lost != null" class="key-delta" :class="{ gain: c.lost <= -0.0005, loss: c.lost >= 0.0005 }">{{ formatDelta(c.lost) }}<span class="key-unit"> s</span></span>
      </button>
    </div>
    </div>
  </div>
  <template v-else>
  <div v-if="canStep || zoomed" class="strip-tools">
    <strong v-if="selectedSector !== null || selectedCorner !== null" class="strip-selection" aria-live="polite">{{ selectedSector !== null ? t('telemetry.sectorN', { n: selectedSector + 1 }) : t('telemetry.corner', { n: selectedCorner! }) }}</strong>
    <template v-if="canStep">
      <!-- 06/11 (user): one pair of arrows; their label says what they step, the open sector or segment. -->
      <button type="button" class="strip-step strip-step--prev" data-testid="strip-prev" :aria-label="stepLabel('Prev')" :title="`${stepLabel('Prev')} (←)`" @click="emit('step', -1)">
        <svg viewBox="0 0 16 16" aria-hidden="true"><path d="M10.5 3 5.5 8l5 5" /></svg>
      </button>
      <button type="button" class="strip-step strip-step--next" data-testid="strip-next" :aria-label="stepLabel('Next')" :title="`${stepLabel('Next')} (→)`" @click="emit('step', 1)">
        <svg viewBox="0 0 16 16" aria-hidden="true"><path d="M5.5 3l5 5-5 5" /></svg>
      </button>
    </template>
    <button class="whole-lap" type="button" data-testid="whole-lap" :title="t('telemetry.backWholeTitle')" :aria-label="t('telemetry.backWhole')" @click="emit('whole')">↶ {{ t('telemetry.wholeLapShort') }}</button>
  </div>
  <div v-if="sectors.length || corners.length" class="trace-strip">
    <div v-if="sectors.length && !(sectors.length === 1 && sectors[0]?.index === selectedSector)" class="strip-row strip-row--sectors">
      <button v-for="s in sectors" :key="s.index" type="button" :class="{ active: selectedSector === s.index }" :style="{ left: `${s.left}%`, width: `${s.width}%` }"
        :title="tips?.[s.index] || t('telemetry.sectorStripTitle', { n: s.index + 1 })" data-testid="strip-sector" @click="emit('sector', s.index)">
        <span class="strip-long">{{ t(selectedCorner !== null && sectors.length === 1 ? 'telemetry.backSector' : 'telemetry.sectorN', { n: s.index + 1 }) }}</span><span class="strip-short">S{{ s.index + 1 }}</span>
        <span v-if="gaps?.[s.index]?.gap!=null && s.width>17" :class="gaps[s.index]!.gap!>0?'sg-loss':'sg-gain'">{{formatDelta(gaps[s.index]!.gap!/1000)}} s</span>
      </button>
    </div>
    <div v-if="corners.length && !(corners.length === 1 && corners[0]?.number === selectedCorner)" class="segment-track">
      <span class="segment-label" :style="{width: 'calc(42px + ' + (corners[0]?.left ?? 0) + '%)'}">
        <span>{{ t('telemetry.segments') }}</span><abbr :title="t('telemetry.segments')">Seg.</abbr>
      </span>
      <div class="strip-row strip-row--corners" :style="{ '--count': corners.length, '--half': Math.ceil(corners.length/2) }">
      <button v-for="c in corners" :key="c.number" type="button" :class="[{ active: selectedCorner === c.number }, tone(c.lost)]" :style="{ left: `${c.left}%`, width: `${c.width}%` }"
        :aria-label="t('telemetry.corner', { n: c.number })" :title="cornerLabel(c)" data-testid="strip-corner" @click="emit('corner', c.number)">
        <template v-if="selectedCorner === c.number">
          <span class="strip-long">{{ t('telemetry.corner', { n: c.number }) }}</span><span class="strip-short">{{ c.number }}</span>
        </template>
        <span v-else class="strip-number">{{ c.number }}</span>
      </button>
      </div>
    </div>
  </div>
  </template>
</template>

<style scoped lang="scss">
// Match the 42px Y axis of AnalysisCharts.
.trace-strip { display: grid; gap: 4px; padding: 4px 0 4px 42px; }
.strip-tools { display: flex; align-items: center; gap: 6px; flex-wrap: wrap; }
.strip-selection { background: var(--trace-selected); color: var(--rc-page); padding: 5px 8px; font: 700 14px var(--font-primary); }
.strip-tools button, .strip-row button { cursor: pointer; border: 0; color: var(--rc-ink);
  &:focus-visible { outline: 2px solid var(--rc-ink); outline-offset: -2px; }
  &:hover { background: var(--rc-surface-3); } }
.whole-lap { margin-left: auto; font: 600 13px var(--font-primary); background: transparent; padding: 0 6px; height: 40px; }
.strip-step { display: grid; place-items: center; width: 40px; height: 40px; background: var(--rc-surface-2);
  svg { width: 17px; height: 17px; fill: none; stroke: currentColor; stroke-width: 2.4; stroke-linecap: round; stroke-linejoin: round; } }
.strip-row { position: relative; height: 26px; overflow: hidden;
  button { position: absolute; top: 0; height: 100%; padding: 0; display: grid; place-items: center; container-type: inline-size; overflow: hidden;
    background: var(--rc-surface-3); box-shadow: inset -2px 0 var(--rc-page); font: 600 13px var(--font-primary); font-variant-numeric: tabular-nums;
    &.active { color: var(--rc-page); background: var(--trace-selected); } }
  &--corners {margin-top:3px; height:30px}
  &--corners button { background: var(--rc-surface-3); box-shadow:inset -2px 0 var(--rc-page); font: 700 13px var(--font-primary);
    &.loss:not(.active) { color: var(--trace-loss); }
    &.gain:not(.active) { color: var(--trace-gain); } } }
.strip-long { display: none; }
.segment-track { position: relative; }
.segment-label { position: absolute; left: -42px; inset-block: 0; display: flex; align-items: center; container-type: inline-size; font: 600 13px var(--font-primary); color: var(--rc-ink-check); }
.segment-label span { display: none; }
.segment-label abbr { text-decoration: none; }
@container (min-width: 70px) {
  .segment-label span { display: inline; }
  .segment-label abbr { display: none; }
}
@media (min-width: 981px) {
  .strip-tools { padding-left: 42px; gap: 4px; }
  .strip-selection { min-width: 112px; text-align: center; background: var(--rc-surface-3); color: var(--rc-ink); line-height: 22px; }
  .strip-step--prev { order: -1; }
  .strip-tools button { height: 32px; }
  .whole-lap { padding-inline: 12px; background: var(--rc-surface-2); }
  .strip-row button:hover, .strip-tools button:hover { background: color-mix(in srgb,var(--rc-ink) 18%,transparent); }
}
@container (min-width: 76px) { .strip-long { display: inline; } .strip-short { display: none; } }
@container (max-width: 15px) { .strip-number, .strip-short { visibility: hidden; } }
@media (max-width: 1100px) { .strip-row { height: 34px; } }
@media (max-width: 420px) {
  .strip-tools { gap: 4px; }
  .strip-selection { font-size: 12px; padding: 5px; }
  .whole-lap { padding: 0 2px; font-size: 12px; }
}
.lap-keys {
  display:grid; grid-template-columns:clamp(94px,8vw,112px) minmax(0,1fr); grid-template-rows:28px 40px; gap:4px 8px; padding-block:2px;
  button { min-width:0; width:100%; height:100%; margin:0; border:0; padding:0; cursor:pointer; color:var(--rc-ink);
    background:var(--rc-surface-3); font:600 14px var(--font-primary); transition:background .16s;
    &:disabled {opacity:.45;cursor:default}
    @media (hover:hover) {
      &:enabled:hover:not([aria-pressed=true]) {background:#ffffff36}
      &[aria-pressed=true]:hover {background:#fff}
    }
    &:focus-visible {outline:2px solid white;outline-offset:-2px}
  }
  .key-index {display:grid;grid-area:1/2/3/3;grid-template-rows:subgrid;overflow-x:auto;overflow-y:hidden;scrollbar-width:thin}
  .key-row {display:grid;grid-template-columns:var(--key-tracks);gap:3px}
  .key-arrows {display:grid;grid-auto-flow:column;grid-auto-columns:1fr;gap:3px;grid-area:2/1}
  .key-sectors {grid-row:1}
  .key-row button {font:700 14px 'Racer Display Upright',var(--font-primary)}
  .key-sectors button {display:flex;align-items:center;justify-content:center;gap:clamp(6px,1vw,14px);font-variant-numeric:tabular-nums;container-type:inline-size}
  .key-corners {grid-row:2}
  .key-corners button {container-type:inline-size;display:flex;flex-direction:column;align-items:center;justify-content:center;font-size:14px;line-height:16px;font-variant-numeric:tabular-nums}
  .key-delta {white-space:nowrap}
  .key-corners button {
    background:var(--rc-segment-bg);
    box-shadow:none;
    @media (hover:hover) { &:enabled:hover:not([aria-pressed=true]) {background:var(--rc-segment-hover)} }
  }
  .key-delta.loss {color:var(--rc-red)}
  .key-delta.gain {color:var(--rc-on-edge)}
  .key-sectors button.related, button[aria-pressed=true] {
    background:var(--rc-segment-active);
    color:var(--rc-segment-ink);
    box-shadow:none;
    &:focus-visible {outline-color:var(--rc-segment-ink)}
    .key-delta.loss {color:var(--rc-segment-loss)}
    .key-delta.gain {color:var(--rc-segment-gain)}
  }
  .key-sectors button.related {
    background:var(--rc-segment-parent);
    @media (hover:hover) { &:enabled:hover {background:var(--rc-segment-parent-hover)} }
  }
  @container(max-width:68px){.key-unit{display:none}}
  @container(max-width:103px){.sector-time{font-size:12px}}
  @media(pointer:coarse){grid-template-rows:36px 40px}
}
@media(max-width:980px) {
  .trace-strip {grid-template-columns:minmax(0,1fr);min-width:0}
  .segment-label {width:42px!important}
  .segment-track {container-type:inline-size}
  .strip-row--corners {display:grid;grid-template-columns:repeat(var(--count),minmax(0,1fr));height:auto;gap:3px 0}
  @container (width < 490px) {
    .strip-row--corners:has(button:nth-child(8)){grid-template-columns:repeat(var(--half),minmax(0,1fr))}
  }
  @container (width < 294px) {
    .strip-row--corners:has(button:nth-child(6)){grid-template-columns:repeat(var(--half),minmax(0,1fr))}
  }
  .strip-row--corners button {height:42px;position:static;width:100%!important;font-size:15px}
}
</style>
