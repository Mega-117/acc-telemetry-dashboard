<script setup lang="ts">
// Owner 06/12, decision 13 (PIP-784): the fuel row of the Box panel in practice and qualifying, in place of the race
// timeline. "Sessione" or "Minuti" (from 10, 1-180, ±1 a click; held with the mouse ±1 then ±5), the litres Box will
// write next to it (same calculation as "Benzina sessione" / "Benzina minuti", no reserve lap, the tank as the cap).
// Imposta always writes what this row shows; the last choice is remembered for the session (Fable 06/12).
import { computed, onBeforeUnmount, onMounted, ref, watch } from 'vue'
import { ChevronLeft, ChevronRight } from '@lucide/vue'
import { lastFuelChoice, rememberFuelChoice, type BoxFuelChoice, type BoxFuelPreview } from '~/services/overlay/boxFuelChoice'

const props = defineProps<{ preview?: (o: { mode: 'auto' | 'minutes', minutes: number }) => Promise<BoxFuelPreview | undefined> }>()
const emit = defineEmits<{ choice: [BoxFuelChoice | null] }>()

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
  // another session (on opening, or while the panel is open): back to "Sessione", 10 minutes
  if (r?.contextKey && sessionKey && r.contextKey !== sessionKey) {
    sessionKey = r.contextKey
    mode.value = 'auto'; minutes.value = 10
    void refresh()
    return
  }
  if (r?.contextKey) sessionKey = r.contextKey
  shown.value = r ?? null
  // "Sessione" not usable (no credible session time): Minuti, without asking
  if (r && !r.ok && r.sessionUsable === false && asking.mode === 'auto') { mode.value = 'minutes'; return }
  if (r?.contextKey) rememberFuelChoice(r.contextKey, asking)
  const ok = r?.ok === true && typeof r.contextKey === 'string' && Number.isInteger(r.litres)
  emit('choice', ok ? { mode: asking.mode, minutes: asking.mode === 'minutes' ? asking.minutes : null,
    litres: r!.litres as number, capped: r!.capped === true, contextKey: r!.contextKey as string } : null)
}
watch([mode, minutes], () => { emit('choice', null); void refresh() })      // nothing to send until the new litres are back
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

const summary = computed(() => {
  const r = shown.value
  if (!r) return 'calcolo…'
  if (!r.ok) return '–'
  return r.capped ? `pieno ${r.litres} L` : mode.value === 'auto' ? `${r.litres} L · ${r.coveredMin}′` : `${r.litres} L`
})
const sessionOff = computed(() => shown.value?.sessionUsable === false)
// live 06/12: a long reason overlapped the Minuti button - it goes on its own line under the row
const note = computed(() => {
  const r = shown.value
  if (r && !r.ok) return r.reason || 'Benzina non calcolabile.'
  return r?.capped ? `Servono ${r.needed} L: il serbatoio non basta.` : null
})
</script>

<template>
  <div class="fuel" role="group" aria-label="Benzina">
    <span class="fuel__label">Benzina</span>
    <span class="fuel__choices">
      <button type="button" class="fuel__option" :class="{ on: mode === 'auto' }" :aria-pressed="mode === 'auto'" :disabled="sessionOff"
              data-overlay-wheel-action="engineer-fuel-session" @click="mode = 'auto'">Sessione</button>
      <span class="fuel__option fuel__minutes" :class="{ on: mode === 'minutes' }">
        <button type="button" class="fuel__step" aria-label="Un minuto in meno" data-overlay-wheel-action="engineer-fuel-less"
                @click="clickStep(-1)" @pointerdown="startHold(-1)" @pointerup="stopHold" @pointerleave="leaveHold" @pointercancel="leaveHold"><ChevronLeft :size="16" aria-hidden="true" /></button>
        <button type="button" class="fuel__value" :aria-pressed="mode === 'minutes'" data-overlay-wheel-action="engineer-fuel-minutes" @click="mode = 'minutes'">Minuti {{ minutes }}′</button>
        <button type="button" class="fuel__step" aria-label="Un minuto in più" data-overlay-wheel-action="engineer-fuel-more"
                @click="clickStep(1)" @pointerdown="startHold(1)" @pointerup="stopHold" @pointerleave="leaveHold" @pointercancel="leaveHold"><ChevronRight :size="16" aria-hidden="true" /></button>
      </span>
    </span>
    <span class="fuel__litres" data-test="fuel-litres">{{ summary }}</span>
    <span v-if="note" class="fuel__note" data-test="fuel-note">{{ note }}</span>
  </div>
</template>

<style scoped>
.fuel { display: grid; grid-template-columns: auto auto minmax(0, 1fr); gap: 12px; align-items: center; }
.fuel__label { font: italic 700 13px/1 'Racer Display', sans-serif; text-transform: uppercase; color: #fff; }
.fuel__choices { display: inline-flex; gap: 6px; }
.fuel__option { position: relative; display: inline-flex; align-items: center; min-height: 30px; padding: 0 8px; border: 1px solid #ffffff30;
  background: transparent; color: #b3b3b8; font: italic 700 12px/1 'Racer Display', sans-serif; text-transform: uppercase; }
.fuel__option.on { border-color: #ffffffcc; background: #ffffff1f; color: #fff; }
.fuel__option.on::after { content: ''; position: absolute; left: 0; right: 0; bottom: 0; height: 3px; background: #e3122a; }
.fuel__option:disabled { opacity: .5; }
.fuel__minutes { gap: 2px; padding: 0 2px; }
.fuel__step, .fuel__value { display: grid; place-items: center; min-height: 28px; padding: 0 4px; border: 0; background: transparent; color: inherit; font: inherit; }
.fuel__note { grid-column: 1 / -1; color: #b3b3b8; font-size: 13px; }
.fuel__litres { justify-self: end; color: #fff; font: italic 700 14px/1.2 'Racer Display', sans-serif; font-variant-numeric: tabular-nums; white-space: nowrap; }
</style>
