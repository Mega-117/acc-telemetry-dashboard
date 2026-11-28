<script setup lang="ts">
// PIP-777: the tyre engineer's proposals in Ctrl+K (first demo, layout approved by the user 27/11).
// Grid: compound, cold pressures, ducts, fuel, rules the game does not export. Race: the next stop,
// applied to the pit MFD by the id the driver saw (engineer:apply-stop).
import { computed, onBeforeUnmount, onMounted, ref, watch } from 'vue'
import { LoaderCircle, Wrench } from '@lucide/vue'
import type { BoxPressures, DuctAdvice, TyreEngineerViewModel } from '~/services/overlay/tyreEngineerViewModel'
import type { GridApplyResult } from '~/services/overlay/tyreEngineerViewModel'
import { ductAdviceText, ductText, engineerEmptyText, gridApplyOutcome, hotText, normalizeBoxPressures, normalizeDuctAdvice, psiText, repairText, STOP_REASON_TEXT } from '~/services/overlay/tyreEngineerViewModel'

interface EngineerApi {
  engineerSetRules?: (rules: Record<string, boolean | null>) => Promise<{ ok?: boolean, reason?: string } | undefined>
  engineerApplyStop?: (request: { proposalId: string, withTyres: boolean | null, cold: number[] | null }) => Promise<{ status?: string, reason?: string, code?: string } | undefined>
  engineerApplyGrid?: (request: { proposalId: string, cold: number[] | null }) => Promise<(GridApplyResult & { code?: string }) | undefined>
  engineerDucts?: () => Promise<{ ok?: boolean, advice?: unknown, reason?: string, box?: { grid?: unknown, stop?: unknown } } | undefined>
  engineerSetupKnown?: () => Promise<{ ok?: boolean, ducts?: { front?: number, rear?: number } | null, ductsSource?: string | null,
    pads?: { front?: number, rear?: number } | null } | undefined>
  engineerReadDucts?: () => Promise<{ ok?: boolean, reason?: string } | undefined>
}
const props = defineProps<{ engineer: TyreEngineerViewModel | null | undefined, api: EngineerApi | null | undefined }>()
const emit = defineEmits<{ (e: 'cancel'): void }>()

const busy = ref(false)
// What Box is doing now, shown with the spinner (user 28/11: "manca un effetto di loading").
const working = ref<string | null>(null)
const outcome = ref<{ text: string, tone: 'ok' | 'error' } | null>(null)
const grid = computed(() => props.engineer?.grid ?? null)
const stop = computed(() => props.engineer?.stop ?? null)
const compoundText = (c: string) => (c === 'WET' ? 'BAGNATO' : 'ASCIUTTO')

// Answers kept here as well: two quick clicks must not overwrite each other with the older telemetry (Codex 27/11).
const answered = ref<{ refuelRequired: boolean | null, tyreChangeRequired: boolean | null }>({ refuelRequired: null, tyreChangeRequired: null })
const ruleValue = (key: 'refuelRequired' | 'tyreChangeRequired') => answered.value[key] ?? props.engineer?.[key] ?? null
async function setRule(key: 'refuelRequired' | 'tyreChangeRequired', value: boolean) {
  const rules = { refuelRequired: ruleValue('refuelRequired'), tyreChangeRequired: ruleValue('tyreChangeRequired'), [key]: value }
  answered.value = rules
  const r = await props.api?.engineerSetRules?.(rules)
  outcome.value = r?.ok ? null : { text: r?.reason || 'Regole non salvate.', tone: 'error' }
}

// Brake ducts simulated by the app for slicks (game brake and tyre physics); wets keep the logger's rule.
const ductAdvice = ref<DuctAdvice | null>(null)
const ductNote = ref<string | null>(null)
// Box (29/11): the pressures Box will write, grid and stop, computed by the app with the ducts.
const boxGrid = ref<BoxPressures | null>(null)
const boxStop = ref<BoxPressures | null>(null)
const calculating = ref(false)
// Codex 29/11: only the newest answer counts (a slow dry answer must not overwrite a newer wet one), and the
// values follow the weather: refreshed every REFRESH_MS without blanking what is on screen.
let generation = 0
const REFRESH_MS = 30_000
async function loadDucts(fresh = true) {
  const mine = ++generation
  if (fresh) {
    ductAdvice.value = null
    ductNote.value = null
    boxGrid.value = null
    boxStop.value = null
  }
  if ((!grid.value && !stop.value) || !props.api?.engineerDucts) {
    calculating.value = false                 // Codex 29/11: never left "calculating" when the proposal is gone
    return
  }
  if (fresh) calculating.value = true
  try {
    const r = await props.api.engineerDucts()
    if (mine !== generation) return
    ductAdvice.value = r?.ok ? normalizeDuctAdvice(r.advice) : null
    boxGrid.value = normalizeBoxPressures(r?.box?.grid)
    boxStop.value = normalizeBoxPressures(r?.box?.stop)
    ductNote.value = ductAdvice.value ? null : (r?.reason || 'Condotti non calcolati.')
  } catch {
    if (mine === generation) ductNote.value = 'Condotti non calcolati.'
  } finally {
    if (mine === generation) calculating.value = false
  }
}
watch(() => `${grid.value?.id ?? ''}|${stop.value?.id ?? ''}`, () => loadDucts(true), { immediate: true })
let refreshTimer: ReturnType<typeof setInterval> | null = null
onMounted(() => { refreshTimer = setInterval(() => { if (!busy.value) void loadDucts(false) }, REFRESH_MS) })
onBeforeUnmount(() => { if (refreshTimer) clearInterval(refreshTimer) })
const gridCold = computed(() => boxGrid.value?.cold ?? grid.value?.pressures?.cold ?? null)
const gridHot = computed(() => boxGrid.value?.expectedHot ?? grid.value?.pressures?.expectedHot ?? null)
const stopCold = computed(() => boxStop.value?.cold ?? stop.value?.pressures?.cold ?? null)

// PIP-777 (user 27/11): the ducts and pads on the car, without opening the Setup: pads from the telemetry,
// ducts remembered from every read of the app, or read now by the app (read-only) with one press.
const known = ref<{ ducts: { front: number, rear: number } | null, guessed: boolean, pads: { front: number, rear: number } | null }>({ ducts: null, guessed: false, pads: null })
const int = (v: unknown) => (typeof v === 'number' && Number.isInteger(v) ? v : null)
async function loadKnown() {
  try {
    const r = await props.api?.engineerSetupKnown?.()
    const d = r?.ducts, p = r?.pads
    known.value = {
      ducts: int(d?.front) !== null && int(d?.rear) !== null ? { front: d!.front!, rear: d!.rear! } : null,
      guessed: r?.ductsSource === 'stimati',
      pads: int(p?.front) !== null && int(p?.rear) !== null ? { front: p!.front!, rear: p!.rear! } : null,
    }
  } catch { /* shown as unknown */ }
}
watch(() => grid.value?.id ?? stop.value?.id, loadKnown, { immediate: true })
async function readDucts() {
  if (busy.value) return
  busy.value = true
  working.value = 'Box sta leggendo i condotti…'
  outcome.value = null
  try {
    const r = await props.api?.engineerReadDucts?.()
    outcome.value = r?.ok ? null : { text: r?.reason || 'Condotti non letti.', tone: 'error' }
    await loadKnown()
  } finally {
    busy.value = false
    working.value = null
  }
}
const ductLine = computed(() => (ductAdvice.value ? ductAdviceText(ductAdvice.value) : null))

async function applyGrid() {
  if (!grid.value || busy.value) return
  busy.value = true
  working.value = 'Box sta impostando il setup…'
  outcome.value = null
  try {
    const r = await props.api?.engineerApplyGrid?.({ proposalId: grid.value.id, cold: gridCold.value ? [...gridCold.value] : null })
    outcome.value = gridApplyOutcome(r, grid.value)
    if (r?.code === 'pressures-changed') void loadDucts(true)
  } catch (error: unknown) {
    outcome.value = { text: error instanceof Error && error.message ? error.message : 'Setup non impostato.', tone: 'error' }
  } finally {
    busy.value = false
    working.value = null
    // 28/11: the ducts just written and read back are the car's now; "Ora sull'auto" says so at once.
    await loadKnown()
  }
}

async function applyStop(withTyres: boolean | null) {
  if (!stop.value || busy.value) return
  busy.value = true
  working.value = 'Box sta impostando la sosta nell\'MFD…'
  outcome.value = null
  try {
    const r = await props.api?.engineerApplyStop?.({ proposalId: stop.value.id, withTyres, cold: stopCold.value ? [...stopCold.value] : null })
    const ok = r?.status === 'applied' || r?.status === 'verified' || r?.status === 'completed'
    outcome.value = { text: ok ? 'Sosta impostata nell\'MFD.' : (r?.reason || 'Sosta non impostata.'), tone: ok ? 'ok' : 'error' }
    if (r?.code === 'pressures-changed') void loadDucts(true)
  } catch (error: unknown) {
    outcome.value = { text: error instanceof Error && error.message ? error.message : 'Sosta non impostata.', tone: 'error' }
  } finally {
    busy.value = false
    working.value = null
  }
}
</script>

<template>
  <section class="engineer" aria-label="Box: gomme, pressioni, condotti, benzina e riparazioni">
    <header class="engineer__head">
      <strong class="engineer__title"><Wrench :size="18" aria-hidden="true" />Box</strong>
      <button type="button" class="engineer__back" data-overlay-wheel-action="engineer-close" @click="emit('cancel')">Torna al pannello</button>
    </header>

    <p v-if="working || calculating" class="engineer__working" role="status" aria-live="polite">
      <LoaderCircle :size="16" class="engineer__spin" aria-hidden="true" />{{ working || 'Box sta calcolando condotti e pressioni…' }}
    </p>

    <p v-if="!grid && !stop" class="engineer__empty">{{ engineerEmptyText(engineer) }}</p>

    <div v-if="grid" class="engineer__card">
      <h3>Partenza</h3>
      <dl>
        <dt>Mescola</dt><dd><b>{{ compoundText(grid.compound) }}</b></dd>
        <template v-if="gridCold">
          <dt>Pressioni</dt>
          <dd>
            <span class="engineer__psi">
              <span>{{ psiText(gridCold[0]) }}</span><span>{{ psiText(gridCold[1]) }}</span>
              <span>{{ psiText(gridCold[2]) }}</span><span>{{ psiText(gridCold[3]) }}</span>
            </span>
            <small v-if="gridHot" class="engineer__sub">{{ hotText(gridHot) }}</small>
          </dd>
        </template>
        <template v-if="ductLine">
          <dt>Condotti</dt>
          <dd>{{ ductLine.value }} <small class="engineer__sub">{{ ductLine.why }}</small></dd>
        </template>
        <template v-else-if="grid.ducts">
          <dt>Condotti</dt>
          <dd>{{ ductText(grid.ducts.front) }} davanti, {{ ductText(grid.ducts.rear) }} dietro <small class="engineer__sub">{{ ductNote ? `stima incerta · ${ductNote}` : 'stima incerta' }}</small></dd>
        </template>
        <dt>Benzina</dt>
        <dd>
          <b>{{ grid.fuelStartL !== null ? `${grid.fuelStartL} L` : '—' }}</b>
          <small v-if="grid.fuelStartL !== null && grid.fuelLaps !== null" class="engineer__sub">{{ grid.fuelLaps }} giri{{ grid.fuelCappedByTank ? ', serbatoio pieno' : '' }}</small>
        </dd>
        <dt>Ora sull'auto</dt>
        <dd>
          <template v-if="known.ducts">condotti {{ known.ducts.front }} davanti, {{ known.ducts.rear }} dietro
            <small v-if="known.guessed">stimati dai freni</small></template>
          <template v-else>condotti non ancora letti
            <button type="button" class="engineer__inline" data-overlay-wheel-action="engineer-read-ducts" :disabled="busy" @click="readDucts">Leggi</button>
          </template>
          <small v-if="known.pads" class="engineer__sub">pastiglie {{ known.pads.front }}/{{ known.pads.rear }}</small>
        </dd>
        <dt>Soste</dt><dd>{{ grid.stops === null ? 'non indicate dal gioco' : grid.stops === 0 ? 'nessuna obbligatoria' : `${grid.stops} obbligatorie` }}</dd>
      </dl>
      <div class="engineer__rules">
        <span>Rifornimento obbligatorio?</span>
        <button type="button" :class="{ on: ruleValue('refuelRequired') === true }" data-overlay-wheel-action="engineer-refuel-yes" @click="setRule('refuelRequired', true)">Sì</button>
        <button type="button" :class="{ on: ruleValue('refuelRequired') === false }" data-overlay-wheel-action="engineer-refuel-no" @click="setRule('refuelRequired', false)">No</button>
        <span>Cambio gomme obbligatorio?</span>
        <button type="button" :class="{ on: ruleValue('tyreChangeRequired') === true }" data-overlay-wheel-action="engineer-tyres-yes" @click="setRule('tyreChangeRequired', true)">Sì</button>
        <button type="button" :class="{ on: ruleValue('tyreChangeRequired') === false }" data-overlay-wheel-action="engineer-tyres-no" @click="setRule('tyreChangeRequired', false)">No</button>
      </div>
      <div class="engineer__actions">
        <button type="button" class="engineer__main" :disabled="busy || calculating" data-overlay-wheel-action="engineer-grid-apply" @click="applyGrid">Imposta nel setup</button>
      </div>
      <p class="engineer__note">Mescola, condotti, pressioni e benzina, dal menu pausa in griglia o ai box.</p>
    </div>

    <div v-if="stop" class="engineer__card" :class="{ 'engineer__card--urgent': stop.rientra }">
      <h3>{{ stop.rientra ? 'Rientra ai box' : 'Prossima sosta' }}</h3>
      <p class="engineer__reason">{{ STOP_REASON_TEXT[stop.reason] || stop.reason }}</p>
      <dl>
        <template v-if="stop.tyres || stop.optionalTyreExtraS !== null">
          <dt>Gomme</dt>
          <dd>
            <b>{{ compoundText(stop.compound) }}</b>
            <span v-if="stopCold" class="engineer__psi engineer__psi--inline">
              <span>{{ psiText(stopCold[0]) }}</span><span>{{ psiText(stopCold[1]) }}</span>
              <span>{{ psiText(stopCold[2]) }}</span><span>{{ psiText(stopCold[3]) }}</span>
            </span>
          </dd>
        </template>
        <dt>Benzina</dt><dd><b>{{ stop.fuelAddL !== null ? `+${stop.fuelAddL} L` : '—' }}</b></dd>
        <dt>Riparazioni</dt><dd>{{ repairText(stop) }}</dd>
      </dl>
      <div class="engineer__actions">
        <template v-if="!stop.tyresRequired && stop.optionalTyreExtraS !== null">
          <button type="button" class="engineer__main" :disabled="busy || calculating" data-overlay-wheel-action="engineer-stop-fuel" @click="applyStop(false)">Solo benzina</button>
          <button type="button" class="engineer__main" :disabled="busy || calculating" data-overlay-wheel-action="engineer-stop-tyres" @click="applyStop(true)">Benzina + gomme <small>+{{ Math.round(stop.optionalTyreExtraS) }} s</small></button>
        </template>
        <button v-else type="button" class="engineer__main" :disabled="busy || calculating" data-overlay-wheel-action="engineer-stop-confirm" @click="applyStop(null)">Imposta l'MFD</button>
      </div>
    </div>

    <p v-if="engineer?.stintMinutes" class="engineer__note">Con questa benzina lo stint dura circa {{ Math.round(engineer.stintMinutes) }} minuti.</p>
    <p v-if="outcome" class="engineer__outcome" :class="`engineer__outcome--${outcome.tone}`" role="status" aria-live="polite">{{ outcome.text }}</p>
  </section>
</template>

<style scoped>
.engineer { display: grid; gap: 12px; font-size: 14px; }
.engineer__head { display: flex; justify-content: space-between; align-items: center; }
.engineer__title { display: inline-flex; align-items: center; gap: 8px; font-size: 16px; }
.engineer__working { display: flex; align-items: center; gap: 8px; margin: 0; }
.engineer__spin { animation: engineer-spin 1s linear infinite; }
@keyframes engineer-spin { to { transform: rotate(360deg); } }
.engineer__card { border: 1px solid rgba(255, 255, 255, .12); border-radius: 6px; padding: 12px 14px; display: grid; gap: 10px; }
.engineer__card--urgent { border-color: #e5484d; }
.engineer__card h3 { margin: 0; font-size: 13px; text-transform: uppercase; letter-spacing: .04em; }
.engineer dl { display: grid; grid-template-columns: 104px 1fr; gap: 6px 12px; margin: 0; align-items: baseline; }
.engineer dt { opacity: .7; }
.engineer dd { margin: 0; }
.engineer__psi { display: inline-grid; grid-template-columns: repeat(2, 3.2em); gap: 2px 10px; font-variant-numeric: tabular-nums; font-weight: 600; }
.engineer__psi--inline { margin-left: 10px; vertical-align: top; }
.engineer small { opacity: .7; margin-left: 6px; }
.engineer .engineer__sub { display: block; margin-left: 0; }
.engineer__inline { margin-left: 6px; padding: 0 8px; }
.engineer__rules { display: grid; grid-template-columns: 1fr auto auto; gap: 6px; align-items: center; }
.engineer__rules button.on, .engineer__actions button:focus-visible { outline: 2px solid #e5484d; }
.engineer__actions { display: grid; grid-auto-flow: column; grid-auto-columns: 1fr; gap: 8px; }
.engineer__main { min-height: 44px; padding: 8px 14px; font-size: 15px; font-weight: 600; }
.engineer__main small { opacity: .8; margin-left: 4px; font-weight: 400; }
.engineer__note, .engineer__empty, .engineer__reason { margin: 0; opacity: .75; }
.engineer__outcome { margin: 0; }
.engineer__outcome--error { color: #ff8b8b; }
.engineer__outcome--ok { color: #7ee2a8; }
</style>
