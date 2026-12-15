<script setup lang="ts">
// PIP-777: the tyre engineer's proposals in Ctrl+K (first demo, layout approved by the user 27/11).
// Grid: compound, cold pressures, ducts, fuel, rules the game does not export. Race: the next stop,
// applied to the pit MFD by the id the driver saw (engineer:apply-stop).
import { computed, onBeforeUnmount, onMounted, ref, watch } from 'vue'
import { Check, ChevronLeft, ChevronRight, CircleAlert, CircleCheck, CircleX, Fuel, LoaderCircle, RotateCcw, Wrench, X } from '@lucide/vue'
import ControlKViewHeader from '~/components/overlay/ControlKViewHeader.vue'
import type { BoxPressures, TyreEngineerViewModel } from '~/services/overlay/tyreEngineerViewModel'
import type { GridApplyResult } from '~/services/overlay/tyreEngineerViewModel'
import { moveStop, nearestStop, tickPositions, windowLateZone } from '~/services/overlay/boxTimeline'
import type { BoxFuelChoice, BoxFuelPreview } from '~/services/overlay/boxFuelChoice'
import ControlKBoxFuelRow from '~/components/overlay/ControlKBoxFuelRow.vue'; import ControlKBoxStopNow from '~/components/overlay/ControlKBoxStopNow.vue'
import { runtimeText } from '~/services/i18n/runtimeReasons'
import { engineerEmptyText, engineerEmptyWaiting, gridApplyOutcome, normalizeBoxPressures, psiText, startFuelForStop, stopReasonText } from '~/services/overlay/tyreEngineerViewModel'
import { useI18n } from '~/i18n'
import ControlKActivePlan from './ControlKActivePlan.vue'
import { useBoxLoadingGame } from '~/composables/useBoxLoadingGame'

interface EngineerApi {
  engineerSetRules?: (rules: Record<string, boolean | null>) => Promise<{ ok?: boolean, reason?: string } | undefined>
  engineerApplyStop?: (request: { proposalId: string, withTyres: boolean | null, parts?: { tyres: boolean, fuel: boolean, repair: boolean } | null, cold: number[] | null,
    seen?: { compound: string, tyres: boolean, repair: boolean, fuelAddL: number | null } }) => Promise<{ status?: string, reason?: string, code?: string } | undefined>
  engineerStopNow?: () => Promise<{ ok: boolean } | undefined>; engineerAutomationBusy?: () => Promise<{ busy: boolean } | undefined>; engineerApplyGrid?: (request: { proposalId: string, cold: number[] | null, keepDucts?: boolean, startFuelL?: number, planStopsMin?: number[], ductsTarget?: { front: number, rear: number } | null, fuelChoice?: BoxFuelChoice, seenCompound?: string, seenNotRace?: boolean, seenStartL?: number | null }) => Promise<(GridApplyResult & { code?: string }) | undefined>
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
// gameLive (owner 11/12): ACC is in a session - an empty screen is still loading, not "start ACC".
const props = defineProps<{ engineer: TyreEngineerViewModel | null | undefined, api: EngineerApi | null | undefined, popup?: boolean, gameLive?: boolean }>()
const emit = defineEmits<{ (e: 'cancel'): void, (e: 'done'): void, (e: 'pending', on: boolean): void }>()
const { t } = useI18n()

const busy = ref(false)
// What Box is doing now, shown with the spinner (user 28/11: "manca un effetto di loading").
const working = ref<string | null>(null)
const outcome = ref<{ text: string, tone: 'ok' | 'error', manual?: true } | null>(null)
const grid = computed(() => props.engineer?.grid ?? null)
const loadingGame = useBoxLoadingGame(() => props)       // owner 11/12: spinner while the first live data arrive
const activePlan = computed(() => props.engineer?.activePlan)
const stop = computed(() => !props.popup && activePlan.value?.scheduledOnly ? null : props.engineer?.stop ?? null)
const compactRace = computed(() => !props.popup && !grid.value && !stop.value && props.engineer?.raceStarted && !props.engineer.stopWaiting && !props.engineer.raceFinished)
const remainingClock = computed(() => {
  const s = activePlan.value?.left
  return s == null || s < 0 ? null : [Math.floor(s / 60), Math.floor(s % 60)].map(n => String(n).padStart(2, '0')).join(':')
})
const compoundText = (c: string) => (c === 'WET' ? 'BAGNATO' : 'ASCIUTTO')

// Answers kept here as well: two quick clicks must not overwrite each other with the older telemetry (Codex 27/11).
const answered = ref<{ refuelRequired: boolean | null, tyreChangeRequired: boolean | null }>({ refuelRequired: null, tyreChangeRequired: null })
const ruleValue = (key: 'refuelRequired' | 'tyreChangeRequired') => answered.value[key] ?? props.engineer?.[key] ?? null
async function setRule(key: 'refuelRequired' | 'tyreChangeRequired', value: boolean) {
  const rules = { refuelRequired: ruleValue('refuelRequired'), tyreChangeRequired: ruleValue('tyreChangeRequired'), [key]: value }
  answered.value = rules
  const r = await props.api?.engineerSetRules?.(rules)
  outcome.value = r?.ok ? null : { text: runtimeText(r?.reason) || t('box.rulesNotSaved'), tone: 'error' }
}

// Brake ducts simulated by the app for slicks (game brake and tyre physics); wets keep the logger's rule.
const ductNote = ref<string | null>(null)
// Box (29/11): the pressures Box will write, grid and stop, computed by the app with the ducts.
const boxStop = ref<BoxPressures | null>(null)
// User 29/11: "Condotti: miei" - the driver starts with his own ducts; Box sets the rest, pressures for those ducts.
const boxGridKeep = ref<BoxPressures | null>(null)
const calculating = ref(false)
const stopAnswered = ref(false)            // PIP-789: the formula answered (with or without pressures)
// Codex 29/11: only the newest answer counts (a slow dry answer must not overwrite a newer wet one), and the
// values follow the weather: refreshed every REFRESH_MS without blanking what is on screen.
let generation = 0
// User 01/12 evening (meteo ×48): the first "Imposta" was refused, "le pressioni sono cambiate col meteo" - the
// panel had shown 30 s old numbers. Every 5 s now (the main process caches by conditions: cheap when unchanged),
// and a change is said on the panel before the click (`changed`).
const REFRESH_MS = 5_000
// Owner 11/12 (live): entering a session, "track conditions not read yet" showed as a plain sentence for seconds. With no
// pressures yet the spinner stays and Box asks every second; the reason only at INPUTS_WAIT_MS - a timer of its own with
// the last reason heard (Codex round 2: new ids faster than the replies discarded every one before the check).
const INPUTS_WAIT_MS = 15_000, INPUTS_RETRY_MS = 1_000
let waitingSince: number | null = null, lastReason: string | null = null, inFlight = false
let retryTimer: ReturnType<typeof setTimeout> | null = null, deadlineTimer: ReturnType<typeof setTimeout> | null = null, knownTimer: ReturnType<typeof setTimeout> | null = null
function inputsDeadline() {
  deadlineTimer = null; if (boxGridKeep.value || boxStop.value || !calculating.value) return
  if (retryTimer) { clearTimeout(retryTimer); retryTimer = null }
  generation++; inFlight = false; calculating.value = false; stopAnswered.value = true; ductNote.value = lastReason || t('box.pressuresNotYet')
}
async function loadDucts(freshAsked = true, newId = false) {
  // (past the 15 s with no pressures: new ids keep the reason and ask in the background, no spinner until numbers come)
  const fresh = freshAsked && !(waitingSince !== null && Date.now() - waitingSince >= INPUTS_WAIT_MS)
  // Codex round 2: a refresh waits for the one still running (each 5 s call used to cancel the previous slow one,
  // so none ever landed and "Calcolo…" stayed); a new proposal (fresh) still takes over.
  if (!freshAsked && !newId && inFlight) return     // (Codex rounds 3-4: a new id always supersedes the old one's reply)
  inFlight = true
  const mine = ++generation
  if (retryTimer) { clearTimeout(retryTimer); retryTimer = null }
  if (fresh) {
    ductNote.value = null
    boxStop.value = null
    boxGridKeep.value = null
    stopAnswered.value = false
    // (Codex 11/12: a new id while waiting keeps the same 15 s)
    if (waitingSince === null) { waitingSince = Date.now(); lastReason = null; deadlineTimer = setTimeout(inputsDeadline, INPUTS_WAIT_MS) }
  }
  if ((!grid.value && !stop.value) || !props.api?.engineerDucts) {
    calculating.value = false                 // Codex 29/11: never left "calculating" when the proposal is gone
    // (Codex round 5: no proposal, no waiting - the next one gets its own 15 s)
    inFlight = false; waitingSince = null; if (deadlineTimer) { clearTimeout(deadlineTimer); deadlineTimer = null }
    return
  }
  if (fresh) calculating.value = true
  let retry = false
  try {
    const r = await props.api.engineerDucts()
    if (typeof r?.reason === 'string' && r.reason) lastReason = r.reason
    if (mine !== generation) return
    boxGridKeep.value = normalizeBoxPressures(r?.box?.gridKeep)
    boxStop.value = normalizeBoxPressures(r?.box?.stop)
    const none = !boxGridKeep.value && !boxStop.value
    // (the grid only: a stop asked while driving says at once that it has no pressures)
    retry = none && !!grid.value && !stop.value && waitingSince !== null && Date.now() - waitingSince < INPUTS_WAIT_MS
    if (!none) { waitingSince = null; if (deadlineTimer) { clearTimeout(deadlineTimer); deadlineTimer = null } }
    if (!retry) stopAnswered.value = true
    ductNote.value = none ? (r?.reason || t('box.pressuresNotYet')) : null
  } catch {
    if (mine === generation) { ductNote.value = t('box.ductsNotCalculated'); stopAnswered.value = true }
  } finally {
    if (mine === generation) {
      inFlight = false; calculating.value = retry
      if (retry) retryTimer = setTimeout(() => { retryTimer = null; void loadDucts(false) }, INPUTS_RETRY_MS)
    }
  }
}
// User 01/12: a new proposal id (fuel, weather) refreshes the numbers in place - the "Calcolo…" spinner and the blank
// values only the first time, when there is nothing to show yet.
watch(() => `${grid.value?.id ?? ''}|${stop.value?.id ?? ''}`, () => loadDucts(!boxGridKeep.value && !boxStop.value, true), { immediate: true })
let refreshTimer: ReturnType<typeof setInterval> | null = null
// User 01/12 evening: a setup loaded with the panel open - "Ora sull'auto" follows it too (loadKnown).
onMounted(() => { refreshTimer = setInterval(() => { if (!busy.value) { void loadDucts(false); void loadKnown() } }, REFRESH_MS) })
// (Codex 11/12: an answer arriving after the panel closed must not schedule more requests)
onBeforeUnmount(() => { generation++; [retryTimer, deadlineTimer, knownTimer].forEach(x => x && clearTimeout(x)); if (refreshTimer) clearInterval(refreshTimer) })
// The pressures Box will write for the choice on screen (main gridPressures: the same rule as the apply).
// (no target from the system: the ducts stay either way, and the two choices have the same pressures)
// PIP-789 (owner 10/12): only the formula's pressures - never the logger's remembered ones while it computes.
const gridCold = computed(() => boxGridKeep.value?.cold ?? null)
// The numbers on screen moved since the panel showed them (weather, setup): said until the next click.
const changed = ref(false)
// (Box's own answers only: the first answer replacing the logger's figure is not a change the driver saw). Compared
// with the last numbers shown, so a new proposal id (values blanked, then reloaded) still counts (Codex review).
let lastShown: string | null = null
watch(() => JSON.stringify([boxGridKeep.value?.cold ?? null, boxStop.value?.cold ?? null]), (now) => {
  if (now === '[null,null]') return
  if (lastShown !== null && now !== lastShown && !busy.value) changed.value = true
  lastShown = now
})
const gridHot = computed(() => boxGridKeep.value?.expectedHot ?? null)
const stopCold = computed(() => boxStop.value?.cold ?? null)

// PIP-777 (user 27/11): the ducts and pads on the car, without opening the Setup: pads from the telemetry,
// ducts remembered from every read of the app, or read now by the app (read-only) with one press.
const known = ref<{ ducts: { front: number, rear: number } | null, guessed: boolean, pads: { front: number, rear: number } | null }>({ ducts: null, guessed: false, pads: null })
const int = (v: unknown) => (typeof v === 'number' && Number.isInteger(v) ? v : null)
// Owner 11/12: until the app has said what is on the car, no "Condotti non letti." - a spinner instead.
const knownAnswered = ref(false); let knownTicket = 0, appliedTicket = 0, knownEpoch = 0, knownExpired = false
async function loadKnown() {
  const ticket = ++knownTicket, epoch = knownEpoch
  try {
    const r = await props.api?.engineerSetupKnown?.()
    if (ticket < appliedTicket) return; appliedTicket = ticket   // (Codex rounds 2-3: older replies never overwrite)
    const d = r?.ducts, p = r?.pads
    known.value = {
      ducts: int(d?.front) !== null && int(d?.rear) !== null ? { front: d!.front!, rear: d!.rear! } : null,
      guessed: r?.ductsSource === 'stimati',
      pads: int(p?.front) !== null && int(p?.rear) !== null ? { front: p!.front!, rear: p!.rear! } : null,
    }
  } catch { /* shown as unknown */ } finally { if (epoch === knownEpoch && ticket >= appliedTicket) { knownAnswered.value = true; knownExpired = false; if (knownTimer) clearTimeout(knownTimer); knownTimer = null } }
}
// (Codex 11/12: its own setup read; round 4: never more than INPUTS_WAIT_MS, even with ids faster than the reads)
watch(() => grid.value?.id ?? stop.value?.id, () => { knownEpoch++; knownAnswered.value = knownExpired
  if (!knownTimer && !knownExpired) knownTimer = setTimeout(() => { knownTimer = null; knownExpired = knownAnswered.value = true }, INPUTS_WAIT_MS); void loadKnown() }, { immediate: true })
async function readDucts() {
  if (busy.value) return
  busy.value = true
  working.value = t('box.readingDucts')
  outcome.value = null
  try {
    const r = await props.api?.engineerReadDucts?.()
    outcome.value = r?.ok ? null : { text: runtimeText(r?.reason) || t('box.ductsNotReadFull'), tone: 'error' }
    await loadKnown()
  } finally {
    busy.value = false
    working.value = null
  }
}
// Why Imposta cannot run now, said next to it (review 01/12 late: it was disabled with no reason).
const blockedReason = computed(() => {
  if (busy.value || calculating.value) return null
  if (!gridCold.value) return ductNote.value || t('box.pressuresNotYet')
  return null
})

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
const ticks = computed(() => tickPositions(stopMarks.value, timeline.value?.raceMin ?? 1, 0))
const pct = (m: number) => `${Math.max(0, Math.min(100, (m / (timeline.value?.raceMin || 1)) * 100))}%`; const lateZone = computed(() => (timeline.value ? windowLateZone(timeline.value) : null))
function setDraft(next: number[]) { movedStops.value = sameStops(next, plannedStops.value) ? null : next }
function moveSelected(to: number) {
  if (!canMove.value || busy.value || !timeline.value) return
  setDraft(moveStop(timeline.value, stopMarks.value, selectedStop.value, to))
}
const stepStop = (delta: number) => moveSelected((stopMarks.value[selectedStop.value] ?? 0) + delta)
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
    selectedStop.value = nearestStop(ticks.value, at)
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
const fuelNote = ref<string | null>(null)
const busyText = computed(() => working.value || (calculating.value ? t('box.busyCalculating') : null)
  || (grid.value && !knownAnswered.value ? t('box.busyReadingSetup') : null))
// PIP-786 (owner 06/12, Fable): the answer of Imposta/Applica in the same veil - "Impostato" goes away by itself after
// 1.5 s, an error stays with "Torna indietro"; the rows under it never move
const veilOutcome = ref<{ text: string, tone: string, manual?: true } | null>(null)
// (owner 06/12: after the veil the success must still show - Imposta stays green "Impostato" until a choice changes)
const gridDone = ref(false)
const needsHand = (o: { text: string, tone: string, manual?: true } | null) => !!o && o.tone === 'ok' && o.manual === true
watch(outcome, o => { gridDone.value = !!o && o.tone === 'ok' && !needsHand(o) && !!grid.value })
// the fuel row re-sends its choice every few seconds (and null while it asks): only a real change of mode or minutes counts
let lastFuelKey: string | null = null
watch(() => fuelChoice.value ? `${fuelChoice.value.mode}:${fuelChoice.value.minutes}` : null, (k) => {
  // null = the row is asking again for a new choice (it may fail): nothing written matches the screen any more
  if (!k || (lastFuelKey && k !== lastFuelKey)) gridDone.value = false
  if (k) lastFuelKey = k
})
// a string, not an array: a new array at every telemetry update would switch the green off on its own (Fable 06/12).
// What the button wrote: compound, pressures, start fuel, stops, the grid itself. The ducts count only when the driver
// picks them (chooseDucts) - reading them after Imposta is not a change.
watch(() => [grid.value?.id, grid.value?.compound, (gridCold.value ?? []).join(','), startFuelShown.value, stopMarks.value.join(','),
  props.engineer?.raceId].join('|'), () => { gridDone.value = false })
let veilTimer: ReturnType<typeof setTimeout> | null = null
watch(outcome, (o) => {
  if (veilTimer) clearTimeout(veilTimer)
  veilOutcome.value = o
  // (owner 12/12, PIP-792: going compact, the green check stays until the panel goes - never the panel under it)
  if (o && o.tone === 'ok' && !needsHand(o)) veilTimer = setTimeout(() => { if (!doneTimer) veilOutcome.value = null }, 1500)
})
onBeforeUnmount(() => { unmounted = true; if (veilTimer) clearTimeout(veilTimer); if (doneTimer) clearTimeout(doneTimer) })
const veil = computed<{ kind: 'busy' | 'ok' | 'warn' | 'error', text: string } | null>(() => {
  // writing first; then the answer of the last write (Astra night 07/12: an error must not hide behind a calculation
  // still running, or "Torna indietro" goes and a second OK writes again); the calculation last
  if (working.value) return { kind: 'busy', text: working.value }
  const o = veilOutcome.value
  if (!o && busyText.value) return { kind: 'busy', text: busyText.value }
  // the grid says "Impostato"; a stop says its own first words ("Sosta impostata", "Sosta rifiutata")
  const ok = grid.value ? t('box.setDone') : (o?.text.split('.')[0] ?? t('box.done'))
  if (!o) return null
  if (needsHand(o)) return { kind: 'warn', text: o.text }
  return { kind: o.tone === 'ok' ? 'ok' : 'error', text: o.tone === 'ok' ? ok : o.text }
})
// Night 07/12 (live, regression): on the stop the calculation is NOT veiled - the veil covered the pop-up while driving
// and Applica could not be pressed; the button itself says "Calcolo…" and stays pressable (owner 05/12). The veil there
// only while Box writes and for its answer.
const stopVeil = computed(() => (veil.value && veil.value.kind === 'busy' && !working.value ? null : veil.value))
// PIP-786: the same slot for the stop screen (not the pop-up, which keeps its own lines while driving)
const stopMessage = computed<{ text: string, tone: 'busy' | 'ok' | 'error' | 'note' } | null>(() => {
  const st = props.engineer?.stop
  if (!st) return null
  if (fuelUnknownMandatory.value) return { text: t('box.fuelUnknownMandatory'), tone: 'note' }
  if (st.stopOnly && !(['tyres', 'fuel', 'repair'] as const).some(k => offered.value[k] && keep.value[k])) {
    return { text: t('box.stopOnly'), tone: 'note' }
  }
  // (owner 06/12: the computed pressures stay; "Pressioni non calcolate" is gone - the line stays empty)
  if (keep.value.tyres && boxStop.value?.cold) {
    return { text: `${t('box.pressuresLine', { list: boxStop.value.cold.map(psiText).join(' · ') })}${stopAtMinimum.value ? t('box.atMfdMinimum') : ''}`, tone: 'note' }
  }
  return null
})
// PIP-786 (owner 06/12): the one message of the Box screen, by priority - what Box is doing, the answer of the last
// Imposta, why it cannot write, then the notes. Shown in a slot of fixed height (one line).
const message = computed<{ text: string, tone: 'busy' | 'ok' | 'error' | 'note', read?: boolean } | null>(() => {
  if (blockedReason.value) return { text: blockedReason.value, tone: 'note' }
  // the first note only: one line, never cut in the middle of what to do (Fable 06/12)
  const notes = [
    fuelNote.value,
    props.engineer?.weatherSource && props.engineer.weatherSource !== 'gioco' ? t('box.weatherSource', { source: props.engineer.weatherSource }) : null,
  ].filter(Boolean)
  if (notes.length) return { text: notes[0]!, tone: 'note' }
  if (knownAnswered.value && (!known.value.ducts || known.value.guessed)) {
    return { text: known.value.ducts ? t('box.ductsGuessed') : t('box.ductsNotReadFull'), tone: 'note', read: true }
  }
  // (owner 06/12: as little text as possible - nothing to say, nothing written)
  return null
})
async function applyGrid() {
  if (!grid.value || busy.value) return
  busy.value = true
  working.value = t('box.settingSetup')
  changed.value = false
  outcome.value = null
  try {
    const request: { proposalId: string, cold: number[] | null, keepDucts: boolean, startFuelL?: number, planStopsMin?: number[],
      ductsTarget?: { front: number, rear: number } | null, fuelChoice?: BoxFuelChoice, seenCompound?: string, seenNotRace?: boolean, seenStartL?: number | null } = {
      proposalId: grid.value.id, cold: gridCold.value ? [...gridCold.value] : null, keepDucts: true, seenCompound: grid.value.compound, seenNotRace: grid.value.fuelNotRace === true, seenStartL: grid.value.fuelStartL ?? null }
    // Codex round 2: the target on screen goes with the click - Box writes no other ducts.
    if (startFuelShown.value !== null && startFuelShown.value !== grid.value.fuelStartL) request.startFuelL = startFuelShown.value
    // owner 06/12 (decision 13): practice/qualifying - the fuel row's litres, exactly as shown
    if (grid.value.fuelNotRace && fuelChoice.value) request.fuelChoice = { ...fuelChoice.value }
    // Imposta accepts exactly the visible minutes, even when no arrow was pressed.
    if (stopMarks.value.length) request.planStopsMin = [...stopMarks.value]
    const r = await props.api?.engineerApplyGrid?.(request)
    outcome.value = gridApplyOutcome(r, grid.value)
    if (r?.code === 'pressures-changed') void loadDucts(false); if (outcome.value?.tone === 'ok' && !needsHand(outcome.value)) backAfterDone()   // owner 12/12 (PIP-792): compact once read
  } catch (error: unknown) {
    outcome.value = { text: error instanceof Error && error.message ? error.message : t('box.setupNotSet'), tone: 'error' }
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
const applyPending = ref(false)            // Applica pressed while "Calcolo…" (07/12, see applyStop)
// PIP-789: no formula pressures for the tyres asked - the button says so (fuel/repair go with the tyres left out)
const stopUnavailable = computed(() => !busy.value && !nothingToDo.value && keep.value.tyres && stopAnswered.value && !calculating.value && !boxStop.value?.cold)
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
  // (07/12: the driver already pressed Applica while it calculated - no "conferma se va bene", the stop is being written;
  // Opus 07/12: only for the stop he pressed for - a different one cancels the press and is asked for)
  if (applyPending.value && stopContent(stop.value) === pendingSeen) { shownAsked = true; return }
  shownAsked = true
  let ok = false
  try { ok = (await props.api?.engineerStopShown?.({ proposalId: id }))?.ok === true } catch { ok = false }
  if (!ok) shownAsked = false
}, { immediate: true })
const stopAtMinimum = computed(() => !!boxStop.value?.cold?.some(p => p <= MFD_MIN_PSI))

// Live 07/12 (server race, stop 2): Applica pressed 2 s after the question, while it said "Calcolo…", did nothing -
// no write, no word - and at the pit entry Sara said "sosta non preparata". The press now waits for the calculation
// and writes the stop as soon as it is ready (with the switches as they are then); Rifiuta or a stop gone cancel it.
// (Astra 07/12: the press is for the stop the driver saw - a new id for new litres keeps it, a different stop (other
// tyres, fuel added or gone, a repair added or gone) cancels it: the button says "Calcolo…" again and Sara asks again)
let pendingSeen: string | null = null
const stopContent = (s: typeof stop.value) => (s
  ? `${s.tyres ? s.compound : '-'}|${s.tyresRequired ? 1 : 0}|${(s.fuelAddL ?? 0) > 0 ? 1 : 0}|${s.repair ? 1 : 0}|${s.tyresMandatory ? 1 : 0}${s.fuelMandatory ? 1 : 0}` : null)
watch(stopReady, (ready) => {
  if (!ready || !applyPending.value) return
  applyPending.value = false
  // (Sol 07/12: checked here too - this watcher may run before the content one when the new stop is ready at once)
  if (stop.value && stopContent(stop.value) === pendingSeen) void applyStop(null, { ...keep.value })
})
watch(() => stop.value?.id ?? null, (id) => { if (!id) applyPending.value = false })
watch(() => nothingToDo.value || stopUnavailable.value, (none) => { if (none) applyPending.value = false })
watch(() => stopContent(stop.value), (now) => { if (applyPending.value && now !== pendingSeen) applyPending.value = false })
// (Opus 07/12: a press cancelled - not written - lets the pop-up expire again; a written one ends with 'done')
watch(applyPending, (on, was) => { if (!on && was && !busy.value) emit('pending', false) })
async function applyStop(withTyres: boolean | null, parts: { tyres: boolean, fuel: boolean, repair: boolean } | null = null) {
  if (parts) parts = { tyres: parts.tyres || locked.value.tyres, fuel: parts.fuel || locked.value.fuel, repair: parts.repair }
  if (!stop.value || busy.value || (stopUnavailable.value && (parts ? parts.tyres : true))) return
  if (!stopReady.value) {
    if (!nothingToDo.value && !applyPending.value) {
      pendingSeen = stopContent(stop.value)
      applyPending.value = true
      // the pop-up stays open from the press to its answer (Astra 07/12: it could expire while the stop waited)
      emit('pending', true)
    }
    return
  }
  busy.value = true; emit('pending', true)   // Astra 12/12: the pop-up never expires while the stop is written
  working.value = t('box.settingStop')
  changed.value = false; let wrote = false
  outcome.value = null
  try {
    // (what the driver saw: a stop whose litres moved a little meanwhile is still his - main currentStop)
    const seen = { compound: stop.value.compound, tyres: stop.value.tyres, repair: stop.value.repair, fuelAddL: stop.value.fuelAddL }
    const r = await props.api?.engineerApplyStop?.({ proposalId: stop.value.id, withTyres, parts, cold: stopCold.value ? [...stopCold.value] : null, seen })
    wrote = r?.status === 'applied' || r?.status === 'verified' || r?.status === 'completed'; const ok = wrote
    outcome.value = { text: ok ? t('box.stopSetInMfd') : (runtimeText(r?.reason) || t('box.stopNotSet')), tone: ok ? 'ok' : 'error' }
    if (r?.code === 'pressures-changed') void loadDucts(false)
    // Pop-up (user 01/12 evening): once the stop is set up, back to the screen that was open, after the outcome is read.
    if (ok) { if (props.popup) setTimeout(() => emit('done'), DONE_AFTER_MS); else backAfterDone() }   // PIP-792: compact too
  } catch (error: unknown) {
    outcome.value = { text: error instanceof Error && error.message ? error.message : t('box.stopNotSet'), tone: 'error' }
  } finally {
    busy.value = false; if (!wrote) setTimeout(() => emit('pending', false), DONE_AFTER_MS * 2)   // (a failure: read, then it may expire)
    working.value = null
  }
}
const DONE_AFTER_MS = 1500; let unmounted = false; let doneTimer: ReturnType<typeof setTimeout> | null = null; function backAfterDone() { if (doneTimer) clearTimeout(doneTimer); const t0 = Date.now(); const tick = async () => { const busy = await props.api?.engineerAutomationBusy?.().then(r => r?.busy === true).catch(() => false); if (unmounted || outcome.value?.tone !== 'ok') { doneTimer = null; return } if (busy && Date.now() - t0 < 30000) { doneTimer = setTimeout(tick, 300); return } doneTimer = null; emit('cancel') }; doneTimer = setTimeout(tick, DONE_AFTER_MS) }   // owner 12/12 (PIP-792): compact after the green check and every click of the automation (30 s at most)
// "No" to Sara's proposal (user 01/12 evening): Sara does not talk about this stop again; back to the previous screen.
async function declineStop() {
  if (busy.value || !stop.value) return
  applyPending.value = false
  // Review 01/12 late (Codex): the refusal is for the stop on screen, and said only once it is recorded.
  let r: { ok?: boolean, reason?: string } | undefined
  busy.value = true
  try { r = await props.api?.engineerDeclineStop?.({ proposalId: stop.value.id }) } catch { r = { ok: false } } finally { busy.value = false }
  if (!r?.ok) { outcome.value = { text: runtimeText(r?.reason) || t('box.declineNotSaved'), tone: 'error' }; return }
  // On the Box screen the driver opened (user 01/12: Rifiuta there too) the screen stays, with the outcome said.
  if (props.popup) emit('done')
  else outcome.value = { text: t('box.declined'), tone: 'ok' }
}
</script>

<template>
  <!-- User 01/12 evening (mock V4, "proviamo"): one language for the whole Box screen -
       yellow border = where the wheel is (global selector); green row with a check = this is done; chosen option =
       white border with a red bar; main action = Racer Core red; secondary = outline only. -->
  <section class="box" :class="{ 'box--popup': popup }" :aria-label="t('box.aria')">
    <h2 v-if="popup" class="box__popup-title">{{ t('box.popupTitle') }}<small v-if="stop">{{ stopReasonText(stop.reason) }}</small></h2>
    <ControlKViewHeader v-else :title="grid ? t('box.titleGrid') : stop ? t('box.titleStop') : 'Box'"
                        :subtitle="!grid && stop ? stopReasonText(stop.reason) : null" action="engineer-close" :disabled="busy" @back="emit('cancel')">
      <template v-if="compactRace" #default>
        <span v-if="remainingClock" class="box__clock">{{ t('box.left', { clock: remainingClock }) }}</span>
        <strong class="box__state" :class="{ 'box__state--active': activePlan }">{{ t(activePlan ? 'box.planAccepted' : 'box.noPlan') }}</strong>
      </template>
    </ControlKViewHeader>


    <template v-if="compactRace">
      <ControlKActivePlan v-if="activePlan" :plan="activePlan" />
      <ControlKBoxStopNow :request="api?.engineerStopNow" />
    </template>
    <p v-else-if="!grid && !stop" class="box__quiet" role="status">
      <LoaderCircle v-if="engineerEmptyWaiting(engineer, loadingGame)" :size="20" class="box__spin" aria-hidden="true" />
      {{ engineerEmptyText(engineer, loadingGame) }}
    </p>

    <div v-if="grid && !popup" class="box__block">
      <!-- PIP-786 (owner 06/12): while Box calculates or writes, a veil over the whole content with a big spinner and what
           it is doing - seen even by a distracted driver; nothing under it moves -->
      <Transition name="box-feedback">
        <div v-if="veil" class="box__veil" :class="`box__veil--${veil.kind}`" role="status" aria-live="polite">
          <LoaderCircle v-if="veil.kind === 'busy'" :size="40" class="box__spin" aria-hidden="true" />
          <CircleCheck v-else-if="veil.kind === 'ok'" :size="44" :stroke-width="1.75" aria-hidden="true" />
          <CircleAlert v-else-if="veil.kind === 'warn'" :size="44" :stroke-width="1.75" aria-hidden="true" />
          <CircleX v-else :size="44" :stroke-width="1.75" aria-hidden="true" />
          <span>{{ veil.text }}</span>
          <button v-if="veil.kind === 'error' || veil.kind === 'warn'" type="button" class="box__secondary box__veil-back" data-overlay-wheel-action="engineer-outcome-back"
                  @click="veilOutcome = null">{{ t('box.back') }}</button>
        </div>
      </Transition>
      <!-- PIP-786 (owner 06/12): one row per thing Box writes - label left, value right, the same spacing everywhere;
           nothing in these rows grows or moves when Box calculates, writes or answers (that goes in the message slot). -->
      <dl class="box__facts" :inert="veil ? true : undefined">
        <div class="box__row">
          <dt class="box__label">{{ t('box.tyres') }}</dt>
          <!-- (owner 06/12: the two halves line up with the switches below; pressures on one line, fronts then rears - Fable) -->
          <dd class="box__tyres">
            <span class="box__value">{{ grid.compound === 'WET' ? t('box.wet') : t('box.dry') }}</span>
            <span v-if="gridCold" class="box__psi" :aria-label="t('box.coldAria')">
              <span class="box__psi-pair"><span>{{ psiText(gridCold[0]) }}</span><span>{{ psiText(gridCold[1]) }}</span></span>
              <span class="box__psi-pair"><span>{{ psiText(gridCold[2]) }}</span><span>{{ psiText(gridCold[3]) }}</span></span>
            </span>
          </dd>
        </div>
        <div v-if="grid.fuelNotRace" class="box__row">
          <dt class="box__label">{{ t('box.fuel') }}</dt>
          <dd><ControlKBoxFuelRow :preview="api?.engineerFuelChoice" @choice="fuelChoice = $event" @note="fuelNote = $event" /></dd>
        </div>
        <div v-else-if="startFuelShown !== null" class="box__row">
          <dt class="box__label">{{ t('box.fuel') }}</dt>
          <dd class="box__halves"><span class="box__value">{{ startFuelShown }} L</span></dd>
        </div>
      </dl>
      <div v-if="timeline && stopMarks.length" class="box__soste" :inert="veil ? true : undefined">
        <div class="box__soste-head">
          <span class="box__label">{{ t('box.stops') }}</span>
          <button v-if="canMove" type="button" class="box__icon" :disabled="atBoxPlan" :aria-label="t('box.resetStops')" :title="t('box.resetStops')"
                  data-overlay-wheel-action="engineer-stop-reset" @click="resetStops"><RotateCcw :size="18" aria-hidden="true" /></button>
        </div>
        <!-- PIP-786 (owner 06/12, Fable's layout): the ticks always at their real minute; the stops as fixed, equal boxes
             under the bar - the box chosen and its tick lit together; nothing overlaps, nothing moves but the tick -->
        <div class="box__track-row">
          <span class="box__edge">0</span>
        <div class="box__track" :class="{ 'box__track--move': canMove }" role="img" :aria-label="t('box.stopsAt', { list: stopMarks.join(', ') })"
             @pointerdown="onTrack($event, true)" @pointermove="onTrack($event)" @pointerup="endDrag" @pointercancel="endDrag">
          <i class="box__line" />
          <i v-if="timeline.windowMin" class="box__window" :style="{ left: pct(timeline.windowMin[0]), width: `calc(${pct(timeline.windowMin[1])} - ${pct(timeline.windowMin[0])})` }" /><i v-if="lateZone" class="box__window box__window--late" :style="{ left: pct(lateZone[0]), width: `calc(${pct(lateZone[1])} - ${pct(lateZone[0])})` }" />
          <i v-for="(m, i) in stopMarks" :key="`t${i}`" class="box__tick"
             :class="{ 'box__tick--moved': movedStops !== null && m !== plannedStops[i], 'box__tick--picked': stopMarks.length > 1 && i === selectedStop }"
             :style="{ left: `${ticks[i]}%` }" />
        </div>
          <span class="box__edge">{{ Math.round(timeline.raceMin) }} min</span>
        </div>
        <div class="box__chips" :style="{ gridTemplateColumns: `repeat(${stopMarks.length}, minmax(0, 1fr))` }">
          <!-- (owner 06/12: one box per stop, its own arrows - no separate pick button or arrows above) -->
          <span v-for="(m, i) in stopMarks" :key="`c${i}`" class="box__chip" :class="{ on: i === selectedStop }">
            <button v-if="canMove" type="button" class="box__chip-step" :aria-label="t('box.pitEarlier', { n: i + 1 })"
                    :data-overlay-wheel-action="`engineer-stop-earlier-${i + 1}`" @click="selectedStop = i; stepStop(-1)"><ChevronLeft :size="16" aria-hidden="true" /></button>
            <button type="button" class="box__chip-name" :aria-pressed="i === selectedStop" :data-stop-pick="i + 1"
                    @click="selectedStop = i"><span class="box__chip-pit">Pit</span> {{ i + 1 }} · {{ m }} min</button>
            <button v-if="canMove" type="button" class="box__chip-step" :aria-label="t('box.pitLater', { n: i + 1 })"
                    :data-overlay-wheel-action="`engineer-stop-later-${i + 1}`" @click="selectedStop = i; stepStop(1)"><ChevronRight :size="16" aria-hidden="true" /></button>
          </span>
        </div>
      </div>

      <div v-if="grid.stops && !engineer?.rulesFromGame" class="box__rules" :inert="veil ? true : undefined">
        <span class="box__label">{{ t('box.refuelRequired') }}</span>
        <button type="button" class="box__option" :class="{ on: ruleValue('refuelRequired') === true }" data-overlay-wheel-action="engineer-refuel-yes" @click="setRule('refuelRequired', true)">{{ t('box.yes') }}</button>
        <button type="button" class="box__option" :class="{ on: ruleValue('refuelRequired') === false }" data-overlay-wheel-action="engineer-refuel-no" @click="setRule('refuelRequired', false)">{{ t('box.no') }}</button>
        <span class="box__label">{{ t('box.tyreChangeRequired') }}</span>
        <button type="button" class="box__option" :class="{ on: ruleValue('tyreChangeRequired') === true }" data-overlay-wheel-action="engineer-tyres-yes" @click="setRule('tyreChangeRequired', true)">{{ t('box.yes') }}</button>
        <button type="button" class="box__option" :class="{ on: ruleValue('tyreChangeRequired') === false }" data-overlay-wheel-action="engineer-tyres-no" @click="setRule('tyreChangeRequired', false)">{{ t('box.no') }}</button>
      </div>

      <!-- PIP-786: one reserved place for what Box is doing or says - two lines, always there, never pushing the rest -->
      <p class="box__message" :class="message ? `box__message--${message.tone}` : null" :inert="veil ? true : undefined" role="status" aria-live="polite">
        {{ message?.text }}
        <!-- PIP-786: reading the ducts from the setup lives in the message slot - it never adds a line to the panel -->
        <button v-if="message?.read" type="button" class="box__link" :disabled="busy" data-overlay-wheel-action="engineer-read-ducts"
                @click="readDucts">{{ t('box.readDucts') }}</button>
      </p>
      <button type="button" class="box__primary" :disabled="busy || calculating || !gridCold || (grid.fuelNotRace && !fuelChoice)" :inert="veil ? true : undefined" data-overlay-wheel-action="engineer-grid-apply"
              :class="{ 'box__primary--done': gridDone }" @click="applyGrid"><Check :size="15" aria-hidden="true" />{{ gridDone ? t('box.setDone') : t('box.set') }}</button>
    </div>

    <!-- Owner 04/12: once written, the stop is shown read-only - what the game accepted, no buttons (the wheel OK
         finds nothing to press). A new proposal from Box brings the proposal view back. -->
    <div v-if="stop && engineer?.stopSet && engineer?.applied" class="box__block" role="status">
      <p class="box__set"><Check :size="16" aria-hidden="true" />{{ t('box.stopSet') }}</p>
      <div class="box__tiles" :aria-label="t('box.whatStopDoes')">
        <!-- Owner 08/12 (Monza MP 07/12): "Gomme · No" was green like the rows that do something and read as "tyres
             to change". Each row is green only for what the written stop does, as in the proposal. -->
        <div class="box__tile" :class="{ on: engineer.applied.tyres }"><b>{{ t('box.tyres') }}</b><span>{{ engineer.applied.tyres ? (engineer.applied.compound === 'WET' ? t('box.wet') : t('box.dry')) : t('box.no') }}</span></div>
        <div class="box__tile" :class="{ on: engineer.applied.fuelL > 0 }"><b><Fuel :size="14" aria-hidden="true" />{{ t('box.fuel') }}</b><span>{{ engineer.applied.fuelL > 0 ? `+${engineer.applied.fuelL} L` : t('box.no') }}</span></div>
        <!-- (night 07/12: always three lines, like the proposal - the height never depends on the damage) -->
        <div class="box__tile" :class="{ on: engineer.applied.repair }"><b><Wrench :size="14" aria-hidden="true" />{{ t('box.repair') }}</b><span><template v-if="engineer.applied.repair">{{ t('box.yes') }}<template v-if="stop.repairS"> · {{ Math.round(stop.repairS) }} s</template></template><template v-else>{{ t('box.no') }}</template></span></div>
      </div>
    </div>
    <div v-else-if="stop" class="box__block">
      <div v-if="stopVeil" class="box__veil" :class="`box__veil--${stopVeil.kind}`" role="status" aria-live="polite">
        <LoaderCircle v-if="stopVeil.kind === 'busy'" :size="40" class="box__spin" aria-hidden="true" />
        <CircleCheck v-else-if="stopVeil.kind === 'ok'" :size="44" :stroke-width="1.75" aria-hidden="true" />
        <CircleAlert v-else-if="stopVeil.kind === 'warn'" :size="44" :stroke-width="1.75" aria-hidden="true" />
        <CircleX v-else :size="44" :stroke-width="1.75" aria-hidden="true" />
        <span>{{ stopVeil.text }}</span>
        <button v-if="stopVeil.kind === 'error' || stopVeil.kind === 'warn'" type="button" class="box__secondary box__veil-back" data-overlay-wheel-action="engineer-outcome-back"
                @click="veilOutcome = null">{{ t('box.back') }}</button>
      </div>
      <!-- Each row is what the stop does: green with a check = done, grey with a cross = not done; a click switches it
           (iniziativa 29/11), what the rules require stays on, marked "obbligatorio" (no lock icon: user 01/12). -->
      <div class="box__tiles" role="group" :aria-label="t('box.whatStopDoes')" :inert="stopVeil ? true : undefined">
        <component :is="offered.tyres ? 'button' : 'div'" :type="offered.tyres ? 'button' : undefined" class="box__tile"
                   :class="{ on: offered.tyres && keep.tyres, locked: locked.tyres }" :aria-pressed="offered.tyres ? keep.tyres : undefined"
                   :aria-disabled="offered.tyres ? locked.tyres : undefined" :data-overlay-wheel-action="offered.tyres ? 'engineer-part-tyres' : undefined" :disabled="busy" @click="toggle('tyres')">
          <b><svg class="box__tyre" viewBox="0 0 24 24" aria-hidden="true"><circle cx="12" cy="12" r="9.5" stroke-width="3" /><circle cx="12" cy="12" r="4" stroke-width="1.8" /></svg>{{ t('box.tyres') }}<em v-if="locked.tyres">{{ t('box.required') }}</em></b>
          <Check v-if="offered.tyres && keep.tyres" :size="16" class="box__yes" :aria-label="t('box.doIt')" />
          <X v-else :size="14" class="box__no" :aria-label="t('box.skipIt')" />
          <span>{{ offered.tyres ? (stop.compound === 'WET' ? t('box.wet') : t('box.dry')) : t('box.no') }}</span>
        </component>
        <component :is="offered.fuel ? 'button' : 'div'" :type="offered.fuel ? 'button' : undefined" class="box__tile"
                   :class="{ on: offered.fuel && keep.fuel, locked: locked.fuel }" :aria-pressed="offered.fuel ? keep.fuel : undefined"
                   :aria-disabled="offered.fuel ? locked.fuel : undefined" :data-overlay-wheel-action="offered.fuel ? 'engineer-part-fuel' : undefined" :disabled="busy" @click="toggle('fuel')">
          <b><Fuel :size="14" aria-hidden="true" />{{ t('box.fuel') }}<em v-if="locked.fuel">{{ t('box.required') }}</em></b>
          <Check v-if="offered.fuel && keep.fuel" :size="16" class="box__yes" :aria-label="t('box.doIt')" />
          <X v-else :size="14" class="box__no" :aria-label="t('box.skipIt')" />
          <span>{{ offered.fuel ? `+${stop.fuelAddL} L` : t('box.no') }}</span>
        </component>
        <!-- Night 07/12 (live, server): the repair line was there only with damage, so the pop-up changed height and
             Applica moved ~50 px between two stops; owner 06/12 (panels never push elements, newer than the 01/12
             "only with damage") - always there, "No" and not pressable without damage, like the fuel line -->
        <component :is="offered.repair ? 'button' : 'div'" :type="offered.repair ? 'button' : undefined" class="box__tile"
                   :class="{ on: offered.repair && keep.repair }" :aria-pressed="offered.repair ? keep.repair : undefined"
                   :data-overlay-wheel-action="offered.repair ? 'engineer-part-repair' : undefined" :disabled="busy" @click="toggle('repair')">
          <b><Wrench :size="14" aria-hidden="true" />{{ t('box.repair') }}</b>
          <Check v-if="offered.repair && keep.repair" :size="16" class="box__yes" :aria-label="t('box.doIt')" />
          <X v-else :size="14" class="box__no" :aria-label="t('box.skipIt')" />
          <span>{{ offered.repair && keep.repair ? t('box.yes') : t('box.no') }}</span>
        </component>
      </div>
      <!-- PIP-786: the stop's notes share one reserved line, the buttons never move -->
      <p class="box__message" :class="stopMessage ? `box__message--${stopMessage.tone}` : null" role="status" aria-live="polite">{{ stopMessage?.text }}</p>
      <!-- User 01/12 evening: Sara's proposal is answered here, Applica / Rifiuta (same size); OK on the wheel presses the
           selected button (main.js leaves the OK to the panel while Ctrl+K is open). -->
      <div class="box__answer" :inert="stopVeil ? true : undefined">
        <!-- (no dead button: a required refuel with unknown litres - Box cannot write the stop, gomme included: only Rifiuta) -->
        <button v-if="!fuelUnknownMandatory" type="button" class="box__primary" :disabled="busy || nothingToDo" :aria-disabled="stopUnavailable ? 'true' : undefined" :aria-busy="applyPending ? 'true' : undefined" data-overlay-wheel-action="engineer-stop-confirm"
                @click="applyStop(null, { ...keep })">
          <!-- owner 05/12: while the pressures are calculated the button itself says so, big (the small line was missed) -->
          <!-- (07/12: pressed while calculating - it says it will write as soon as it can) -->
          <!-- (Codex r2: selectable, a no-op - disabling it moved the wheel selection onto Rifiuta or a part) -->
          <template v-if="stopUnavailable"><X :size="15" aria-hidden="true" />{{ t('box.stopNoPressures') }}</template>
          <template v-else-if="!stopReady && !busy && !nothingToDo"><LoaderCircle :size="15" class="box__spin" aria-hidden="true" />{{ applyPending ? t('box.applying') : t('box.calculating') }}</template>
          <template v-else><Check :size="15" aria-hidden="true" />{{ popup ? t('box.apply') : t('box.set') }}</template>
        </button>
        <button type="button" class="box__secondary" :disabled="busy" data-overlay-wheel-action="engineer-stop-decline"
                @click="declineStop"><X :size="15" aria-hidden="true" />{{ t('box.decline') }}</button>
      </div>
    </div>

    <!-- User 01/12: no "valori aggiornati" line - the driver expects the values to follow the weather on their own. -->

  </section>
</template>
<style scoped src="./ControlKEngineerPanel.css"></style>
