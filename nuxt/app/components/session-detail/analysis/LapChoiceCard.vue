<script setup lang="ts">
// PIP-695: "Tu" and "Riferimento", always in sight. The colour names the side (azzurro / ambra), always with its word.
// 01/11 (Track Titan's lap pills): a low pill that fits the page's title row. Line 1: side, driver, lap, status,
// the time large; line 2, small: fuel, air, track and grip. ⓘ opens a box over the page (it never
// makes the pill taller) with the reason of the reference, when the lap was driven and the conditions in words.
import { computed, onBeforeUnmount, ref, watch } from 'vue'
import type { LapChoice, LapSide, RefReason } from '~/services/telemetry/lapChoice'
import { useLapChoiceText } from '~/composables/useLapChoiceText'
import { usePublicPath } from '~/composables/usePublicPath'
import { standingsManufacturerFromModel, standingsManufacturerLogo } from '~/services/overlay/standingsManufacturer'
import { formatLapTime, formatCarName } from '~/utils/telemetryFormat'
import { useI18n } from '~/i18n'

const props = defineProps<{
  note?: string
  car?: string
  side: LapSide
  choice: LapChoice | null
  reason?: RefReason | null
  idealScope?: 'session' | 'history'
  /** Coach view: the reasons speak of this driver, not of "you". */
  pilotName?: string | null
  disabled?: boolean
  /** 06/11: the page is still loading: the card keeps its size, empty (no "Nessun giro scelto", no provisional lap). */
  pending?: boolean
}>()
const emit = defineEmits<{ change: [] }>()
const { t,locale } = useI18n()
const {getPublicPath}=usePublicPath()
const carName=computed(()=>props.car?formatCarName(props.car):'')
const badge=computed(()=>{
  const key=standingsManufacturerFromModel(carName.value)
  return key?standingsManufacturerLogo(key,getPublicPath)?.src:undefined
})
const text = useLapChoiceText()
const color = computed(() => props.side === 'you' ? '#38bdf8' : '#fbbf24')
const status = computed(() => props.choice ? text.status(props.choice.status) : null)
const when = computed(() => props.choice ? text.when(props.choice) : '')
const tags = computed(() => text.conditionsShort(props.choice?.conditions))
const lapLabel = computed(() => props.choice?.ideal ? t('telemetry.choice.idealShort') : props.choice?.lapNumber ? t(props.side === 'you' ? 'telemetry.choice.lapFull' : 'telemetry.choice.lapShort', { n: props.choice.lapNumber }) : '')
const reasonText = computed(() => props.side === 'ref' && props.reason ? text.reason(props.reason, { pilotName: props.pilotName }) : '')
const infoLines = computed(() => [props.note,reasonText.value, props.choice?.ideal ? text.idealNote(props.idealScope) : when.value, text.conditions(props.choice?.conditions)].filter(Boolean))
const tooltip = computed(() => infoLines.value.join('\n'))
// ⓘ opens on a click, a tap or Enter, not only on hover; a second click, Esc or a click elsewhere closes it.
// Esc is taken first (capture) and marked handled: closing the box never also sends the charts back to the whole lap.
const infoOpen = ref(false)
const root = ref<HTMLElement | null>(null)
function onKey(event: KeyboardEvent) {
  if (event.key !== 'Escape') return
  event.preventDefault()
  event.stopPropagation()
  infoOpen.value = false
}
function onPointer(event: PointerEvent) { if (!root.value?.contains(event.target as Node)) infoOpen.value = false }
function listen(on: boolean) {
  if (on) {
    window.addEventListener('keydown', onKey, true)
    window.addEventListener('pointerdown', onPointer, true)
  } else {
    window.removeEventListener('keydown', onKey, true)
    window.removeEventListener('pointerdown', onPointer, true)
  }
}
watch(infoOpen, open => listen(open))
// 06/11 (user): the whole card opens the chooser, as the ▾ (which keeps the keyboard). Its own buttons (ⓘ, ▾, the
// slot's) and the ⓘ box keep their click.
function onPillClick(event: MouseEvent) {
  if (props.disabled || (event.target as HTMLElement).closest('button, .lap-pill__info')) return
  emit('change')
}
onBeforeUnmount(() => listen(false))
</script>

<template>
  <div ref="root" class="lap-pill" :class="[`lap-pill--${side}`, { 'is-ideal': choice?.ideal, 'is-clickable': !disabled }]" :style="{ '--c': color }" data-testid="lap-pill" @click="onPillClick">
    <span class="lap-pill__side" :title="t(side === 'you' ? 'telemetry.youHint' : 'telemetry.referenceHint')">{{ side==='ref' && car ? (locale==='it'?'Rif.':'Ref.') : text.side(side) }}</span>
    <img v-if="badge && !pending && choice" class="lap-pill__logo" :src="badge" alt="">
    <div class="lap-pill__body" :title="tooltip">
      <template v-if="pending">
        <p class="lap-pill__main" />
        <p class="lap-pill__tags" />
      </template>
      <template v-else-if="choice">
        <p class="lap-pill__main">
          <span v-if="side!=='you'||!car||pilotName||!lapLabel" class="lap-pill__driver" :title="text.driver(choice)">{{ text.driver(choice) }}</span>
          <span v-if="lapLabel" class="lap-pill__lap">{{ lapLabel }}</span>
          <!-- 01/11: valid says nothing (no tick); invalid is the red time; unknown or incomplete keep their sign. -->
          <span v-if="!choice.ideal && choice.status === 'valid'" class="sr-only">{{ status!.text }}</span>
          <span v-else-if="!choice.ideal" class="lap-pill__status" :class="`is-${choice.status}`" :title="status!.text"><span v-if="choice.status !== 'invalid'" aria-hidden="true">{{ status!.icon }}</span><span class="sr-only">{{ status!.text }}</span></span>
          <button v-if="infoLines.length" type="button" class="lap-pill__why" :aria-expanded="infoOpen" :aria-label="infoLines.join('. ')" :title="tooltip" @click="infoOpen = !infoOpen">ⓘ</button>
        </p>
        <!-- 05/11 (user): the row is always there (empty for the ideal lap, which has no single fuel or grip):
             the two pills never change size. -->
        <p v-if="carName" class="lap-pill__car" :title="carName">{{carName}}</p>
        <p class="lap-pill__tags">
          <span v-for="tag in tags" :key="tag">{{ tag }}</span>
        </p>
      </template>
      <template v-else>
        <p class="lap-pill__main">{{ t('telemetry.choice.noLap') }}</p>
        <p class="lap-pill__tags" />
      </template>
    </div>
    <!-- 06/11 (user: the cards widened when the laps arrived): the time's place is always kept. -->
    <strong class="lap-pill__time" :class="{ 'is-best': choice?.best, 'is-invalid': choice?.status === 'invalid' }">{{ choice && !pending ? formatLapTime(choice.lapTimeMs) : '' }}</strong>
    <div class="lap-pill__actions">
      <slot />
      <button type="button" class="lap-pill__change" :disabled="disabled" :aria-label="t(side === 'you' ? 'telemetry.choice.changeYouAria' : 'telemetry.choice.changeRefAria')" :title="t('telemetry.choice.change')" aria-haspopup="dialog" @click="emit('change')"><svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M6 9l6 6 6-6" /></svg></button>
    </div>
    <div v-if="infoOpen && choice" class="lap-pill__info" role="note" :aria-label="t('telemetry.choice.infoAria')">
      <p v-for="line in infoLines" :key="line" class="lap-pill__reason">{{ line }}</p>
    </div>
  </div>
</template>

<style scoped lang="scss">
// 06/11 (user): as much room right of the ▾ as between the TU tag and the name (8 px).
.lap-pill { --c: #38bdf8; position: relative; display: flex; align-items: center; gap: 8px; flex: none; padding-right: 8px; border: 1px solid var(--c); background: color-mix(in srgb, var(--c) 12%, #0a0a0f);
  &.is-ideal { border-style: dashed; } }
// The side label keeps its own width (TU stays square); 01/11: what follows it has the same width on both pills
// (body and time fixed), so the two laps line up.
.lap-pill__side { align-self: stretch; display: grid; place-items: center; flex: none; padding: 0 7px; background: var(--c); color: var(--rc-page); font: italic 700 12px 'Racer Display', sans-serif; text-transform: uppercase; }
// 05/11 (user): fixed size whatever the lap - one line for the name (cut with …), one for the tags (empty or not).
.lap-pill { height: 46px; box-sizing: border-box; }
.lap-pill__body { display: grid; grid-template-rows: 18px 17px; gap: 1px; flex: none; width: clamp(170px, 15vw, 240px); min-width: 0; padding: 3px 0; p { margin: 0; } }
.lap-pill__main { display: flex; flex-wrap: nowrap; align-items: baseline; gap: 7px; min-width: 0; overflow: hidden; white-space: nowrap; color: var(--rc-ink); font: 700 13px var(--font-primary); }
.lap-pill__driver { min-width: 0; overflow: hidden; text-overflow: ellipsis; }
.lap-pill__lap { color: #d4d4da; font: 600 12px var(--font-primary); }
.lap-pill__status { font: 700 13px var(--font-primary); &.is-valid { color: #3ddc5a; } &.is-invalid { color: #ff8a98; } &.is-incomplete, &.is-unknown { color: var(--rc-ink-muted); } }
.lap-pill__why { padding: 0 2px; border: 0; background: none; color: #fde68a; font: 700 13px var(--font-primary); cursor: help; &:focus-visible { outline: 2px solid var(--rc-ink); } }
.lap-pill__tags { display: flex; flex-wrap: nowrap; overflow: hidden; align-items: center; gap: 3px; > span { flex: none; padding: 0 4px; border: 1px solid #ffffff24; color: #c8c8cc; font: 600 11px/15px var(--font-primary); font-variant-numeric: tabular-nums; } }
.lap-pill__time { margin-left: auto; color: var(--rc-ink); font: italic 700 18px 'Racer Display', sans-serif; font-variant-numeric: tabular-nums; white-space: nowrap; min-width: 82px; text-align: right; &.is-best { color: #c084fc; } &.is-invalid { color: #ff5a6e; } }
.lap-pill__actions { display: flex; align-items: center; gap: 3px; }
.lap-pill__change, .lap-pill__actions :slotted(button) { display: grid; place-items: center; min-width: 28px; min-height: 28px; padding: 0 7px; border: 1px solid var(--rc-divider); background: #ffffff0d; color: var(--rc-ink); font: 700 12px var(--font-primary); cursor: pointer;
  &:hover:not(:disabled) { border-color: var(--c); background: color-mix(in srgb, var(--c) 18%, transparent); }
  &:focus-visible { outline: 2px solid var(--rc-ink); outline-offset: 1px; }
  &:disabled { opacity: .5; cursor: default; } }
// The card as one button: pointer, and the ▾ lights up wherever the mouse is on it.
.lap-pill.is-clickable { cursor: pointer;
  &:hover .lap-pill__change:not(:disabled) { color: var(--c); border-color: transparent; background: transparent; } }
// Over the page, under the pill: opening it never moves the charts.
.lap-pill__info { position: absolute; top: calc(100% + 4px); left: -1px; right: -1px; z-index: 30; display: grid; gap: 4px; padding: 8px 10px; border: 1px solid var(--c); background: #121218; box-shadow: 0 10px 24px #000a; }
.lap-pill__reason { margin: 0; color: #e6e6ea; font: 500 12px/1.4 var(--font-primary); &:first-child { color: #fde68a; } }
.sr-only { position: absolute; width: 1px; height: 1px; overflow: hidden; clip: rect(0 0 0 0); white-space: nowrap; }
@media (max-width: 700px) { .lap-pill { flex-basis: 100%; } .lap-pill__body { flex: 1 1 auto; width: auto; } }
// PIP-823: on a phone the tags take two lines instead of being cut; the size stays fixed, whatever the lap.
@media (max-width: 700px) {
  .lap-pill { height: 76px; }
  .lap-pill__side { width: 34px; padding: 0; overflow: hidden; font-size: 11px; writing-mode: vertical-rl; transform: rotate(180deg); }
  .lap-pill__body { grid-template-rows: 18px 37px; }
  .lap-pill__tags { flex-wrap: wrap; align-content: flex-start; }
  .lap-pill__change { min-width: 44px; min-height: 44px; }
}

.lap-pill__tags > span { border: 0; padding: 0; font-weight: 500; }
.lap-pill__tags > span + span { margin-left: 5px; }
.lap-pill__change { border: 0; background: transparent; }
@media (max-width: 700px) {
  .lap-pill {
    display: grid;
    grid-template-columns: minmax(0,1fr) auto auto;
    grid-template-areas: 'side time actions' 'body time actions';
    gap: 2px 6px;
    padding: 6px 4px 6px 8px;
    height: auto;
    min-height: 72px;
  }
  .lap-pill__side { grid-area: side; writing-mode: horizontal-tb; transform: none; width: auto; justify-self: start; font-size: 12px; padding: 2px 6px; }
  .lap-pill__time { grid-area: time; min-width: 0; }
  .lap-pill__actions { grid-area: actions; }
  .lap-pill__body { grid-area: body; min-width: 0; grid-template-rows: auto auto; }
  .lap-pill__tags { gap: 2px 7px; }
  .lap-pill__tags > span + span { margin: 0; }
  .lap-pill__tags > span { font-size: 12px; }
}
</style>
