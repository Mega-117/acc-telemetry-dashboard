<script setup lang="ts">
// Owner 06/12, decisions 13-14 (PIP-784, PIP-786): the fuel row of the Box panel in practice and qualifying, in place of
// the race timeline. A two-way switch "Intera sessione | Minuti" (same size and column as the ducts switch), under it
// the minutes stepper "‹ 10 min ›" (1-180, ±1 a click; held with the mouse ±1 then ±5) and whether the tank is enough -
// minutes, not litres. Same calculation as "Benzina sessione" / "Benzina minuti" (no reserve lap, the tank as the cap).
// Imposta always writes what this row shows; the last choice is remembered for the session (Fable 06/12).
import { computed, onBeforeUnmount, onMounted, ref, watch } from 'vue'
import { ChevronLeft, ChevronRight } from '@lucide/vue'
import { lastFuelChoice, rememberFuelChoice, type BoxFuelChoice, type BoxFuelPreview } from '~/services/overlay/boxFuelChoice'
import { useI18n } from '~/i18n'

const props = defineProps<{ preview?: (o: { mode: 'auto' | 'minutes', minutes: number }) => Promise<BoxFuelPreview | undefined> }>()
const { t } = useI18n()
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
// (Codex round 2, 11/12: a reply arriving after the panel closed is dropped - no new preview, no remembered choice)
onBeforeUnmount(() => { asked++; if (timer) clearInterval(timer); stopHold() })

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

const sessionOff = computed(() => shown.value?.sessionUsable === false)
// the reason goes to the panel's message slot (PIP-786): nothing under this row
const note = computed(() => {
  const r = shown.value
  if (r && !r.ok) return r.reason || t('box.fuelNotComputable')
  return r?.capped ? t('box.fuelTankLimit', { min: r.tankMin ?? '–' }) : null
})
watch(note, n => emit('note', n), { immediate: true })
</script>

<template>
  <!-- PIP-786 (owner 06/12, Fable): one line - the same switch as the ducts; its right half IS the minutes stepper, a
       click on it (value or arrow) chooses Minuti; no "basta" text - the tank speaks only when it is not enough -->
  <div class="fuel" :aria-label="t('box.fuel')" role="group">
    <button type="button" class="fuel__option" :class="{ on: mode === 'auto' }" :aria-pressed="mode === 'auto'" :disabled="sessionOff"
            data-overlay-wheel-action="engineer-fuel-session" @click="mode = 'auto'">{{ t('box.fuelWholeSession') }}</button>
    <span class="fuel__option fuel__minutes" :class="{ on: mode === 'minutes' }">
      <button type="button" class="fuel__step" :aria-label="t('box.minuteLess')" data-overlay-wheel-action="engineer-fuel-less"
              @click="clickStep(-1)" @pointerdown="startHold(-1)" @pointerup="stopHold" @pointerleave="leaveHold" @pointercancel="leaveHold"><ChevronLeft :size="16" aria-hidden="true" /></button>
      <button type="button" class="fuel__value" :aria-pressed="mode === 'minutes'" data-overlay-wheel-action="engineer-fuel-minutes"
              data-test="fuel-minutes" @click="mode = 'minutes'">{{ minutes }} min</button>
      <button type="button" class="fuel__step" :aria-label="t('box.minuteMore')" data-overlay-wheel-action="engineer-fuel-more"
              @click="clickStep(1)" @pointerdown="startHold(1)" @pointerup="stopHold" @pointerleave="leaveHold" @pointercancel="leaveHold"><ChevronRight :size="16" aria-hidden="true" /></button>
    </span>
  </div>
</template>

<style scoped>
.fuel { display: grid; grid-template-columns: repeat(2, minmax(0, 1fr)); border: 1px solid #ffffff30; }
.fuel__option { position: relative; display: flex; align-items: center; justify-content: center; height: 30px; padding: 0 8px; border: 0;
  background: transparent; color: #b3b3b8; font: italic 700 12px/1 'Racer Display', sans-serif; text-transform: uppercase; white-space: nowrap; }
.fuel__option + .fuel__option { border-left: 1px solid #ffffff30; }
.fuel__option.on { background: #ffffff1f; color: #fff; }
.fuel__option.on::after { content: ''; position: absolute; left: 0; right: 0; bottom: 0; height: 3px; background: #e3122a; }
.fuel__option:disabled { opacity: .45; }
.fuel__minutes { justify-content: space-between; padding: 0 2px; }
.fuel__step, .fuel__value { display: grid; place-items: center; height: 28px; padding: 0 4px; border: 0; background: transparent; color: inherit; font: inherit; }
.fuel__step { width: 28px; }
.fuel__value { flex: 1; font-variant-numeric: tabular-nums; }
</style>
