<script setup lang="ts">
// Navigation sits outside the distance axis so the arrows never obscure a segment.
import { formatDelta } from '~/services/telemetry/lapAnalysis'
import { useI18n } from '~/i18n'

interface Placed { left: number, width: number }
const props = defineProps<{
  tips?: string[]
  gaps?: {gap:number|null}[]
  sectors: (Placed & { index: number })[]
  corners: (Placed & { number: number, lost: number })[]
  selectedSector: number | null
  selectedCorner: number | null
  /** A sector or a corner is open: the arrows show. */
  canStep: boolean
  zoomed?: boolean
}>()
const emit = defineEmits<{ whole: [], sector: [index: number], corner: [number: number], step: [direction: -1 | 1] }>()
const { t } = useI18n()
// The arrows step the open sector, else the open segment (useCornerStepper).
const stepLabel = (dir: 'Prev' | 'Next') => t(`telemetry.step${dir}${props.selectedSector !== null ? 'Sector' : 'Corner'}`)
const tone = (s: number | null | undefined) => s === null || s === undefined ? '' : s >= 0.01 ? 'loss' : s <= -0.01 ? 'gain' : ''
</script>

<template>
  <div v-if="canStep || zoomed" class="strip-tools">
    <strong v-if="selectedSector !== null || selectedCorner !== null" class="strip-selection" aria-live="polite">{{ selectedSector !== null ? t('telemetry.sectorN', { n: selectedSector + 1 }) : t('telemetry.corner', { n: selectedCorner! }) }}</strong>
    <button class="whole-lap" type="button" data-testid="whole-lap" :title="t('telemetry.backWholeTitle')" :aria-label="t('telemetry.backWhole')" @click="emit('whole')">↶ {{ t('telemetry.wholeLapShort') }}</button>
    <template v-if="canStep">
      <!-- 06/11 (user): one pair of arrows; their label says what they step, the open sector or segment. -->
      <button type="button" class="strip-step strip-step--prev" data-testid="strip-prev" :aria-label="stepLabel('Prev')" :title="`${stepLabel('Prev')} (←)`" @click="emit('step', -1)">
        <svg viewBox="0 0 16 16" aria-hidden="true"><path d="M10.5 3 5.5 8l5 5" /></svg>
      </button>
      <button type="button" class="strip-step strip-step--next" data-testid="strip-next" :aria-label="stepLabel('Next')" :title="`${stepLabel('Next')} (→)`" @click="emit('step', 1)">
        <svg viewBox="0 0 16 16" aria-hidden="true"><path d="M5.5 3l5 5-5 5" /></svg>
      </button>
    </template>
  </div>
  <div v-if="sectors.length || corners.length" class="trace-strip">
    <div v-if="sectors.length && !(sectors.length === 1 && sectors[0]?.index === selectedSector)" class="strip-row strip-row--sectors">
      <button v-for="s in sectors" :key="s.index" type="button" :class="{ active: selectedSector === s.index }" :style="{ left: `${s.left}%`, width: `${s.width}%` }"
        :title="tips?.[s.index] || t('telemetry.sectorStripTitle', { n: s.index + 1 })" data-testid="strip-sector" @click="emit('sector', s.index)">
        <span class="strip-long">{{ t('telemetry.sectorN', { n: s.index + 1 }) }}</span><span class="strip-short">S{{ s.index + 1 }}</span>
        <span v-if="gaps?.[s.index]?.gap!=null && s.width>17" :class="gaps[s.index]!.gap!>0?'sg-loss':'sg-gain'">{{formatDelta(gaps[s.index]!.gap!/1000)}} s</span>
      </button>
    </div>
    <div v-if="corners.length && !(corners.length === 1 && corners[0]?.number === selectedCorner)" class="strip-row strip-row--corners">
      <button v-for="c in corners" :key="c.number" type="button" :class="[{ active: selectedCorner === c.number }, tone(c.lost)]" :style="{ left: `${c.left}%`, width: `${c.width}%` }"
        :aria-label="t('telemetry.corner', { n: c.number })" :title="`${t('telemetry.corner', { n: c.number })}: ${formatDelta(c.lost)} s`" data-testid="strip-corner" @click="emit('corner', c.number)">
        <template v-if="selectedCorner === c.number">
          <span class="strip-long">{{ t('telemetry.corner', { n: c.number }) }}</span><span class="strip-short">{{ c.number }}</span>
        </template>
        <span v-else class="strip-number">{{ c.number }}</span>
      </button>
    </div>
  </div>
</template>

<style scoped lang="scss">
// Match the 42px Y axis of AnalysisCharts.
.trace-strip { display: grid; gap: 4px; padding: 4px 0 4px 42px; }
.strip-tools { display: flex; align-items: center; gap: 6px; flex-wrap: wrap; }
.strip-selection { background: var(--trace-selected); color: var(--rc-page); padding: 5px 8px; font: 700 14px Inter, sans-serif; }
.strip-tools button, .strip-row button { cursor: pointer; border: 0; color: var(--rc-ink);
  &:focus-visible { outline: 2px solid var(--rc-ink); outline-offset: -2px; }
  &:hover { background: var(--rc-surface-3); } }
.whole-lap { margin-left: auto; font: 600 13px Inter,sans-serif; background: transparent; padding: 0 6px; height: 40px; }
.strip-step { display: grid; place-items: center; width: 40px; height: 40px; background: var(--rc-surface-2);
  svg { width: 17px; height: 17px; fill: none; stroke: currentColor; stroke-width: 2.4; stroke-linecap: round; stroke-linejoin: round; } }
.strip-row { position: relative; height: 26px; overflow: hidden;
  button { position: absolute; top: 0; height: 100%; padding: 0; display: grid; place-items: center; container-type: inline-size; overflow: hidden;
    background: var(--rc-surface-3); box-shadow: inset -2px 0 var(--rc-page); font: 600 13px Inter, sans-serif; font-variant-numeric: tabular-nums;
    &.active { color: var(--rc-page); background: var(--trace-selected); } }
  &--corners {margin-top:3px; height:30px}
  &--corners button { background: var(--rc-surface-3); box-shadow:inset -2px 0 var(--rc-page); font: 700 13px Inter,sans-serif;
    &.loss:not(.active) { color: var(--trace-loss); }
    &.gain:not(.active) { color: var(--trace-gain); } } }
.strip-long { display: none; }
@container (min-width: 76px) { .strip-long { display: inline; } .strip-short { display: none; } }
@container (max-width: 15px) { .strip-number, .strip-short { visibility: hidden; } }
@media (max-width: 1100px) { .strip-row { height: 34px; } }
@media (max-width: 420px) {
  .strip-tools { gap: 4px; }
  .strip-selection { font-size: 12px; padding: 5px; }
  .whole-lap { padding: 0 2px; font-size: 12px; }
}
</style>
