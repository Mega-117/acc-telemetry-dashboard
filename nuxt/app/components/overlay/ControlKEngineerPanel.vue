<script setup lang="ts">
// PIP-777: the tyre engineer's proposals in Ctrl+K (first demo, layout approved by the user 27/11).
// Grid: compound, cold pressures, ducts, fuel, rules the game does not export. Race: the next stop,
// applied to the pit MFD by the id the driver saw (engineer:apply-stop).
import { computed, onBeforeUnmount, onMounted, ref, watch } from 'vue'
import { Check, ChevronLeft, ChevronRight, Fuel, LoaderCircle, RotateCcw, Wrench, X } from '@lucide/vue'
import ControlKViewHeader from '~/components/overlay/ControlKViewHeader.vue'
import type { BoxPressures, DuctAdvice, TyreEngineerViewModel } from '~/services/overlay/tyreEngineerViewModel'
import type { GridApplyResult } from '~/services/overlay/tyreEngineerViewModel'
import { labelLayout, moveStop, nearestStop, tickPositions } from '~/services/overlay/boxTimeline'
import type { BoxFuelChoice, BoxFuelPreview } from '~/services/overlay/boxFuelChoice'
import ControlKBoxFuelRow from '~/components/overlay/ControlKBoxFuelRow.vue'
import { engineerEmptyText, gridApplyOutcome, normalizeBoxPressures, normalizeDuctAdvice, psiText, startFuelForStop, STOP_REASON_TEXT } from '~/services/overlay/tyreEngineerViewModel'

interface EngineerApi {
  engineerSetRules?: (rules: Record<string, boolean | null>) => Promise<{ ok?: boolean, reason?: string } | undefined>
  engineerApplyStop?: (request: { proposalId: string, withTyres: boolean | null, parts?: { tyres: boolean, fuel: boolean, repair: boolean } | null, cold: number[] | null,
    seen?: { compound: string, tyres: boolean, repair: boolean, fuelAddL: number | null } }) => Promise<{ status?: string, reason?: string, code?: string } | undefined>
  engineerApplyGrid?: (request: { proposalId: string, cold: number[] | null, keepDucts?: boolean, startFuelL?: number, planStopsMin?: number[], ductsTarget?: { front: number, rear: number } | null, fuelChoice?: BoxFuelChoice }) => Promise<(GridApplyResult & { code?: string }) | undefined>
  engineerFuelChoice?: (o: { mode: 'auto' | 'minutes', minutes: number }) => Promise<BoxFuelPreview | undefined>
  engineerDucts?: () => Promise<{ ok?: boolean, advice?: unknown, reason?: string, box?: { grid?: unknown, gridKeep?: unknown, stop?: unknown, base?: unknown } } | undefined>
  engineerSetupKnown?: () => Promise<{ ok?: boolean, ducts?: { front?: number, rear?: number } | null, ductsSource?: string | null,
    pads?: { front?: number, rear?: number } | null } | undefined>
  engineerReadDucts?: () => Promise<{ ok?: boolean, reason?: string } | undefined>
  engineerDeclineStop?: (request: { proposalId: string }) => Promise<{ ok?: boolean, reason?: string } | undefined>
  engineerStopShown?: (request: { proposalId: string }) => Promise<{ ok?: boolean } | undefined>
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
// Review 01/12 late (Opus): the choice lives on this screen for this race - a choice remembered in the browser from
// another race locked Imposta. Until the driver chooses: his ducts when they are known (not guessed), else Box's.
const keepDucts = ref<boolean | null>(null)
function chooseDucts(mine: boolean) { keepDucts.value = mine }
const usingOwnDucts = computed(() => keepDucts.value ?? !(recommendedDucts.value && (!known.value.ducts || known.value.guessed)))
const calculating = ref(false)
// Codex 29/11: only the newest answer counts (a slow dry answer must not overwrite a newer wet one), and the
// values follow the weather: refreshed every REFRESH_MS without blanking what is on screen.
let generation = 0
// User 01/12 evening (meteo ×48): the first "Imposta" was refused, "le pressioni sono cambiate col meteo" - the
// panel had shown 30 s old numbers. Every 5 s now (the main process caches by conditions: cheap when unchanged),
// and a change is said on the panel before the click (`changed`).
const REFRESH_MS = 5_000
let inFlight = false
async function loadDucts(fresh = true) {
  // Codex round 2: a refresh waits for the one still running (each 5 s call used to cancel the previous slow one,
  // so none ever landed and "Calcolo…" stayed); a new proposal (fresh) still takes over.
  if (!fresh && inFlight) return
  inFlight = true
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
    inFlight = false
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
    if (mine === generation) { calculating.value = false; inFlight = false }
  }
}
// User 01/12: a new proposal id (fuel, weather) refreshes the numbers in place - the "Calcolo…" spinner and the blank
// values only the first time, when there is nothing to show yet.
watch(() => `${grid.value?.id ?? ''}|${stop.value?.id ?? ''}`, () => loadDucts(!boxGrid.value && !boxStop.value && !ductAdvice.value), { immediate: true })
let refreshTimer: ReturnType<typeof setInterval> | null = null
// User 01/12 evening: a setup loaded with the panel open - "Ora sull'auto" follows it too (loadKnown).
onMounted(() => { refreshTimer = setInterval(() => { if (!busy.value) { void loadDucts(false); void loadKnown() } }, REFRESH_MS) })
onBeforeUnmount(() => { if (refreshTimer) clearInterval(refreshTimer) })
// The pressures Box will write for the choice on screen (main gridPressures: the same rule as the apply).
// (no target from the system: the ducts stay either way, and the two choices have the same pressures)
const gridCold = computed(() => (usingOwnDucts.value ? boxGridKeep.value?.cold : boxGrid.value?.cold)
  ?? (!recommendedDucts.value ? boxGrid.value?.cold : null) ?? grid.value?.pressures?.cold ?? null)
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
// User 01/12 late: always both - his ducts and the system's best (the advice no longer depends on his ducts, 01/12
// late) - even when equal; "Consigliati" can be chosen only when the system computed a target (Box writes only a
// target the panel showed).
const recommendedDucts = computed(() => (ductAdvice.value ? { front: ductAdvice.value.front.duct, rear: ductAdvice.value.rear.duct } : null))
const ductChoice = computed(() => !!grid.value)
const recommendedReady = computed(() => !!recommendedDucts.value)
// Why Imposta cannot run now, said next to it (review 01/12 late: it was disabled with no reason).
const blockedReason = computed(() => {
  if (busy.value || calculating.value) return null
  if (!gridCold.value) return 'Pressioni non ancora calcolate.'
  return null
})
const ductPair = (d: { front: number, rear: number } | null) => (d ? `${d.front}/${d.rear}` : '–')

// User 01/12 evening: the race as one line of minutes - grey line, green pit window, a tick per stop. The driver
// moves each stop himself (1|2 picks it, arrows or mouse move it; rules in boxTimeline); the start litres follow the
// first stop (formation + minutes x rate). The ticks never get closer than a few pixels: only their minutes change.
const timeline = computed(() => grid.value?.timeline ?? null)
// The plan in force (the driver's once applied) and Box's own; the draft is what the driver moves now.
const plannedStops = computed(() => (timeline.value?.stopMin ?? []).map(m => Math.round(m)))
const boxStops = computed(() => (timeline.value?.boxStopMin ?? timeline.value?.stopMin ?? []).map(m => Math.round(m)))
const movedStops = ref<number[] | null>(null)
const selectedStop = ref(0)
// Review 01/12 late (Codex + Opus): the draft went back to Box's minutes at every recalculation (the proposal id
// changes with the weather): it now lives until the race changes (race_id: new with Riavvia or the next race).
watch(() => props.engineer?.raceId ?? null, () => { movedStops.value = null; selectedStop.value = 0 })
watch(plannedStops, (now) => {
  if (movedStops.value && movedStops.value.length !== now.length) movedStops.value = null
  if (movedStops.value && movedStops.value.every((m, i) => m === now[i])) movedStops.value = null
  if (selectedStop.value >= now.length) selectedStop.value = 0
})
// Moving needs the timing only (a tyre stop with no refuel moves too); the litres follow P1 when the race fuel is
// split across the stops, or (owner 06/12: 55 L with P1 moved to minute 11) when refuelling is allowed at the stops.
const canMove = computed(() => !!timeline.value && plannedStops.value.length > 0)
const fuelFollows = computed(() => !!grid.value?.fuelSplit || !!grid.value?.fuelCanSplit)
const stopMarks = computed(() => movedStops.value ?? plannedStops.value)
const sameStops = (a: number[], b: number[]) => a.length === b.length && a.every((m, i) => m === b[i])
const atBoxPlan = computed(() => sameStops(stopMarks.value, boxStops.value))
const ticks = computed(() => tickPositions(stopMarks.value, timeline.value?.raceMin ?? 1))
// Owner 06/12: labels spaced by the line's real width (stops a lap apart overlapped)
const minutesEl = ref<HTMLElement | null>(null)
const lineWidth = ref(0)
let lineObserver: ResizeObserver | null = null
watch(minutesEl, (el) => {
  lineObserver?.disconnect()
  if (!el || typeof ResizeObserver === 'undefined') return
  lineObserver = new ResizeObserver(([e]) => { lineWidth.value = e?.contentRect.width ?? 0 })
  lineObserver.observe(el)
})
onBeforeUnmount(() => lineObserver?.disconnect())
const labels = computed(() => labelLayout(ticks.value, lineWidth.value))
const pct = (m: number) => `${Math.max(0, Math.min(100, (m / (timeline.value?.raceMin || 1)) * 100))}%`
function setDraft(next: number[]) { movedStops.value = sameStops(next, plannedStops.value) ? null : next }
function moveSelected(to: number) {
  if (!canMove.value || busy.value || !timeline.value) return
  setDraft(moveStop(timeline.value, stopMarks.value, selectedStop.value, to))
}
const stepStop = (delta: number) => moveSelected((stopMarks.value[selectedStop.value] ?? 0) + delta)
function nextStop() { selectedStop.value = (selectedStop.value + 1) % Math.max(1, stopMarks.value.length) }
function resetStops() { if (!busy.value) setDraft([...boxStops.value]) }
// Mouse (review 01/12 late): a press picks the tick drawn under it (ticks are spread when close); the stop moves
// only once the pointer travels a few pixels - a click alone never moves it.
const DRAG_PX = 4
let drag: { x: number, moving: boolean } | null = null
function onTrack(event: PointerEvent, start = false) {
  if (!canMove.value || (!start && !drag)) return
  const box = (event.currentTarget as HTMLElement).getBoundingClientRect()
  if (box.width <= 0) return
  const at = ((event.clientX - box.left) / box.width) * 100
  if (start) {
    ;(event.currentTarget as HTMLElement).setPointerCapture?.(event.pointerId)
    selectedStop.value = nearestStop(labels.value.at, at)
    drag = { x: event.clientX, moving: false }
    return
  }
  if (!drag!.moving && Math.abs(event.clientX - drag!.x) < DRAG_PX) return
  drag!.moving = true
  moveSelected((at / 100) * (timeline.value?.raceMin ?? 0))
}
function endDrag() { drag = null }
// The start litres of the plan on screen: Box's / the plan in force for their own first stop, the formula for a new
// first minute; a move of P2 alone never changes them (review 01/12 late).
const startFuelShown = computed(() => {
  const t = timeline.value, first = stopMarks.value[0]
  if (!fuelFollows.value || !t || first === undefined || first === plannedStops.value[0]) return grid.value?.fuelStartL ?? null
  if (first === boxStops.value[0] && t.boxStartL) return t.boxStartL
  return startFuelForStop(t, first)
})

const fuelChoice = ref<BoxFuelChoice | null>(null)
async function applyGrid() {
  if (!grid.value || busy.value) return
  busy.value = true
  working.value = 'Box sta impostando il setup…'
  changed.value = false
  outcome.value = null
  try {
    const request: { proposalId: string, cold: number[] | null, keepDucts: boolean, startFuelL?: number, planStopsMin?: number[],
      ductsTarget?: { front: number, rear: number } | null, fuelChoice?: BoxFuelChoice } = {
      proposalId: grid.value.id, cold: gridCold.value ? [...gridCold.value] : null, keepDucts: usingOwnDucts.value }
    // Codex round 2: the target on screen goes with the click - Box writes no other ducts.
    if (!usingOwnDucts.value) request.ductsTarget = recommendedDucts.value ? { ...recommendedDucts.value } : null
    if (startFuelShown.value !== null && startFuelShown.value !== grid.value.fuelStartL) request.startFuelL = startFuelShown.value
    // owner 06/12 (decision 13): practice/qualifying - the fuel row's litres, exactly as shown
    if (grid.value.fuelNotRace && fuelChoice.value) request.fuelChoice = { ...fuelChoice.value }
    // Review 01/12 late: always the stops on screen - Box's own plan is sent as "nothing" (Box's plan), anything else
    // is the driver's (a second Imposta with nothing moved used to erase his plan and keep his fuel).
    if (stopMarks.value.length && !atBoxPlan.value) request.planStopsMin = [...stopMarks.value]
    const r = await props.api?.engineerApplyGrid?.(request)
    outcome.value = gridApplyOutcome(r, grid.value)
    if (r?.code === 'pressures-changed') void loadDucts(false)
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
// Review 01/12 late (Codex + Opus): "obbligatorio" and the lock only for what the rules require at this stop (a
// mandatory stop still owed - the logger says it); a weather change is Box's advice, the driver may turn it off.
const locked = computed(() => ({
  tyres: !!stop.value?.tyresMandatory,
  fuel: !!stop.value?.fuelMandatory && (stop.value?.fuelAddL ?? 0) > 0,
  repair: false,
}))
const offered = computed(() => ({
  tyres: !!stop.value && (stop.value.tyres || stop.value.tyresRequired || stop.value.optionalTyreExtraS !== null),
  fuel: !!stop.value && (stop.value.fuelAddL ?? 0) > 0,
  // damage on the car: the driver may repair it even when Box does not advise it (preset to Box's advice)
  repair: !!stop.value && (stop.value.repair || stop.value.repairAvailable),
}))
// Codex 29/11: the proposal id changes with every recalculation (fuel, repair cost): the driver's choices stay;
// only a newly offered item starts as proposed.
const offeredBefore = ref({ tyres: false, fuel: false, repair: false })
watch(() => stop.value?.id, () => {
  const before = offeredBefore.value
  const now = offered.value
  keep.value = {
    tyres: before.tyres && now.tyres ? keep.value.tyres : !!stop.value?.tyres || !!stop.value?.tyresRequired,
    // (end-of-day review 01/12: a fuel the stop does not offer is never kept on - it blocked tyre-only stops)
    fuel: before.fuel && now.fuel ? keep.value.fuel : now.fuel,
    repair: before.repair && now.repair ? keep.value.repair : !!stop.value?.repair,
  }
  offeredBefore.value = { ...now }
}, { immediate: true })
function toggle(part: 'tyres' | 'fuel' | 'repair') {
  if (!offered.value[part] || locked.value[part] || busy.value) return
  keep.value = { ...keep.value, [part]: !keep.value[part] }
}
// (a mandatory stop with nothing to change is not "nothing to do": Imposta clears the MFD for it - stop_only)
const nothingToDo = computed(() => !stop.value?.stopOnly && !(['tyres', 'fuel', 'repair'] as const).some(k => offered.value[k] && keep.value[k]))
// Live 01/12 + review (Codex, Opus): Imposta waits for the pressures BOX will write (a wet stop gets them at once,
// no duct simulation), shown "busy" - never disabled, so the wheel selection stays on it (it fell on Rifiuta, or
// on the tyres tile where OK would have turned the tyres off). Pressing it before they are there does nothing.
const stopReady = computed(() => !busy.value && !nothingToDo.value && (!keep.value.tyres || !!boxStop.value?.cold))
// The four pressures written, said when ACC's MFD minimum holds them (the target is then out of reach).
const MFD_MIN_PSI = 20.4
// Codex 02/12: a refuel the rules require with the consumption not measured yet - Box cannot set it, the driver can.
const fuelUnknownMandatory = computed(() => !!stop.value?.fuelMandatory && stop.value.fuelAddL == null)
// Owner 05/12 (test drive: Sara said "conferma" while this was still calculating): opened by Sara's question, the
// panel asks for "ecco la sosta. conferma se va bene." once the stop is calculated - once per popup.
// (Codex 05/12: never with Apply hidden - a required refuel with unknown litres; a refused id - the litres moved -
// leaves the next id free to ask)
let shownAsked = false
watch(() => (props.popup && stopReady.value && !fuelUnknownMandatory.value && stop.value?.id) || null, async (id) => {
  if (!id || shownAsked) return
  shownAsked = true
  let ok = false
  try { ok = (await props.api?.engineerStopShown?.({ proposalId: id }))?.ok === true } catch { ok = false }
  if (!ok) shownAsked = false
}, { immediate: true })
const stopAtMinimum = computed(() => !!boxStop.value?.cold?.some(p => p <= MFD_MIN_PSI))

async function applyStop(withTyres: boolean | null, parts: { tyres: boolean, fuel: boolean, repair: boolean } | null = null) {
  if (parts) parts = { tyres: parts.tyres || locked.value.tyres, fuel: parts.fuel || locked.value.fuel, repair: parts.repair }
  if (!stop.value || busy.value || !stopReady.value) return
  busy.value = true
  working.value = 'Box sta impostando la sosta nell\'MFD…'
  changed.value = false
  outcome.value = null
  try {
    // (what the driver saw: a stop whose litres moved a little meanwhile is still his - main currentStop)
    const seen = { compound: stop.value.compound, tyres: stop.value.tyres, repair: stop.value.repair, fuelAddL: stop.value.fuelAddL }
    const r = await props.api?.engineerApplyStop?.({ proposalId: stop.value.id, withTyres, parts, cold: stopCold.value ? [...stopCold.value] : null, seen })
    const ok = r?.status === 'applied' || r?.status === 'verified' || r?.status === 'completed'
    outcome.value = { text: ok ? 'Sosta impostata nell\'MFD.' : (r?.reason || 'Sosta non impostata.'), tone: ok ? 'ok' : 'error' }
    if (r?.code === 'pressures-changed') void loadDucts(false)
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
  if (busy.value || !stop.value) return
  // Review 01/12 late (Codex): the refusal is for the stop on screen, and said only once it is recorded.
  let r: { ok?: boolean, reason?: string } | undefined
  try { r = await props.api?.engineerDeclineStop?.({ proposalId: stop.value.id }) } catch { r = { ok: false } }
  if (!r?.ok) { outcome.value = { text: r?.reason || 'Rifiuto non registrato: riprova.', tone: 'error' }; return }
  // On the Box screen the driver opened (user 01/12: Rifiuta there too) the screen stays, with the outcome said.
  if (props.popup) emit('done')
  else outcome.value = { text: 'Sosta rifiutata: Sara non ne parla più.', tone: 'ok' }
}
</script>

<template>
  <!-- User 01/12 evening (mock V4, "proviamo"): one language for the whole Box screen -
       yellow border = where the wheel is (global selector); green row with a check = this is done; chosen option =
       white border with a red bar; main action = Racer Core red; secondary = outline only. -->
  <section class="box" :class="{ 'box--popup': popup }" aria-label="Box: gomme, pressioni, condotti, benzina e riparazioni">
    <h2 v-if="popup" class="box__popup-title">Sosta proposta<small v-if="stop">{{ STOP_REASON_TEXT[stop.reason] || stop.reason }}</small></h2>
    <ControlKViewHeader v-else :title="grid ? 'Box · Partenza' : stop ? 'Box · Sosta' : 'Box'"
                        :subtitle="!grid && stop ? (STOP_REASON_TEXT[stop.reason] || stop.reason) : null" action="engineer-close" :disabled="busy" @back="emit('cancel')" />

    <!-- Night 06/12 (live): in the pop-up the line keeps its place when the calculation ends - it vanished, Applica
         jumped 26 px up and a click given that moment landed under it (the question was asked again a lap later). -->
    <p v-if="popup || working || calculating" class="box__status" :class="{ 'box__status--idle': !(working || calculating) }"
       role="status" aria-live="polite">
      <LoaderCircle :size="16" class="box__spin" aria-hidden="true" />{{ working || 'Calcolo…' }}
    </p>

    <p v-if="!grid && !stop" class="box__quiet">{{ engineerEmptyText(engineer) }}</p>

    <div v-if="grid && !popup" class="box__block">
      <!-- What Box will write: plain lines, not buttons (user 01/12 evening). -->
      <dl class="box__facts">
        <div class="box__fact">
          <dt><svg class="box__tyre" viewBox="0 0 24 24" aria-hidden="true"><circle cx="12" cy="12" r="9.5" stroke-width="3" /><circle cx="12" cy="12" r="4" stroke-width="1.8" /></svg>Gomme</dt>
          <dd>{{ grid.compound === 'WET' ? 'Bagnato' : 'Asciutto' }}</dd>
        </div>
        <div v-if="startFuelShown !== null" class="box__fact">
          <dt><Fuel :size="20" aria-hidden="true" />Benzina</dt>
          <dd>{{ startFuelShown }} L</dd>
        </div>
      </dl>
      <p v-if="gridCold" class="box__psi" aria-label="Pressioni a freddo">
        <span>{{ psiText(gridCold[0]) }}</span><span>{{ psiText(gridCold[1]) }}</span>
        <span>{{ psiText(gridCold[2]) }}</span><span>{{ psiText(gridCold[3]) }}</span>
      </p>

      <ControlKBoxFuelRow v-if="grid.fuelNotRace" :preview="api?.engineerFuelChoice" @choice="fuelChoice = $event" />
      <div v-if="timeline && stopMarks.length" class="box__soste">
        <div class="box__soste-head">
          <span class="box__label">Soste</span>
          <span v-if="canMove" class="box__soste-tools">
            <button v-if="stopMarks.length > 1" type="button" class="box__icon box__icon--pick" :aria-label="`Sposta il pit ${selectedStop + 1}`"
                    data-overlay-wheel-action="engineer-stop-pick" @click="nextStop">P{{ selectedStop + 1 }}</button>
            <button type="button" class="box__icon" :aria-label="`Pit ${selectedStop + 1} un minuto prima`" data-overlay-wheel-action="engineer-stop-earlier" @click="stepStop(-1)"><ChevronLeft :size="18" aria-hidden="true" /></button>
            <button type="button" class="box__icon" :aria-label="`Pit ${selectedStop + 1} un minuto dopo`" data-overlay-wheel-action="engineer-stop-later" @click="stepStop(1)"><ChevronRight :size="18" aria-hidden="true" /></button>
            <button type="button" class="box__icon" :disabled="atBoxPlan" aria-label="Torna alle soste consigliate" title="Torna alle soste consigliate"
                    data-overlay-wheel-action="engineer-stop-reset" @click="resetStops"><RotateCcw :size="18" aria-hidden="true" /></button>
          </span>
        </div>
        <div ref="minutesEl" class="box__minutes" aria-hidden="true">
          <span v-if="labels.showStart" class="box__minute--edge">0′</span>
          <span v-for="(m, i) in stopMarks" :key="`m${i}`" class="box__minute--stop" :style="{ left: `${labels.at[i]}%` }">{{ m }}′</span>
          <span v-if="labels.showEnd" class="box__minute--edge box__minute--end">{{ Math.round(timeline.raceMin) }}′</span>
        </div>
        <div class="box__track" :class="{ 'box__track--move': canMove }" role="img" :aria-label="`Soste ai minuti ${stopMarks.join(', ')}`"
             @pointerdown="onTrack($event, true)" @pointermove="onTrack($event)" @pointerup="endDrag" @pointercancel="endDrag">
          <i class="box__line" />
          <i v-if="timeline.windowMin" class="box__window" :style="{ left: pct(timeline.windowMin[0]), width: `calc(${pct(timeline.windowMin[1])} - ${pct(timeline.windowMin[0])})` }" />
          <i v-for="(m, i) in stopMarks" :key="`t${i}`" class="box__tick"
             :class="{ 'box__tick--moved': movedStops !== null && m !== plannedStops[i], 'box__tick--picked': canMove && stopMarks.length > 1 && i === selectedStop }"
             :style="{ left: `${labels.at[i]}%` }" />
        </div>
        <div class="box__minutes box__minutes--names" aria-hidden="true">
          <span v-for="(m, i) in stopMarks" :key="`n${i}`" :style="{ left: `${labels.at[i]}%` }">{{ labels.compact ? 'P' : 'Pit ' }}{{ i + 1 }}</span>
        </div>
      </div>

      <!-- User 01/12: one two-way switch (I tuoi | Consigliati), one line, same height as the rows. Review 01/12 late:
           always shown with a grid; "I tuoi" keeps the ducts on the car (pressures for them), "Consigliati" writes the
           system's target and can be chosen only when there is one. -->
      <div v-if="ductChoice" class="box__ducts" role="group" aria-label="Condotti">
        <span class="box__label">Condotti</span>
        <span class="box__switch">
          <button type="button" class="box__option" :class="{ on: usingOwnDucts }" :aria-pressed="usingOwnDucts" data-overlay-wheel-action="engineer-ducts-mine"
                  @click="chooseDucts(true)">I tuoi · {{ known.ducts ? ductPair(known.ducts) : 'non letti' }}<template v-if="known.ducts && known.guessed"> (stimati)</template></button>
          <button type="button" class="box__option" :class="{ on: !usingOwnDucts }" :aria-pressed="!usingOwnDucts" data-overlay-wheel-action="engineer-ducts-box"
                  :disabled="!recommendedReady" @click="chooseDucts(false)">Consigliati · {{ recommendedReady ? ductPair(recommendedDucts) : (calculating ? 'calcolo…' : '–') }}</button>
        </span>
      </div>
      <p v-if="ductChoice && !recommendedDucts && ductNote && !calculating" class="box__meta">Consigliati non calcolati: {{ ductNote }}</p>
      <p v-if="engineer?.weatherSource && engineer.weatherSource !== 'gioco'" class="box__meta">Temperature: {{ engineer.weatherSource }} di questa gara (nel menu il gioco non le dà).</p>
      <button v-if="!known.ducts || known.guessed" type="button" class="box__option box__read" :disabled="busy" data-overlay-wheel-action="engineer-read-ducts"
              @click="readDucts">Leggi i condotti dal setup</button>

      <div v-if="grid.stops && !engineer?.rulesFromGame" class="box__rules">
        <span class="box__label">Rifornimento obbligatorio</span>
        <button type="button" class="box__option" :class="{ on: ruleValue('refuelRequired') === true }" data-overlay-wheel-action="engineer-refuel-yes" @click="setRule('refuelRequired', true)">Sì</button>
        <button type="button" class="box__option" :class="{ on: ruleValue('refuelRequired') === false }" data-overlay-wheel-action="engineer-refuel-no" @click="setRule('refuelRequired', false)">No</button>
        <span class="box__label">Cambio gomme obbligatorio</span>
        <button type="button" class="box__option" :class="{ on: ruleValue('tyreChangeRequired') === true }" data-overlay-wheel-action="engineer-tyres-yes" @click="setRule('tyreChangeRequired', true)">Sì</button>
        <button type="button" class="box__option" :class="{ on: ruleValue('tyreChangeRequired') === false }" data-overlay-wheel-action="engineer-tyres-no" @click="setRule('tyreChangeRequired', false)">No</button>
      </div>

      <button type="button" class="box__primary" :disabled="busy || calculating || !gridCold" data-overlay-wheel-action="engineer-grid-apply"
              @click="applyGrid"><Check :size="15" aria-hidden="true" />Imposta</button>
      <p v-if="blockedReason" class="box__meta">{{ blockedReason }}</p>
    </div>

    <!-- Owner 04/12: once written, the stop is shown read-only - what the game accepted, no buttons (the wheel OK
         finds nothing to press). A new proposal from Box brings the proposal view back. -->
    <div v-if="stop && engineer?.stopSet && engineer?.applied" class="box__block" role="status">
      <p class="box__set"><Check :size="16" aria-hidden="true" />Sosta impostata</p>
      <div class="box__tiles" aria-label="Cosa fa la sosta">
        <div class="box__tile on"><b>Gomme</b><span>{{ engineer.applied.tyres ? (engineer.applied.compound === 'WET' ? 'Bagnato' : 'Asciutto') : 'No' }}</span></div>
        <div class="box__tile on"><b><Fuel :size="14" aria-hidden="true" />Benzina</b><span>{{ engineer.applied.fuelL > 0 ? `+${engineer.applied.fuelL} L` : 'No' }}</span></div>
        <div v-if="engineer.applied.repair" class="box__tile on"><b><Wrench :size="14" aria-hidden="true" />Riparazione</b><span>Sì<template v-if="stop.repairS"> · {{ Math.round(stop.repairS) }} s</template></span></div>
      </div>
    </div>
    <div v-else-if="stop" class="box__block">
      <!-- Each row is what the stop does: green with a check = done, grey with a cross = not done; a click switches it
           (iniziativa 29/11), what the rules require stays on, marked "obbligatorio" (no lock icon: user 01/12). -->
      <div class="box__tiles" role="group" aria-label="Cosa fa la sosta">
        <component :is="offered.tyres ? 'button' : 'div'" :type="offered.tyres ? 'button' : undefined" class="box__tile"
                   :class="{ on: offered.tyres && keep.tyres, locked: locked.tyres }" :aria-pressed="offered.tyres ? keep.tyres : undefined"
                   :aria-disabled="offered.tyres ? locked.tyres : undefined" :data-overlay-wheel-action="offered.tyres ? 'engineer-part-tyres' : undefined" @click="toggle('tyres')">
          <b><svg class="box__tyre" viewBox="0 0 24 24" aria-hidden="true"><circle cx="12" cy="12" r="9.5" stroke-width="3" /><circle cx="12" cy="12" r="4" stroke-width="1.8" /></svg>Gomme<em v-if="locked.tyres">obbligatorio</em></b>
          <Check v-if="offered.tyres && keep.tyres" :size="16" class="box__yes" aria-label="Si fa" />
          <X v-else :size="14" class="box__no" aria-label="Non si fa" />
          <span>{{ offered.tyres ? (stop.compound === 'WET' ? 'Bagnato' : 'Asciutto') : 'No' }}</span>
        </component>
        <component :is="offered.fuel ? 'button' : 'div'" :type="offered.fuel ? 'button' : undefined" class="box__tile"
                   :class="{ on: offered.fuel && keep.fuel, locked: locked.fuel }" :aria-pressed="offered.fuel ? keep.fuel : undefined"
                   :aria-disabled="offered.fuel ? locked.fuel : undefined" :data-overlay-wheel-action="offered.fuel ? 'engineer-part-fuel' : undefined" @click="toggle('fuel')">
          <b><Fuel :size="14" aria-hidden="true" />Benzina<em v-if="locked.fuel">obbligatorio</em></b>
          <Check v-if="offered.fuel && keep.fuel" :size="16" class="box__yes" aria-label="Si fa" />
          <X v-else :size="14" class="box__no" aria-label="Non si fa" />
          <span>{{ offered.fuel ? `+${stop.fuelAddL} L` : 'No' }}</span>
        </component>
        <!-- user 01/12: the repair line only when there is damage to repair (height while driving) -->
        <button v-if="offered.repair" type="button" class="box__tile"
                :class="{ on: keep.repair }" :aria-pressed="keep.repair" data-overlay-wheel-action="engineer-part-repair" @click="toggle('repair')">
          <b><Wrench :size="14" aria-hidden="true" />Riparazione</b>
          <Check v-if="keep.repair" :size="16" class="box__yes" aria-label="Si fa" />
          <X v-else :size="14" class="box__no" aria-label="Non si fa" />
          <span>{{ keep.repair ? 'Sì' : 'No' }}</span>
        </button>
      </div>
      <p v-if="stop.stopOnly && !(['tyres', 'fuel', 'repair'] as const).some(k => offered[k] && keep[k])" class="box__meta">Sosta obbligatoria: basta fermarsi nella piazzola, niente da cambiare (Imposta svuota l'MFD).</p>
      <p v-if="fuelUnknownMandatory" class="box__meta">Benzina obbligatoria, consumo non ancora misurato: metti i litri nell'MFD a mano.</p>
      <p v-if="keep.tyres && boxStop?.cold" class="box__meta box__psi-line">
        Pressioni {{ boxStop.cold.map(psiText).join(' · ') }}<template v-if="stopAtMinimum"> - al minimo dell'MFD: più alte dell'obiettivo a caldo</template>
      </p>
      <p v-else-if="keep.tyres && offered.tyres && !calculating && !boxStop?.cold" class="box__meta">Pressioni non calcolate: imposta le gomme nell'MFD.</p>
      <!-- User 01/12 evening: Sara's proposal is answered here, Applica / Rifiuta (same size); OK on the wheel presses the
           selected button (main.js leaves the OK to the panel while Ctrl+K is open). -->
      <div class="box__answer">
        <!-- (no dead button: a required refuel with unknown litres - Box cannot write the stop, gomme included: only Rifiuta) -->
        <button v-if="!fuelUnknownMandatory" type="button" class="box__primary" :disabled="busy || nothingToDo" :aria-busy="!stopReady ? 'true' : undefined" data-overlay-wheel-action="engineer-stop-confirm"
                @click="applyStop(null, { ...keep })">
          <!-- owner 05/12: while the pressures are calculated the button itself says so, big (the small line was missed) -->
          <template v-if="!stopReady && !busy && !nothingToDo"><LoaderCircle :size="15" class="box__spin" aria-hidden="true" />Calcolo…</template>
          <template v-else><Check :size="15" aria-hidden="true" />{{ popup ? 'Applica' : 'Imposta' }}</template>
        </button>
        <button type="button" class="box__secondary" :disabled="busy" data-overlay-wheel-action="engineer-stop-decline"
                @click="declineStop"><X :size="15" aria-hidden="true" />Rifiuta</button>
      </div>
    </div>

    <!-- User 01/12: no "valori aggiornati" line - the driver expects the values to follow the weather on their own. -->

    <p v-if="outcome" class="box__outcome" :class="`box__outcome--${outcome.tone}`" role="status" aria-live="polite">{{ outcome.text }}</p>
  </section>
</template>
<style scoped>
.box { --box-red: #e3122a; --box-ok: #21ff83; --box-line: #ffffff25; --box-muted: #b3b3b8;
  display: grid; gap: 6px; font-size: 14px; color: #ededf0; }
.box__popup-title { display: grid; gap: 2px; margin: 0; padding-bottom: 8px; border-bottom: 1px solid var(--box-line);
  font: italic 700 20px/1 'Racer Display', sans-serif; text-transform: uppercase; color: #fff; }
.box__popup-title small { font: 500 12px/1.2 Inter, sans-serif; text-transform: none; color: var(--box-muted); }
.box__status { display: flex; align-items: center; gap: 8px; margin: 0; color: var(--box-muted); font-size: 1.05em; }
.box__status--idle { visibility: hidden; }
.box__spin { animation: box-spin 1s linear infinite; }
@keyframes box-spin { to { transform: rotate(360deg); } }
.box__quiet { margin: 0; color: var(--box-muted); }
.box__set { display: flex; align-items: center; gap: 6px; margin: 0; font: italic 700 15px/1 'Racer Display', sans-serif;
  text-transform: uppercase; color: var(--box-ok); }
.box__block { display: grid; gap: 6px; }
.box__label { font: italic 700 13px/1 'Racer Display', sans-serif; text-transform: uppercase; color: #fff; }
.box__meta { margin: 0; color: var(--box-muted); font-size: 13px; }
.box__tyre { width: 19px; height: 19px; fill: none; stroke: currentColor; flex: none; }

/* What Box will write: plain lines, no box (not buttons). */
.box__facts { display: grid; grid-template-columns: repeat(2, minmax(0, 1fr)); gap: 12px; margin: 0; }
.box__fact { display: flex; align-items: center; justify-content: space-between; gap: 10px; padding: 4px 0; border-bottom: 1px solid var(--box-line); }
.box__fact dt { display: inline-flex; align-items: center; gap: 6px; color: var(--box-muted); font: italic 700 13px/1 'Racer Display', sans-serif; text-transform: uppercase; }
.box__fact dd { margin: 0; font: italic 700 15px/1.2 'Racer Display', sans-serif; text-transform: uppercase; color: #fff; }
.box__psi { display: flex; gap: 14px; margin: 0; color: var(--box-muted); font-size: 13px; font-variant-numeric: tabular-nums; }

/* The race as a line of minutes. */
.box__soste { display: grid; gap: 4px; }
.box__soste-head { display: flex; align-items: center; justify-content: space-between; min-height: 32px; }
.box__soste-tools { display: flex; gap: 6px; }
.box__icon { display: grid; place-items: center; width: 32px; height: 32px; padding: 0; border: 1px solid #ffffff30; border-radius: 0; background: #ffffff08; color: #eee; }
.box__icon:disabled { opacity: .35; }
.box__minutes { position: relative; height: 18px; margin: 0 2px; color: var(--box-muted); font-size: 13px; font-variant-numeric: tabular-nums; }
.box__minutes span { position: absolute; top: 0; transform: translateX(-50%); white-space: nowrap; }
.box__minute--edge { left: 0; transform: none !important; }
.box__minute--end { left: auto; right: 0; }
.box__minute--stop { color: #fff; font-weight: 600; }
.box__minutes--names span { color: #fff; font: italic 700 13px/1.3 'Racer Display', sans-serif; text-transform: uppercase; }
.box__track { position: relative; height: 26px; margin: 0 2px; touch-action: none; }
.box__track--move { cursor: ew-resize; }
.box__track i { position: absolute; display: block; }
.box__line { left: 0; right: 0; top: 9px; height: 8px; background: #4a4a52; }
.box__window { top: 9px; height: 8px; background: var(--box-ok); }
.box__tick { top: 0; width: 8px; height: 26px; margin-left: -4px; background: #fff; }
.box__tick--moved { background: #ffd400; }
.box__tick--picked { box-shadow: 0 0 0 2px #111, 0 0 0 4px #fff; }
.box__icon--pick { width: auto; min-width: 32px; padding: 0 6px; font: italic 700 13px/1 'Racer Display', sans-serif; }

/* A choice: the chosen one has a white border and a red bar; the others a thin grey border. */
.box__ducts { display: grid; grid-template-columns: auto minmax(0, 1fr); gap: 12px; align-items: center; }
/* The ducts switch: two halves of one control (no gap), the chosen half lit with the red bar under it. */
.box__switch { display: grid; grid-template-columns: repeat(2, minmax(0, 1fr)); border: 1px solid #ffffff30; }
.box__switch .box__option { min-height: 30px; border: 0; white-space: nowrap; }
.box__switch .box__option + .box__option { border-left: 1px solid #ffffff30; }
.box__switch .box__option.on { border: 0; }
.box__switch .box__option + .box__option.on { border-left: 1px solid #ffffff30; }
.box__rules { display: grid; grid-template-columns: 1fr 64px 64px; gap: 8px; align-items: center; }
.box__option { position: relative; min-height: 32px; padding: 0 8px; border: 1px solid #ffffff30; border-radius: 0; background: transparent; color: var(--box-muted);
  font: italic 700 12px/1 'Racer Display', sans-serif; text-transform: uppercase; }
/* chosen: lit, with a red bar (a pseudo-element, so the wheel selector's own shadow never hides it) */
.box__option.on { border-color: #ffffffcc; background: #ffffff1f; color: #fff; }
.box__option:disabled { opacity: .5; }
.box__read { justify-self: start; }
.box__psi-line { font-variant-numeric: tabular-nums; }
.box__primary[aria-busy="true"] { opacity: .6; }
.box__option.on::after { content: ''; position: absolute; left: 0; right: 0; bottom: 0; height: 3px; background: var(--box-red); }

/* What the stop does: a short list - small label, big value (user 01/12: Bagnato and the litres stay big),
   green with a check = done, grey with a cross = not done. */
.box__tiles { display: grid; gap: 4px; }
.box__tile { display: grid; grid-template-columns: minmax(0, 1fr) auto 20px; align-items: center; gap: 10px; min-height: 32px; padding: 0 10px;
  border: 1px solid #ffffff20; border-radius: 0; background: #ffffff08; color: #8a8a92; text-align: left; }
.box__tile b { display: inline-flex; align-items: center; gap: 6px; min-width: 0; font: italic 700 12px/1 'Racer Display', sans-serif; text-transform: uppercase; white-space: nowrap; }
.box__tile b .box__tyre { width: 14px; height: 14px; }
.box__tile b em { margin-left: 4px; font: normal 600 9px/1 Inter, sans-serif; letter-spacing: .04em; opacity: .75; }
.box__tile > span { grid-column: 2; grid-row: 1; font: italic 700 15px/1 'Racer Display', sans-serif; text-transform: uppercase; }
.box__tile > svg { grid-column: 3; grid-row: 1; justify-self: end; }
.box__tile.on { background: #0f5c36; border-color: #21ff8366; color: #fff; }
.box__tile.locked { cursor: default; }
.box__yes { color: var(--box-ok); }
.box__no { color: #8a8a92; }

/* Main action Racer Core red, secondary outline only; the wheel's yellow border is the global selector. */
.box__answer { display: grid; grid-template-columns: repeat(2, minmax(0, 1fr)); gap: 6px; }
.box__primary, .box__secondary { display: flex; align-items: center; justify-content: center; gap: 6px; box-sizing: border-box; height: 34px; min-height: 34px; padding: 0 12px 0 8px; border-radius: 0; line-height: 1;
  font: italic 700 14px/1 'Racer Display', sans-serif; text-transform: uppercase; }
/* The wheel selector (global, yellow ring) paints its own background: each state keeps its colour through
   --quick-action-bg (user 01/12: Imposta lost its red when selected). */
/* Same box for both: 34 px, 2 px border (the red one in its own colour), icon and text centred both ways.
   Measured 01/12: the icon's empty left margin (2.5 px) and the italic slant put the ink ~1-2 px right of centre;
   the 8/12 padding brings it back (user: "sembra spostato a destra"). */
.box__primary { --quick-action-bg: var(--box-red); border: 2px solid var(--box-red); background: var(--box-red); color: #fff; }
.box__primary svg, .box__secondary svg { display: block; flex: none; }
.box__tile.on { --quick-action-bg: #0f5c36; }
.box__option.on { --quick-action-bg: #ffffff1f; }
.box__secondary { border: 2px solid #ffffff40; background: transparent; color: #ededf0; }
.box__primary:disabled, .box__secondary:disabled { opacity: .45; }

.box__outcome { margin: 0; }
.box__outcome--error { color: #ff8b8b; }
.box__outcome--ok { color: #7ee2a8; }
.box__outcome--warn { color: #ffd27a; }
</style>
