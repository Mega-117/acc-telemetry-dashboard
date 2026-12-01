<script setup lang="ts">
// PIP-777: the tyre engineer's proposals in Ctrl+K (first demo, layout approved by the user 27/11).
// Grid: compound, cold pressures, ducts, fuel, rules the game does not export. Race: the next stop,
// applied to the pit MFD by the id the driver saw (engineer:apply-stop).
import { computed, onBeforeUnmount, onMounted, ref, watch } from 'vue'
import { LoaderCircle, Lock, Wrench } from '@lucide/vue'
import type { BoxPressures, DuctAdvice, TyreEngineerViewModel } from '~/services/overlay/tyreEngineerViewModel'
import type { GridApplyResult } from '~/services/overlay/tyreEngineerViewModel'
import { ductAdviceText, ductText, engineerEmptyText, fuelSplitText, gridApplyOutcome, hotText, normalizeBoxPressures, normalizeDuctAdvice, psiText, racePlanText, repairText, STOP_REASON_TEXT } from '~/services/overlay/tyreEngineerViewModel'

interface EngineerApi {
  engineerSetRules?: (rules: Record<string, boolean | null>) => Promise<{ ok?: boolean, reason?: string } | undefined>
  engineerApplyStop?: (request: { proposalId: string, withTyres: boolean | null, parts?: { tyres: boolean, fuel: boolean, repair: boolean } | null, cold: number[] | null }) => Promise<{ status?: string, reason?: string, code?: string } | undefined>
  engineerApplyGrid?: (request: { proposalId: string, cold: number[] | null, keepDucts?: boolean }) => Promise<(GridApplyResult & { code?: string }) | undefined>
  engineerDucts?: () => Promise<{ ok?: boolean, advice?: unknown, reason?: string, box?: { grid?: unknown, gridKeep?: unknown, stop?: unknown } } | undefined>
  engineerSetupKnown?: () => Promise<{ ok?: boolean, ducts?: { front?: number, rear?: number } | null, ductsSource?: string | null,
    pads?: { front?: number, rear?: number } | null } | undefined>
  engineerReadDucts?: () => Promise<{ ok?: boolean, reason?: string } | undefined>
  engineerDeclineStop?: () => Promise<unknown>
}
// popup (user 01/12 evening): opened by Sara's stop proposal over whatever Ctrl+K showed; only the stop, with
// Conferma / No, and `done` brings the previous screen back.
const props = defineProps<{ engineer: TyreEngineerViewModel | null | undefined, api: EngineerApi | null | undefined, popup?: boolean }>()
const emit = defineEmits<{ (e: 'cancel'): void, (e: 'done'): void }>()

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
// User 29/11: "Condotti: miei" - the driver starts with his own ducts; Box sets the rest, pressures for those ducts.
const boxGridKeep = ref<BoxPressures | null>(null)
const KEEP_KEY = 'acc.box.keepDucts'
const keepDucts = ref((() => { try { return localStorage.getItem(KEEP_KEY) === '1' } catch { return false } })())
watch(keepDucts, (v) => { try { localStorage.setItem(KEEP_KEY, v ? '1' : '0') } catch { /* this window only */ } })
// Codex 29/11: "Miei" chosen stays "Miei" - with the fitted ducts unknown nothing is offered to write (never
// Box's ducts instead of the driver's).
const usingOwnDucts = computed(() => keepDucts.value)
const calculating = ref(false)
// Codex 29/11: only the newest answer counts (a slow dry answer must not overwrite a newer wet one), and the
// values follow the weather: refreshed every REFRESH_MS without blanking what is on screen.
let generation = 0
// User 01/12 evening (meteo ×48): the first "Imposta" was refused, "le pressioni sono cambiate col meteo" - the
// panel had shown 30 s old numbers. Every 5 s now (the main process caches by conditions: cheap when unchanged),
// and a change is said on the panel before the click (`changed`).
const REFRESH_MS = 5_000
async function loadDucts(fresh = true) {
  const mine = ++generation
  if (fresh) {
    ductAdvice.value = null
    ductNote.value = null
    boxGrid.value = null
    boxStop.value = null
    boxGridKeep.value = null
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
    boxGridKeep.value = normalizeBoxPressures(r?.box?.gridKeep)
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
// User 01/12 evening: a setup loaded with the panel open - "Ora sull'auto" follows it too (loadKnown).
onMounted(() => { refreshTimer = setInterval(() => { if (!busy.value) { void loadDucts(false); void loadKnown() } }, REFRESH_MS) })
onBeforeUnmount(() => { if (refreshTimer) clearInterval(refreshTimer) })
const gridCold = computed(() => (usingOwnDucts.value ? boxGridKeep.value?.cold ?? null
  : boxGrid.value?.cold ?? grid.value?.pressures?.cold ?? null))
// The numbers on screen moved since the panel showed them (weather, setup): said until the next click.
const changed = ref(false)
// (Box's own answers only: the first answer replacing the logger's figure is not a change the driver saw). Compared
// with the last numbers shown, so a new proposal id (values blanked, then reloaded) still counts (Codex review).
let lastShown: string | null = null
watch(() => JSON.stringify([boxGrid.value?.cold ?? null, boxGridKeep.value?.cold ?? null, boxStop.value?.cold ?? null]), (now) => {
  if (now === '[null,null,null]') return
  if (lastShown !== null && now !== lastShown && !busy.value) changed.value = true
  lastShown = now
})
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
  changed.value = false
  outcome.value = null
  try {
    const r = await props.api?.engineerApplyGrid?.({ proposalId: grid.value.id, cold: gridCold.value ? [...gridCold.value] : null,
      keepDucts: usingOwnDucts.value })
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

// Iniziativa 29/11 (user): Box proposes, the driver decides what the stop does: three switches preset as
// proposed; what the rules require stays on and locked.
const keep = ref<{ tyres: boolean, fuel: boolean, repair: boolean }>({ tyres: true, fuel: true, repair: true })
const locked = computed(() => ({
  tyres: !!stop.value?.tyresRequired,
  // Codex 29/11: required whenever a mandatory stop is still owed, whatever the stop's reason.
  fuel: !!(stop.value && (stop.value.reason === 'mandatory' || (props.engineer?.grid?.stops ?? 0) > 0 || stop.value.tyresRequired) && ruleValue('refuelRequired') === true),
  repair: false,
}))
const offered = computed(() => ({
  tyres: !!stop.value && (stop.value.tyres || stop.value.optionalTyreExtraS !== null),
  fuel: !!stop.value && (stop.value.fuelAddL ?? 0) > 0,
  repair: !!stop.value?.repair,
}))
// Codex 29/11: the proposal id changes with every recalculation (fuel, repair cost): the driver's choices stay;
// only a newly offered item starts as proposed.
const offeredBefore = ref({ tyres: false, fuel: false, repair: false })
watch(() => stop.value?.id, () => {
  const before = offeredBefore.value
  const now = offered.value
  keep.value = {
    tyres: before.tyres && now.tyres ? keep.value.tyres : !!stop.value?.tyres || !!stop.value?.tyresRequired,
    fuel: before.fuel && now.fuel ? keep.value.fuel : true,
    repair: before.repair && now.repair ? keep.value.repair : !!stop.value?.repair,
  }
  offeredBefore.value = { ...now }
}, { immediate: true })
function toggle(part: 'tyres' | 'fuel' | 'repair') {
  if (locked.value[part] || busy.value) return
  keep.value = { ...keep.value, [part]: !keep.value[part] }
}
const nothingToDo = computed(() => !(['tyres', 'fuel', 'repair'] as const).some(k => offered.value[k] && keep.value[k]))

async function applyStop(withTyres: boolean | null, parts: { tyres: boolean, fuel: boolean, repair: boolean } | null = null) {
  if (parts) parts = { tyres: parts.tyres || locked.value.tyres, fuel: parts.fuel || locked.value.fuel, repair: parts.repair }
  if (!stop.value || busy.value) return
  busy.value = true
  working.value = 'Box sta impostando la sosta nell\'MFD…'
  changed.value = false
  outcome.value = null
  try {
    const r = await props.api?.engineerApplyStop?.({ proposalId: stop.value.id, withTyres, parts, cold: stopCold.value ? [...stopCold.value] : null })
    const ok = r?.status === 'applied' || r?.status === 'verified' || r?.status === 'completed'
    outcome.value = { text: ok ? 'Sosta impostata nell\'MFD.' : (r?.reason || 'Sosta non impostata.'), tone: ok ? 'ok' : 'error' }
    if (r?.code === 'pressures-changed') void loadDucts(true)
    // Pop-up (user 01/12 evening): once the stop is set up, back to the screen that was open, after the outcome is read.
    if (ok && props.popup) setTimeout(() => emit('done'), DONE_AFTER_MS)
  } catch (error: unknown) {
    outcome.value = { text: error instanceof Error && error.message ? error.message : 'Sosta non impostata.', tone: 'error' }
  } finally {
    busy.value = false
    working.value = null
  }
}
const DONE_AFTER_MS = 1500
// "No" to Sara's proposal (user 01/12 evening): Sara does not talk about this stop again; back to the previous screen.
async function declineStop() {
  if (busy.value) return
  try { await props.api?.engineerDeclineStop?.() } catch { /* the driver's no still closes the pop-up */ }
  emit('done')
}
</script>

<template>
  <section class="box" aria-label="Box: gomme, pressioni, condotti, benzina e riparazioni">
    <header class="box__head">
      <strong class="box__title"><Wrench :size="18" aria-hidden="true" />Box</strong>
      <button type="button" class="box__close" data-overlay-wheel-action="engineer-close" @click="emit('cancel')">Chiudi</button>
    </header>

    <p v-if="working || calculating" class="box__status" role="status" aria-live="polite">
      <LoaderCircle :size="16" class="box__spin" aria-hidden="true" />{{ working || 'Calcolo…' }}
    </p>

    <p v-if="!grid && !stop" class="box__quiet">{{ engineerEmptyText(engineer) }}</p>

    <article v-if="grid && !popup" class="box__card">
      <p class="box__kicker">Partenza</p>
      <p class="box__hero">{{ grid.compound === 'WET' ? 'Bagnato' : 'Asciutto' }}<span v-if="grid.fuelStartL !== null"> · {{ grid.fuelStartL }} L</span></p>
      <p v-if="racePlanText(grid.plan)" class="box__plan">{{ racePlanText(grid.plan) }}</p>
      <p v-if="fuelSplitText(grid)" class="box__meta">{{ fuelSplitText(grid) }}</p>
      <div v-if="gridCold" class="box__psi" aria-label="Pressioni a freddo">
        <span>{{ psiText(gridCold[0]) }}</span><span>{{ psiText(gridCold[1]) }}</span>
        <span>{{ psiText(gridCold[2]) }}</span><span>{{ psiText(gridCold[3]) }}</span>
      </div>
      <p class="box__meta">
        <template v-if="usingOwnDucts && known.ducts">Condotti tuoi {{ known.ducts.front }}/{{ known.ducts.rear }}</template>
        <template v-else>
          <template v-if="ductAdvice">Condotti {{ ductAdvice.front.duct }}/{{ ductAdvice.rear.duct }}</template>
          <template v-if="known.ducts">{{ ductAdvice ? ' · ora ' : 'Condotti ora ' }}{{ known.ducts.front }}/{{ known.ducts.rear }}</template>
        </template>
        <template v-if="grid.stops"> · {{ grid.stops }} {{ grid.stops === 1 ? 'sosta' : 'soste' }}</template>
      </p>
      <div v-if="boxGridKeep || keepDucts" class="box__seg" role="group" aria-label="Condotti">
        <span>Condotti</span>
        <button type="button" :class="{ on: !keepDucts }" :aria-pressed="!keepDucts" data-overlay-wheel-action="engineer-ducts-box" @click="keepDucts = false">Box</button>
        <button type="button" :class="{ on: keepDucts }" :aria-pressed="keepDucts" data-overlay-wheel-action="engineer-ducts-mine" @click="keepDucts = true">Miei</button>
      </div>
      <div v-if="grid.stops && !engineer?.rulesFromGame" class="box__ask">
        <span>Rifornimento obbligatorio</span>
        <button type="button" :class="{ on: ruleValue('refuelRequired') === true }" data-overlay-wheel-action="engineer-refuel-yes" @click="setRule('refuelRequired', true)">Sì</button>
        <button type="button" :class="{ on: ruleValue('refuelRequired') === false }" data-overlay-wheel-action="engineer-refuel-no" @click="setRule('refuelRequired', false)">No</button>
        <span>Cambio gomme obbligatorio</span>
        <button type="button" :class="{ on: ruleValue('tyreChangeRequired') === true }" data-overlay-wheel-action="engineer-tyres-yes" @click="setRule('tyreChangeRequired', true)">Sì</button>
        <button type="button" :class="{ on: ruleValue('tyreChangeRequired') === false }" data-overlay-wheel-action="engineer-tyres-no" @click="setRule('tyreChangeRequired', false)">No</button>
      </div>
      <p v-if="usingOwnDucts && !boxGridKeep && !calculating" class="box__meta">Condotti montati non letti: pressioni per i tuoi condotti non calcolate.</p>
      <button type="button" class="box__go" :disabled="busy || calculating || (usingOwnDucts && !boxGridKeep)" data-overlay-wheel-action="engineer-grid-apply" @click="applyGrid">Imposta</button>
    </article>

    <article v-if="stop" class="box__card" :class="{ 'box__card--urgent': stop.rientra }">
      <p class="box__kicker">{{ popup ? 'Sara propone la sosta' : stop.rientra ? 'Rientra ai box' : 'Sosta' }} · {{ STOP_REASON_TEXT[stop.reason] || stop.reason }}</p>
      <div class="box__parts" role="group" aria-label="Cosa fa la sosta">
        <!-- User 29/11: what the rules require is shown as such (lock, "obbligatorio"), not as a choice that
             cannot be undone; the driver swap is left out of Box (Box is for the driver racing alone). -->
        <button v-if="offered.tyres" type="button" class="box__part" :class="{ on: keep.tyres, locked: locked.tyres }" :aria-pressed="keep.tyres"
                :aria-disabled="locked.tyres" data-overlay-wheel-action="engineer-part-tyres" @click="toggle('tyres')">
          <b>Gomme<Lock v-if="locked.tyres" :size="12" aria-hidden="true" /></b>
          <span>{{ stop.compound === 'WET' ? 'bagnato' : 'asciutto' }}<template v-if="stopCold"> · {{ psiText(stopCold[0]) }}</template></span>
          <em v-if="locked.tyres">obbligatorio</em>
        </button>
        <button v-if="offered.fuel" type="button" class="box__part" :class="{ on: keep.fuel, locked: locked.fuel }" :aria-pressed="keep.fuel"
                :aria-disabled="locked.fuel" data-overlay-wheel-action="engineer-part-fuel" @click="toggle('fuel')">
          <b>Benzina<Lock v-if="locked.fuel" :size="12" aria-hidden="true" /></b><span>+{{ stop.fuelAddL }} L</span>
          <em v-if="locked.fuel">obbligatorio</em>
        </button>
        <button v-if="offered.repair" type="button" class="box__part" :class="{ on: keep.repair }" :aria-pressed="keep.repair"
                data-overlay-wheel-action="engineer-part-repair" @click="toggle('repair')">
          <b>Riparazione</b><span>{{ repairText(stop) }}</span>
        </button>
      </div>
      <!-- User 01/12 evening: Sara's proposal is confirmed here, Conferma / No; OK on the wheel presses the selected
           button (main.js leaves the OK to the panel while Ctrl+K is open). -->
      <div class="box__answer" :class="{ 'box__answer--two': popup }">
        <button type="button" class="box__go" :disabled="busy || calculating || nothingToDo" data-overlay-wheel-action="engineer-stop-confirm"
                @click="applyStop(null, { ...keep })">{{ popup ? 'Conferma' : 'Imposta' }}</button>
        <button v-if="popup" type="button" class="box__go box__go--no" :disabled="busy" data-overlay-wheel-action="engineer-stop-decline"
                @click="declineStop">No</button>
      </div>
      <p v-if="!popup" class="box__meta">Scorciatoia: con il pannello chiuso, OK sul volante conferma la sosta che Sara ha chiesto.</p>
    </article>

    <p v-if="changed" class="box__outcome box__outcome--warn" role="status" aria-live="polite">Valori aggiornati col meteo o col setup: controllali prima di impostare.</p>

    <p v-if="outcome" class="box__outcome" :class="`box__outcome--${outcome.tone}`" role="status" aria-live="polite">{{ outcome.text }}</p>
  </section>
</template>
<style scoped>
.box { display: grid; gap: 14px; font-size: 14px; }
.box__head { display: flex; justify-content: space-between; align-items: center; }
.box__title { display: inline-flex; align-items: center; gap: 8px; font-size: 17px; }
.box__close { background: none; border: 0; opacity: .7; padding: 4px 8px; }
.box__status { display: flex; align-items: center; gap: 8px; margin: 0; opacity: .8; }
.box__spin { animation: box-spin 1s linear infinite; }
@keyframes box-spin { to { transform: rotate(360deg); } }
.box__quiet { margin: 0; opacity: .7; }
.box__card { display: grid; gap: 12px; padding: 16px; border-radius: 14px; background: rgba(255, 255, 255, .05); }
.box__card--urgent { box-shadow: inset 0 0 0 2px #e5484d; }
.box__kicker { margin: 0; font-size: 12px; letter-spacing: .06em; text-transform: uppercase; opacity: .6; }
.box__hero { margin: 0; font-size: 24px; font-weight: 700; }
.box__psi { display: grid; grid-template-columns: repeat(2, max-content); gap: 4px 28px; font-size: 22px; font-weight: 600; font-variant-numeric: tabular-nums; }
.box__plan { margin: 0; font-size: 15px; font-weight: 600; }
.box__meta { margin: 0; opacity: .7; }
.box__ask { display: grid; grid-template-columns: 1fr auto auto; gap: 8px; align-items: center; }
.box__ask button { min-width: 48px; min-height: 36px; border-radius: 10px; }
.box__ask button.on { outline: 2px solid #e5484d; }
.box__seg { display: grid; grid-template-columns: 1fr auto auto; gap: 8px; align-items: center; }
.box__seg span { opacity: .7; }
.box__seg button { min-width: 64px; min-height: 36px; border-radius: 10px; opacity: .55; }
.box__seg button.on { opacity: 1; outline: 2px solid #e5484d; }
.box__parts { display: grid; grid-template-columns: repeat(2, 1fr); gap: 8px; }
.box__part { display: grid; gap: 2px; padding: 12px 10px; border-radius: 12px; text-align: left; opacity: .45; border: 1px solid rgba(255, 255, 255, .15); }
.box__part.on { opacity: 1; border-color: #e5484d; }
.box__part.locked { cursor: default; opacity: 1; border-color: transparent; background: rgba(255, 255, 255, .1); }
.box__part b { display: inline-flex; align-items: center; gap: 6px; }
.box__part span { font-size: 12px; opacity: .75; }
.box__part em { font-style: normal; font-size: 11px; letter-spacing: .04em; text-transform: uppercase; opacity: .6; }
.box__go { min-height: 52px; border-radius: 12px; font-size: 17px; font-weight: 700; }
.box__answer { display: grid; gap: 8px; }
.box__answer--two { grid-template-columns: 2fr 1fr; }
.box__go--no { opacity: .8; }
.box__outcome { margin: 0; }
.box__outcome--error { color: #ff8b8b; }
.box__outcome--ok { color: #7ee2a8; }
.box__outcome--warn { color: #ffd27a; }
</style>