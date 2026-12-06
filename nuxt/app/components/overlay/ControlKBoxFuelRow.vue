<script setup lang="ts">
// Owner 06/12, decisions 13-14 (PIP-784, PIP-786): the fuel row of the Box panel in practice and qualifying, in place of
// the race timeline. A two-way switch "Intera sessione | Minuti" (same size and column as the ducts switch), under it
// the minutes stepper "‹ 10 min ›" (1-180, ±1 a click; held with the mouse ±1 then ±5) and whether the tank is enough -
// minutes, not litres. Same calculation as "Benzina sessione" / "Benzina minuti" (no reserve lap, the tank as the cap).
// Imposta always writes what this row shows; the last choice is remembered for the session (Fable 06/12).
import { computed, onBeforeUnmount, onMounted, ref, watch } from 'vue'
import { ChevronLeft, ChevronRight } from '@lucide/vue'
import { lastFuelChoice, rememberFuelChoice, type BoxFuelChoice, type BoxFuelPreview } from '~/services/overlay/boxFuelChoice'

const props = defineProps<{ preview?: (o: { mode: 'auto' | 'minutes', minutes: number }) => Promise<BoxFuelPreview | undefined> }>()
const emit = defineEmits<{ choice: [BoxFuelChoice | null], note: [string | null] }>()

const remembered = lastFuelChoice()
const mode = ref<'auto' | 'minutes'>(remembered?.mode ?? 'auto')
const minutes = ref<number>(remembered?.minutes ?? 10)
const shown = ref<BoxFuelPreview | null>(null)
let sessionKey: string | null = remembered?.key ?? null
let asked = 0

async function refresh() {
  // Astra/Opus 06/12: answers can come back out of order - only the newest one counts, with the choice it was asked for
  const ticket = ++asked
  const asking = { mode: mode.value, minutes: minutes.value }
  const r = await props.preview?.(asking).catch(() => undefined)
  if (ticket !== asked) return
  // another session (on opening, or while the panel is open): back to "Intera sessione", 10 minutes
  if (r?.contextKey && sessionKey && r.contextKey !== sessionKey) {
    sessionKey = r.contextKey
    mode.value = 'auto'; minutes.value = 10
    void refresh()
    return
  }
  if (r?.contextKey) sessionKey = r.contextKey
  shown.value = r ?? null
  // "Intera sessione" not usable (no credible session time): Minuti, without asking
  if (r && !r.ok && r.sessionUsable === false && asking.mode === 'auto') { mode.value = 'minutes'; return }
  if (r?.contextKey) rememberFuelChoice(r.contextKey, asking)
  const ok = r?.ok === true && typeof r.contextKey === 'string' && Number.isInteger(r.litres)
  emit('choice', ok ? { mode: asking.mode, minutes: asking.mode === 'minutes' ? asking.minutes : null,
    litres: r!.litres as number, capped: r!.capped === true, tankMin: r!.tankMin ?? null, coveredMin: r!.coveredMin ?? null,
    contextKey: r!.contextKey as string } : null)
}
watch([mode, minutes], () => { emit('choice', null); void refresh() })      // nothing to send until the new answer is back
let timer: ReturnType<typeof setInterval> | null = null
onMounted(() => { void refresh(); timer = setInterval(() => { void refresh() }, 5000) })   // the session clock runs
onBeforeUnmount(() => { if (timer) clearInterval(timer); stopHold() })

function step(delta: number) { mode.value = 'minutes'; minutes.value = Math.min(180, Math.max(1, minutes.value + delta)) }
// held with the mouse: ±1 every 150 ms after 400 ms, ±5 after a second; the click that ends a hold adds nothing
let hold: ReturnType<typeof setTimeout> | null = null
let repeat: ReturnType<typeof setInterval> | null = null
let repeated = false
function startHold(delta: number) {
  stopHold()
  repeated = false
  const startedAt = Date.now()
  hold = setTimeout(() => {
    repeat = setInterval(() => { repeated = true; step(Date.now() - startedAt > 1400 ? delta * 5 : delta) }, 150)
  }, 400)
}
function stopHold() { if (hold) clearTimeout(hold); if (repeat) clearInterval(repeat); hold = repeat = null }
function clickStep(delta: number) { if (repeated) { repeated = false; return } step(delta) }
// (Fable 06/12: a hold that ends outside the button leaves no click behind - the next wheel/keyboard step counts)
function leaveHold() { stopHold(); repeated = false }

// PIP-786 (owner 06/12): minutes and whether the tank is enough - not litres
const summary = computed<{ text: string, ok: boolean | null }>(() => {
  const r = shown.value
  if (!r) return { text: '…', ok: null }
  if (!r.ok) return { text: '–', ok: null }
  if (r.capped) return { text: `Non basta · max ${r.tankMin ?? '–'} min`, ok: false }
  return { text: mode.value === 'auto' ? `Basta · ${r.coveredMin} min` : 'Basta', ok: true }
})
const sessionOff = computed(() => shown.value?.sessionUsable === false)
// the reason goes to the panel's message slot (PIP-786): nothing under this row
const note = computed(() => {
  const r = shown.value
  if (r && !r.ok) return r.reason || 'Benzina non calcolabile.'
  return r?.capped ? `Il serbatoio pieno basta per ${r.tankMin ?? '–'} min: Box mette il pieno.` : null
})
watch(note, n => emit('note', n), { immediate: true })
</script>

<template>
  <div class="fuel" role="group" aria-label="Benzina">
    <!-- the same two-way switch as the ducts: same column, same width, same height -->
    <span class="fuel__switch">
      <button type="button" class="fuel__option" :class="{ on: mode === 'auto' }" :aria-pressed="mode === 'auto'" :disabled="sessionOff"
              data-overlay-wheel-action="engineer-fuel-session" @click="mode = 'auto'">Intera sessione</button>
      <button type="button" class="fuel__option" :class="{ on: mode === 'minutes' }" :aria-pressed="mode === 'minutes'"
              data-overlay-wheel-action="engineer-fuel-minutes" @click="mode = 'minutes'">Minuti</button>
    </span>
    <span class="fuel__line">
      <span class="fuel__stepper" :class="{ 'fuel__stepper--off': mode !== 'minutes' }">
        <button type="button" class="fuel__step" aria-label="Un minuto in meno" data-overlay-wheel-action="engineer-fuel-less"
                @click="clickStep(-1)" @pointerdown="startHold(-1)" @pointerup="stopHold" @pointerleave="leaveHold" @pointercancel="leaveHold"><ChevronLeft :size="18" aria-hidden="true" /></button>
        <span class="fuel__value" data-test="fuel-minutes">{{ minutes }} min</span>
        <button type="button" class="fuel__step" aria-label="Un minuto in più" data-overlay-wheel-action="engineer-fuel-more"
                @click="clickStep(1)" @pointerdown="startHold(1)" @pointerup="stopHold" @pointerleave="leaveHold" @pointercancel="leaveHold"><ChevronRight :size="18" aria-hidden="true" /></button>
      </span>
      <span class="fuel__state" :class="{ 'fuel__state--ok': summary.ok === true, 'fuel__state--no': summary.ok === false }" data-test="fuel-litres">{{ summary.text }}</span>
    </span>
  </div>
</template>

<style scoped>
/* PIP-786: the row's value cell - the switch on top (as wide as the ducts switch), the minutes and the answer below */
.fuel { display: grid; gap: 8px; }
.fuel__switch { display: grid; grid-template-columns: repeat(2, minmax(0, 1fr)); border: 1px solid #ffffff30; }
.fuel__option { position: relative; height: 32px; padding: 0 8px; border: 0; background: transparent; color: #b3b3b8;
  font: italic 700 12px/1 'Racer Display', sans-serif; text-transform: uppercase; white-space: nowrap; }
.fuel__option + .fuel__option { border-left: 1px solid #ffffff30; }
.fuel__option.on { background: #ffffff1f; color: #fff; }
.fuel__option.on::after { content: ''; position: absolute; left: 0; right: 0; bottom: 0; height: 3px; background: #e3122a; }
.fuel__option:disabled { opacity: .45; }
.fuel__line { display: flex; align-items: center; justify-content: space-between; gap: 12px; height: 32px; }
.fuel__stepper { display: inline-flex; align-items: center; height: 32px; border: 1px solid #ffffff30; }
/* off, not hidden: the line keeps its place and shows the last minutes (a click on an arrow chooses Minuti) */
.fuel__stepper--off { opacity: .45; }
.fuel__step { display: grid; place-items: center; width: 32px; height: 30px; padding: 0; border: 0; background: transparent; color: #eee; }
.fuel__value { min-width: 64px; text-align: center; color: #fff; font: 600 14px/1 Inter, sans-serif; font-variant-numeric: tabular-nums; }
.fuel__state { color: #b3b3b8; font: 600 13px/1.2 Inter, sans-serif; white-space: nowrap; }
.fuel__state--ok { color: #7ee2a8; }
.fuel__state--no { color: #ffb36b; }
</style>
