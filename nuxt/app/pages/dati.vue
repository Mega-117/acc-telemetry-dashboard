<script setup lang="ts">
import RcButton from '~/components/ui/RcButton.vue'
import { vRcSwitch } from '~/directives/rcSwitch'
import { computed, ref, onMounted, onBeforeUnmount, watch } from 'vue'
import { useFirebaseAuth } from '~/composables/useFirebaseAuth'
import { useTelemetryGateway } from '~/composables/useTelemetryGateway'
import { useSessionLoader } from '~/composables/useSessionLoader'
import { mergeSessionsDeterministic } from '~/services/telemetry/telemetryMergeService'
import { sessionGame } from '~/services/telemetry/gameIdentity'
import { sessionDataCheck, sessionSettled, sessionDataReferences, stintDataFacts, stintEndFacts, lapStatus } from '~/services/session-detail/sessionDataPresentation'
import { noteFeatureUse } from '~/services/usage/featureUseNote'
import { formatLapTime, formatTrackName, formatCarName } from '~/utils/telemetryFormat'
import { lapCountLabel, sessionKindLabel } from '~/services/session-detail/sessionPresentation'
import { brakeColor, pressureColor, tyreColor, type BrakePad } from '~/utils/temperatureColor'
import type { FullSession, SectorTelemetry, SessionDocument } from '~/types/telemetry'
import { useI18n, type TranslationKey } from '~/i18n'
import { localFilesFingerprint, type LocalFileStamp } from '~/services/telemetry/localFilesFingerprint'
import { datiViewFor, rememberDatiView } from '~/services/session-detail/datiPageMemory'

definePageMeta({ layout: 'dashboard' })
const { t, intlLocale } = useI18n()
const gateway = useTelemetryGateway('acc')
const loader = useSessionLoader()
const { profileUser, cloudSessionReady } = useFirebaseAuth()
const sessions = ref<SessionDocument[]>([])
const sessionId = ref(''), stintNumber = ref(0), lapNumber = ref(0)
const full = ref<FullSession | null>(null)
const busy = ref(false), error = ref(''), updatedAt = ref('')
let revision = 0, timer: ReturnType<typeof setInterval> | undefined
let refreshing = false
type Selection = { sessionId?: string; latestId?: string; stint?: number; lap?: number }
const storageKey = () => `rc:dati:${profileUser.value?.uid ?? ''}`
// PIP-616: two tabs, Giro (the recorded lap, ACC Drive TELEMETRY) and Box (live, ACC Drive ENGINEER).
type DataTab = 'giro' | 'box'
const TAB_KEY = 'rc:dati:tab'
function rememberedTab(): DataTab {
  try { return localStorage.getItem(TAB_KEY) === 'box' ? 'box' : 'giro' } catch { return 'giro' }
}
const tab = ref<DataTab>('giro')
function selectTab(value: DataTab) {
  tab.value = value
  try { localStorage.setItem(TAB_KEY, value) } catch { /* Storage can be disabled. */ }
}
function remembered(): Selection {
  try { return JSON.parse(localStorage.getItem(storageKey()) || '{}') } catch { return {} }
}
const latest = computed(() => sessions.value[0])
const stints = computed(() => full.value?.stints ?? [])
const stint = computed(() => stints.value.find(s => s.stint_number === stintNumber.value))
const laps = computed(() => stint.value?.laps ?? [])
const lap = computed(() => laps.value.find(l => l.lap_number === lapNumber.value))
const references = computed(() => sessionDataReferences(full.value))
const facts = computed(() => stintDataFacts(stint.value))
// 02/11: the bottom row and the stint's pressure loss are stint facts, as ACC Drive (they do not follow the lap).
const stintEnd = computed(() => stintEndFacts(full.value, stintNumber.value))
// ACC Drive: hovering Perdita shows the loss of the whole stint (TOTAL LOSS) in the same cell.
const showStintLoss = ref(false)
const bestLap = computed(() => references.value.best)
// Sim racing colours: fuchsia = best of the session, green = best of this stint, white = valid.
type LapLike = { lap_time_ms?: number, is_valid?: boolean, has_pit_stop?: boolean, pit_out_lap?: boolean }
const clean = (l?: LapLike): l is LapLike => !!l && !!l.is_valid && !l.has_pit_stop && !l.pit_out_lap && Number(l.lap_time_ms) > 0
const stintBest = computed(() => {
  const times = laps.value.filter(clean).map(l => l.lap_time_ms)
  return times.length ? Math.min(...times) : null
})
function isBestLap(l?: LapLike) { return clean(l) && !!bestLap.value && l.lap_time_ms === bestLap.value }
function isStintBest(l?: LapLike) { return clean(l) && !isBestLap(l) && l.lap_time_ms === stintBest.value }
const isLatest = computed(() => sessionId.value === latest.value?.sessionId)
// PIP-613: the ACC Drive telemetry panel, compact. Laps recorded before the per-lap summary
// (`lap.telemetry`) show "--" in the same places the values will fill.
const tel = computed(() => lap.value?.telemetry)
type WheelKind = 'pressure' | 'tyre' | 'brake'
type WheelKey = 'high' | 'avg' | 'low' | 'loss'
// Label, key and the one-line explanation shown on hover (translation keys).
const wheelColumns: { title: TranslationKey, unit: string, kind: WheelKind, hint: TranslationKey, rows: [TranslationKey, WheelKey, TranslationKey][] }[] = [
  { title: 'data.col.pressures', unit: 'psi', kind: 'pressure', hint: 'data.col.pressuresHint',
    rows: [['data.cell.max', 'high', 'data.cell.pressureMax'], ['data.cell.avg', 'avg', 'data.cell.pressureAvg'], ['data.cell.loss', 'loss', 'data.cell.pressureLoss']] },
  { title: 'data.col.tyreTemp', unit: '°C', kind: 'tyre', hint: 'data.col.tyreTempHint',
    rows: [['data.cell.max', 'high', 'data.cell.tyreMax'], ['data.cell.avg', 'avg', 'data.cell.tempAvg'], ['data.cell.min', 'low', 'data.cell.tyreMin']] },
  { title: 'data.col.brakeTemp', unit: '°C', kind: 'brake', hint: 'data.col.brakeTempHint',
    rows: [['data.cell.max', 'high', 'data.cell.brakeMax'], ['data.cell.avg', 'avg', 'data.cell.tempAvg'], ['data.cell.min', 'low', 'data.cell.brakeMin']] },
]
// The lap and its sectors as one small table: read across to compare the sectors.
const lapColumns = computed(() => [
  { title: t('sessionDetail.chart.lap', { lap: lap.value?.lap_number ?? '' }), time: lap.value?.lap_time_ms ?? null, data: tel.value?.lap, lap: true, best: isBestLap(lap.value), stintBest: isStintBest(lap.value), unreliable: false },
  // A sector counts as best only on a valid lap with reliable sectors (not the pit-out lap).
  ...sectors.value.map((time, i) => ({ title: t('telemetry.sector', { n: i + 1 }), time, data: tel.value?.sectors?.[i], lap: false,
    best: time !== null && !!lap.value?.is_valid && sectorsReliable.value && time === bestSectors.value[i], stintBest: false, unreliable: time !== null && !sectorsReliable.value })),
])
const sectorsReliable = computed(() => lap.value?.sectors_reliable !== false)
const lapRows = computed<{ label: string, hint: string, value: (data?: SectorTelemetry) => string }[]>(() => [
  { label: t('data.rows.top'), hint: t('data.rows.topHint'), value: d => kmh(d?.top_kmh) },
  { label: t('data.rows.avg'), hint: t('data.rows.avgHint'), value: d => kmh(d?.avg_kmh) },
  { label: t('data.rows.tc'), hint: t('data.rows.tcHint'), value: d => count(d?.tc) },
  { label: t('data.rows.abs'), hint: t('data.rows.absHint'), value: d => count(d?.abs) },
])
const assists = computed(() => {
  const a = tel.value?.assists
  return a ? `TC ${count(a.tc)} · TC2 ${count(a.tc2)} · ABS ${count(a.abs)}` : '--'
})
const PAD: Record<string, BrakePad> = { standard: 'standard', endurance: 'endurance', wet: 'wet', qualy: 'qualy' }
const finite = (value: unknown): value is number => typeof value === 'number' && Number.isFinite(value)
/** The four values of a cell (FL FR / RL RR), with the ACC Drive colour where it has one. */
function wheelCells(kind: WheelKind, key: WheelKey) {
  const reading = tel.value
  const source = kind === 'pressure' ? reading?.pressure : kind === 'tyre' ? reading?.tyre_temp : reading?.brake_temp
  const values = (source as Record<string, (number | null)[]> | undefined)?.[key]
  // Always four cells: a missing reading shows "--" on its own and never hides the other wheels.
  return [0, 1, 2, 3].map((wheel) => {
    const value = kind === 'pressure' && key === 'loss' && showStintLoss.value ? stintEnd.value.pressureLoss[wheel] ?? null : values?.[wheel] ?? null
    if (kind === 'pressure') {
      // The pressure drop in orange (as ACC Drive); max and average against the target window.
      const color = key === 'loss' ? (finite(value) ? '#ffa94d' : null) : pressureColor(value, !!reading?.tyre?.wet)
      return { text: number(value, key === 'loss' ? 2 : 1), color }
    }
    const axle = wheel < 2 ? 'front' : 'rear'
    const color = kind === 'tyre'
      ? tyreColor(value, !!reading?.tyre?.wet)
      : brakeColor(value, axle, PAD[String((axle === 'front' ? reading?.brakes?.front_pad : reading?.brakes?.rear_pad) ?? '').toLowerCase()])
    return { text: finite(value) ? `${Math.round(value)}°` : '--', color }
  })
}
const percent = (values?: (number | null)[]) => [0, 1, 2, 3].map(i => values?.[i]).map(v => finite(v) ? `${v.toFixed(1)}%` : '--')
// ACC's compound string is "dry_compound"/"wet_compound": the wet flag says the same, readably.
const tyreType = computed(() => tel.value?.tyre ? (tel.value.tyre.wet ? t('data.wet') : t('data.dry')) : '--')
const brakeType = computed(() => {
  const b = tel.value?.brakes
  if (!b?.front_pad) return '--'
  return b.rear_pad && b.rear_pad !== b.front_pad ? `${b.front_pad} / ${b.rear_pad}` : b.front_pad
})
const sectors = computed(() => [0, 1, 2].map(i => lap.value?.sector_times_ms?.[i] ?? null))
// Best sectors of the session (valid laps with reliable sectors): shown in purple, as in ACC Drive.
const bestSectors = computed(() => [0, 1, 2].map(i => {
  const values = stints.value.flatMap(s => s.laps).filter(l => l.is_valid && l.sectors_reliable).map(l => l.sector_times_ms?.[i]).filter((v): v is number => typeof v === 'number' && v > 0)
  return values.length ? Math.min(...values) : null
}))
const kmh = (value?: number | null) => typeof value === 'number' ? `${value.toFixed(1)} km/h` : '--'
const count = (value?: number | null) => typeof value === 'number' ? String(value) : '--'
// ↑ ↓ (buttons or keys) move to the previous or next lap of the stint, as in ACC Drive.
function stepLap(direction: -1 | 1) {
  const index = laps.value.findIndex(l => l.lap_number === lapNumber.value)
  const next = laps.value[index + direction]
  if (next) lapNumber.value = next.lap_number
}
function onKey(event: KeyboardEvent) {
  if (tab.value !== 'giro' || (event.key !== 'ArrowUp' && event.key !== 'ArrowDown')) return
  if ((event.target as HTMLElement | null)?.closest?.('select, input, textarea')) return
  event.preventDefault()
  stepLap(event.key === 'ArrowUp' ? -1 : 1)
}
const startAir = computed(() => stintEnd.value.startAir)
const startTrack = computed(() => stintEnd.value.startTrack)
function recordedTemp(value: unknown) { return typeof value === 'number' && Number.isFinite(value) ? value : null }
/** Change from the start of the stint to its end (ACC Drive: stint start vs stint end). */
function delta(start: number | null, now: unknown) {
  const value = recordedTemp(now)
  return start === null || value === null ? null : value - start
}
const signed = (value: number | null) => value === null ? '--' : `${value >= 0 ? '+' : ''}${value.toFixed(2)}°`
function saveSelection() {
  if (!profileUser.value || !sessionId.value) return
  try { localStorage.setItem(storageKey(), JSON.stringify({ sessionId: sessionId.value, latestId: latest.value?.sessionId, stint: stintNumber.value, lap: lapNumber.value })) } catch { /* Storage can be disabled. */ }
}
function reconcileSelection(saved?: Selection) {
  if (!stints.value.some(s => s.stint_number === stintNumber.value)) stintNumber.value = saved?.stint && stints.value.some(s => s.stint_number === saved.stint) ? saved.stint : stints.value.at(-1)?.stint_number ?? 0
  if (!laps.value.some(l => l.lap_number === lapNumber.value)) lapNumber.value = saved?.lap && laps.value.some(l => l.lap_number === saved.lap) ? saved.lap : laps.value.at(-1)?.lap_number ?? 0
}
// PIP-743: the laps drawn against the logger's counters and the list's summary. Only a settled
// session (the list and the detail are the same save, none in the last 10 minutes): date_end moves at
// every save, so a session being driven is left out. Run on open and on every refresh, once per save
// (Codex 06/11: a session that settles while the page is open is checked too).
const checkedSaves = new Set<string>()
function runDataCheck(id: string, result: FullSession | null) {
  const listed = sessions.value.find(s => s.sessionId === id)
  const end = result?.session_info?.date_end
  if (!sessionSettled(listed?.meta?.date_end, end, Date.now())) return
  const key = `${id}|${end}`
  if (checkedSaves.has(key)) return
  checkedSaves.add(key)
  const check = sessionDataCheck(result, listed?.summary)
  if (check) noteFeatureUse({ event: 'data.session_check', ...check })
}
// (Astra 19/12) every read of a session's detail has a number: only the newest one is shown, so an older answer that
// arrives late (background refresh, 10 s poll, a new selection) never takes the laps back
let detailSeq = 0
async function selectSession(id: string, restore = false) {
  const request = ++revision, uid = profileUser.value?.uid, seq = ++detailSeq
  sessionId.value = id; full.value = null; stintNumber.value = 0; lapNumber.value = 0
  error.value = ''; busy.value = true
  try {
    const result = await gateway.getSessionDetail(id, uid, { warmupSessions: false })
    if (request !== revision || seq !== detailSeq || uid !== profileUser.value?.uid) return
    full.value = result
    if (!result) error.value = t('data.errors.detail')
    runDataCheck(id, result)
    reconcileSelection(restore ? remembered() : undefined); saveSelection()
    updatedAt.value = new Date().toLocaleTimeString(intlLocale.value)
  } catch { if (request === revision) error.value = t('data.errors.session') }
  finally { if (request === revision) busy.value = false }
}
function sorted(values: SessionDocument[]) {
  return values.filter(s => sessionGame(s) === 'acc').sort((a, b) => b.meta.date_start.localeCompare(a.meta.date_start))
}
// List 18/12 point 9 (19/12): the same session shown again is refreshed in place - no blank page, no spinner
let firstLoad = true
async function refreshShown(id: string) {
  if (refreshing) return
  refreshing = true
  const request = revision, uid = profileUser.value?.uid, seq = ++detailSeq
  try {
    const result = await gateway.getSessionDetail(id, uid, { warmupSessions: false })
    if (request !== revision || seq !== detailSeq || uid !== profileUser.value?.uid || sessionId.value !== id) return
    // (Astra 19/12) a refresh that fails says so: the view on screen is the one from before
    if (!result) { error.value = t('data.errors.refresh'); return }
    full.value = result
    runDataCheck(id, result)
    reconcileSelection(); saveSelection()
    updatedAt.value = new Date().toLocaleTimeString(intlLocale.value)
  } catch { if (request === revision && seq === detailSeq) error.value = t('data.errors.refresh') }
  finally { refreshing = false }
}
async function load() {
  const request = ++revision, uid = profileUser.value?.uid
  // List 18/12 point 9 (19/12): the last view of this pilot at once, then refreshed (it took 0.5-0.9 s each time)
  // (Astra 19/12) only the first load after coming back: a later reload (↻, account ready) keeps what the pilot picked
  const cached = firstLoad ? datiViewFor(uid) : null
  firstLoad = false
  if (cached) {
    sessions.value = cached.sessions; sessionId.value = cached.sessionId; full.value = cached.full
    stintNumber.value = cached.stint; lapNumber.value = cached.lap; updatedAt.value = cached.updatedAt; error.value = ''
  } else { full.value = null; sessions.value = []; sessionId.value = ''; error.value = '' }
  if (!uid) { busy.value = false; return }
  busy.value = !cached
  try {
    const values = await gateway.loadSessions(uid, true, { sourceMode: 'local_first', context: 'dati' })
    if (request !== revision || uid !== profileUser.value?.uid) return
    sessions.value = sorted(values)
    const saved = remembered()
    // A newly driven session wins over an old historical selection.
    const id = saved.latestId === latest.value?.sessionId && sessions.value.some(s => s.sessionId === saved.sessionId) ? saved.sessionId! : latest.value?.sessionId
    if (id && cached?.full && id === cached.sessionId) { busy.value = false; await refreshShown(id) }
    else if (id) await selectSession(id, id === saved.sessionId)
    else busy.value = false
    if (gateway.error.value) error.value = gateway.error.value
  } catch { if (request === revision) { error.value = t('sessions.loadError'); busy.value = false } }
}
// Owner 03/12: reload only when the newest own session files changed (services/telemetry/localFilesFingerprint.ts),
// and in any case once a minute (Codex 03/12: a session imported with an old date, a deletion, a session that
// settles later). The fingerprint counts as seen only once its reload was applied, so a failed read is retried.
let lastLocalPrint: string | null = null
let skippedPolls = 0
const FULL_RELOAD_EVERY_POLLS = 6
async function refreshLocal() {
  if (refreshing || busy.value || !profileUser.value) return
  refreshing = true
  const request = revision, uid = profileUser.value.uid
  try {
    const api = (window as Window & { electronAPI?: { getRecentSessionFiles?: () => Promise<{ ok?: boolean; files?: LocalFileStamp[] } | null> } }).electronAPI
    const recent = api?.getRecentSessionFiles ? await api.getRecentSessionFiles().catch(() => null) : null
    const print = recent?.ok ? localFilesFingerprint(recent.files) : null
    if (print !== null && print === lastLocalPrint && skippedPolls < FULL_RELOAD_EVERY_POLLS - 1) { skippedPolls += 1; return }
    skippedPolls = 0
    const local = await loader.loadFromLocalFiles(uid)
    if (request !== revision || uid !== profileUser.value?.uid) return
    const previousLatest = latest.value?.sessionId
    sessions.value = sorted(mergeSessionsDeterministic(local, sessions.value, { localWins: true, includeSyncedLocal: true }))
    if (latest.value && previousLatest !== latest.value.sessionId) {
      await selectSession(latest.value.sessionId)
      // Astra 03/12: seen only if the new session really loaded; otherwise the next poll retries it.
      lastLocalPrint = request === revision && full.value ? print : null
      return
    }
    // Poll only the selected local file; historical cloud data is immutable here.
    if (local.some(s => s.sessionId === sessionId.value)) {
      // Watching the last lap: a new lap takes over, like the live ACC Drive panel.
      const onLast = lapNumber.value === laps.value.at(-1)?.lap_number && stintNumber.value === stints.value.at(-1)?.stint_number
      const watched = { stint: stintNumber.value, lap: lapNumber.value }
      const seq = ++detailSeq
      const result = await gateway.getSessionDetail(sessionId.value, uid, { warmupSessions: false })
      if (request !== revision || seq !== detailSeq || uid !== profileUser.value?.uid) return
      // Astra 03/12: a failed read keeps the lap on screen and is retried at the next poll (never a blank minute).
      if (!result) { lastLocalPrint = null; return }
      full.value = result
      runDataCheck(sessionId.value, result)
      // Only if the pilot did not pick another lap while the file was loading.
      if (onLast && stintNumber.value === watched.stint && lapNumber.value === watched.lap) { stintNumber.value = stints.value.at(-1)?.stint_number ?? 0; lapNumber.value = stints.value.at(-1)?.laps.at(-1)?.lap_number ?? 0 }
      reconcileSelection(); saveSelection()
      updatedAt.value = new Date().toLocaleTimeString(intlLocale.value)
      lastLocalPrint = print
    } else lastLocalPrint = print
  } catch { if (request === revision) error.value = t('data.errors.refresh') }
  finally { refreshing = false }
}
watch(stintNumber, () => { reconcileSelection(); saveSelection() })
watch(lapNumber, saveSelection)
watch(() => profileUser.value?.uid, () => { void load() })
watch(cloudSessionReady, () => { void load() })
onMounted(() => { tab.value = rememberedTab(); void load(); timer = setInterval(() => { void refreshLocal() }, 10000); window.addEventListener('keydown', onKey) })
onBeforeUnmount(() => {
  revision++; clearInterval(timer); window.removeEventListener('keydown', onKey)
  const uid = profileUser.value?.uid
  if (uid && sessionId.value && full.value) {
    rememberDatiView({ uid, sessions: sessions.value, sessionId: sessionId.value, full: full.value,
      stint: stintNumber.value, lap: lapNumber.value, updatedAt: updatedAt.value })
  }
})
const time = (value: number | null | undefined) => value && value > 0 ? formatLapTime(value) : '--'
const number = (value: number | null | undefined, digits = 1) => typeof value === 'number' && Number.isFinite(value) ? value.toFixed(digits) : '--'
// Damage is the repair time in the pit (ms), as the ACC menu shows it.
const repair = (value: number | null | undefined) => typeof value !== 'number' ? '--' : value > 0 ? formatLapTime(value) : t('data.none')
// Damage at the end of the stint (ACC Drive shows the stint's last state, not the selected lap).
const repairTotal = computed(() => {
  const { damageBody: body, damageSuspension: suspension } = stintEnd.value
  return body !== null && suspension !== null ? body + suspension : null
})
// ACC Drive: delta yellow when the temperature went down, red when it went up.
const deltaClass = (value: number | null) => value === null || value === 0 ? undefined : value < 0 ? 'cooler' : 'warm'
</script>


<template>
  <LayoutPageContainer class="data-page">
    <div v-rc-switch class="data-tabs rc-switch" role="tablist" :aria-label="t('data.viewAria')">
      <button type="button" role="tab" :aria-selected="tab === 'giro'" :class="{ active: tab === 'giro' }" :title="t('data.tabLapTitle')" @click="selectTab('giro')">{{ t('data.lap') }}</button>
      <button type="button" role="tab" :aria-selected="tab === 'box'" :class="{ active: tab === 'box' }" :title="t('data.tabBoxTitle')" @click="selectTab('box')">{{ t('data.tabBox') }}</button>
    </div>
    <DatiBoxPanel v-if="tab === 'box'" />
    <template v-else>
    <!-- One bar: session, latest, stint, refresh; the context line under it. -->
    <div class="data-bar">
      <select class="data-session" :value="sessionId" :disabled="busy || !sessions.length" :aria-label="t('data.session')" @change="selectSession(($event.target as HTMLSelectElement).value)">
        <option v-if="!sessions.length" value="">{{ t('tracks.noSession') }}</option>
        <option v-for="s in sessions" :key="s.sessionId" :value="s.sessionId">{{ new Date(s.meta.date_start).toLocaleString(intlLocale, { dateStyle: 'short', timeStyle: 'short' }) }} · {{ formatTrackName(s.meta.track) }} · {{ formatCarName(s.meta.car) }} · {{ sessionKindLabel(s.meta.session_type) }}</option>
      </select>
      <select v-if="stints.length" v-model.number="stintNumber" class="data-stint" :disabled="busy || !stints.length" aria-label="Stint">
        <option v-for="s in stints" :key="s.stint_number" :value="s.stint_number">Stint {{ s.stint_number }} · {{ lapCountLabel(s.laps.length) }}</option>
      </select>
      <RcButton v-if="sessions.length" type="button" :disabled="!latest || busy || isLatest" @click="latest && selectSession(latest.sessionId)">{{ t('overview.lastSession') }}</RcButton>
      <button type="button" class="data-refresh" :disabled="busy" :aria-label="t('data.refresh')" :title="t('data.refresh')" @click="load">↻</button>
    </div>
    <p v-if="sessions.length" class="data-meta">{{ isLatest ? t('data.latest') : t('data.historic') }}<template v-if="updatedAt"> · {{ t('data.updated', { time: updatedAt }) }}</template></p>
    <p v-if="error" class="data-error" role="alert">{{ error }}</p>
    <p v-if="busy && !full" role="status" class="data-empty">{{ t('common.loadingData') }}</p>
    <p v-else-if="!sessions.length" class="data-empty">{{ t('data.empty') }}</p>

    <div v-else class="tele" :aria-busy="busy">
      <!-- Laps of the stint -->
      <aside class="tele-laps">
        <div class="tele-laps-head">
          <h2>{{ t('stats.trend.laps') }}</h2>
          <span class="tele-steps">
            <button type="button" :aria-label="t('data.prevLap')" :title="`${t('data.prevLap')} (↑)`" :disabled="!laps.length || lapNumber === laps[0]?.lap_number" @click="stepLap(-1)">↑</button>
            <button type="button" :aria-label="t('data.nextLap')" :title="`${t('data.nextLap')} (↓)`" :disabled="!laps.length || lapNumber === laps.at(-1)?.lap_number" @click="stepLap(1)">↓</button>
          </span>
        </div>
        <div class="tele-lap-list">
          <button v-for="l in laps" :key="l.lap_number" type="button" class="tele-lap"
            :class="{ selected: l.lap_number === lapNumber, invalid: l.is_valid === false, best: isBestLap(l), 'stint-best': isStintBest(l) }"
            :aria-pressed="l.lap_number === lapNumber" :title="lapStatus(l)" @click="lapNumber = l.lap_number">
            <span>{{ l.lap_number }}</span><strong>{{ time(l.lap_time_ms) }}</strong>
          </button>
        </div>
        <p v-if="!laps.length" class="tele-note">{{ t('data.noLaps') }}</p>
      </aside>

      <div class="tele-main">
        <!-- Per wheel (FL FR / RL RR) and car -->
        <p class="tele-section">{{ t('data.tyresBrakes') }} <small>· {{ t('data.perWheel') }}</small>
          <span class="tele-legend" :aria-label="t('data.legend.aria')"><i style="background: rgb(0, 0, 200)" />{{ t('data.legend.cold') }}<i style="background: rgb(0, 200, 0)" />{{ t('data.legend.ok') }}<i style="background: rgb(230, 230, 0)" />{{ t('data.legend.warm') }}<i style="background: rgb(255, 0, 0)" />{{ t('data.legend.hot') }}</span></p>
        <div class="tele-grid">
          <section v-for="column in wheelColumns" :key="column.title" class="tele-col">
            <h3 :title="t(column.hint)">{{ t(column.title) }} <small>{{ column.unit }}</small></h3>
            <div v-for="[label, key, hint] in column.rows" :key="key" class="tele-cell" :class="{ 'is-hover-total': column.kind === 'pressure' && key === 'loss' }"
              :title="t(column.kind === 'pressure' && key === 'loss' && showStintLoss ? 'data.cell.pressureLossStint' : hint)"
              :tabindex="column.kind === 'pressure' && key === 'loss' ? 0 : undefined"
              @mouseenter="column.kind === 'pressure' && key === 'loss' && (showStintLoss = true)" @mouseleave="showStintLoss = false"
              @focus="column.kind === 'pressure' && key === 'loss' && (showStintLoss = true)" @blur="showStintLoss = false">
              <span class="tele-label">{{ t(column.kind === 'pressure' && key === 'loss' && showStintLoss ? 'data.cell.lossStint' : label) }}</span>
              <div class="tele-wheels"><b v-for="(cell, i) in wheelCells(column.kind, key)" :key="i" :style="cell.color ? { color: cell.color } : undefined">{{ cell.text }}</b></div>
            </div>
          </section>
          <section class="tele-col">
            <h3>{{ t('data.tyres') }}</h3>
            <div class="tele-cell"><span class="tele-label">{{ t('data.type') }}</span><strong class="tele-value">{{ tyreType }}</strong></div>
            <div class="tele-cell"><span class="tele-label">{{ t('data.set') }}</span><strong class="tele-value">{{ count(tel?.tyre?.set) }}</strong></div>
            <!-- Car settings next to compound and pads (ACC gives no tyre wear). -->
            <div class="tele-cell" :title="t('data.aidsHint')"><span class="tele-label">{{ t('data.aids') }}</span><strong class="tele-value">{{ assists }}</strong></div>
          </section>
          <section class="tele-col">
            <h3>{{ t('data.brakes') }}</h3>
            <div class="tele-cell"><span class="tele-label">{{ t('data.type') }}</span><strong class="tele-value">{{ brakeType }}</strong></div>
            <div class="tele-cell"><span class="tele-label">{{ t('data.pads') }}</span><div class="tele-wheels"><b v-for="(v, i) in percent(tel?.brakes?.pad_life)" :key="i">{{ v }}</b></div></div>
            <div class="tele-cell"><span class="tele-label">{{ t('data.discs') }}</span><div class="tele-wheels"><b v-for="(v, i) in percent(tel?.brakes?.disc_life)" :key="i">{{ v }}</b></div></div>
          </section>
        </div>

        <!-- Lap and sectors -->
        <p class="tele-section">{{ t('data.lapAria') }}</p>
        <!-- One table on the same five columns: labels, then lap and sectors to read across. -->
        <div class="tele-table" role="table" :aria-label="t('data.lapAria')">
          <!-- Rows are display: contents (the grid keeps its five columns); they give readers the table's rows. -->
          <div class="tele-tr" role="row">
          <span class="tele-th" role="columnheader" />
          <span v-for="col in lapColumns" :key="col.title" class="tele-th" role="columnheader">{{ col.title }}</span>
          </div>
          <div class="tele-tr" role="row">
          <span class="tele-rh" role="rowheader" :title="t('data.timeHint')">{{ t('data.time') }}</span>
          <span v-for="col in lapColumns" :key="`t-${col.title}`" class="tele-td tele-td--time" role="cell"
            :class="{ 'lap-time': col.lap, invalid: col.lap && lap?.is_valid === false, best: col.best, 'stint-best': col.stintBest, unreliable: col.unreliable }"
            :title="col.unreliable ? t('data.unreliable') : undefined">{{ time(col.time) }}<small v-if="col.unreliable"> *</small></span>
          </div>
          <div v-for="row in lapRows" :key="row.label" class="tele-tr" role="row">
            <span class="tele-rh" role="rowheader" :title="row.hint">{{ row.label }}</span>
            <span v-for="col in lapColumns" :key="`${row.label}-${col.title}`" class="tele-td" role="cell">{{ row.value(col.data) }}</span>
          </div>
        </div>

        <!-- Session, stint, damage, conditions -->
        <p class="tele-section">{{ t('data.conditions') }}</p>
        <div class="tele-row tele-row--facts">
          <!-- Same five columns as the rows above, each card with its title. -->
          <section class="tele-card">
            <h3>{{ t('data.session') }}</h3>
            <dl>
              <div><dt>{{ t('sessions.common.best') }}</dt><dd class="best-lap">{{ time(references.best) }}</dd></div>
              <div><dt>{{ t('data.optimal') }}</dt><dd>{{ time(references.optimal) }}</dd></div>
              <div><dt>{{ t('sessions.common.average') }}</dt><dd>{{ time(references.average) }}</dd></div>
            </dl>
          </section>
          <section class="tele-card">
            <h3>Stint</h3>
            <dl>
              <div><dt>{{ t('data.time') }}</dt><dd>{{ time(facts.duration) }}</dd></div>
              <div><dt>{{ t('data.fuel') }}</dt><dd>{{ number(facts.consumed, 2) }} L</dd></div>
              <div><dt>{{ t('data.box.perLap') }}</dt><dd>{{ number(facts.perLap, 2) }} L</dd></div>
            </dl>
          </section>
          <section class="tele-card">
            <h3>{{ t('data.damage') }}</h3>
            <dl :title="t('data.damageHint')">
              <div><dt>{{ t('data.bodyCap') }}</dt><dd>{{ repair(stintEnd.damageBody) }}</dd></div>
              <div><dt>{{ t('data.suspensionCap') }}</dt><dd>{{ repair(stintEnd.damageSuspension) }}</dd></div>
              <div><dt>{{ t('data.box.total') }}</dt><dd>{{ repair(repairTotal) }}</dd></div>
            </dl>
          </section>
          <section class="tele-card">
            <h3>{{ t('sessionDetail.conditions.air') }}</h3>
            <dl>
              <div><dt>{{ t('data.start') }}</dt><dd>{{ number(startAir, 1) }}°</dd></div>
              <div><dt>{{ t('data.delta') }}</dt><dd :class="deltaClass(delta(startAir, stintEnd.endAir))">{{ signed(delta(startAir, stintEnd.endAir)) }}</dd></div>
            </dl>
          </section>
          <section class="tele-card">
            <h3>{{ t('sessions.list.track') }}</h3>
            <dl>
              <div><dt>{{ t('data.start') }}</dt><dd>{{ number(startTrack, 1) }}°</dd></div>
              <div><dt>{{ t('data.delta') }}</dt><dd :class="deltaClass(delta(startTrack, stintEnd.endTrack))">{{ signed(delta(startTrack, stintEnd.endTrack)) }}</dd></div>
            </dl>
          </section>
        </div>
        <p v-if="lapColumns.some(c => c.unreliable)" class="tele-note">* {{ t('data.unreliableNote') }}</p>
        <p v-if="lap && !tel" class="tele-note">-- = {{ t('data.oldLapNote') }}</p>
      </div>
    </div>
    </template>
  </LayoutPageContainer>
</template>

<style scoped lang="scss">
// PIP-613: the ACC Drive telemetry panel in the Racer Core language: dark cells, thin borders,
// small titles, tabular numbers; everything visible without scrolling on a desktop window.
@use '@/assets/scss/racing-settings' as controls;
@use '@/assets/scss/phone' as phone;
$line: #ffffff24;
$cell: #ffffff08;
.data-page { @include controls.tokens; }
h2, h3 { margin: 0; font-family: 'Racer Display', 'Arial Narrow', sans-serif; font-style: italic; font-weight: 700; text-transform: uppercase; }
// I bottoni d'azione usano il comune .rc-btn: il vecchio stile resta solo ai controlli a icona.
// :where() tiene l'esclusione degli switcher a specificita' zero: i controlli compatti (.tele-steps, .tele-lap) devono continuare a vincere come prima.
button:not(.rc-btn):where(:not(.rc-switch button)) { @include controls.action; }
select { @include controls.select; }

// Giro / Box: selettore .rc-switch del tema (come Sessione / Telemetria), qui solo il margine.
.data-tabs { margin-bottom: 12px; }
.data-bar { display: flex; gap: 10px; align-items: center; }
.data-session { flex: 1; min-width: 0; }
.data-stint { flex: 0 0 170px; }
.data-refresh { min-width: 44px; font-size: 18px; }
.data-meta { margin: 8px 0 14px; color: var(--rc-ink-faint); font-size: 11px; }
.data-error { color: #ff899a; font-size: 12px; }
.data-empty { padding: 32px 16px; @include controls.veil; color: var(--rc-ink); }

.tele { display: grid; grid-template-columns: 150px minmax(0, 1fr); gap: 10px; }
.tele-laps { display: flex; flex-direction: column; min-height: 0; border: 1px solid $line; background: $cell; padding: 10px 0;
  h2 { padding: 0 12px 8px; font-size: 14px; } }
.tele-lap-list { flex: 1; overflow: auto; max-height: 560px; }
.tele-lap { display: flex; align-items: baseline; gap: 10px; width: 100%; padding: 5px 12px; border: 0; background: none; clip-path: none; color: #e6e6ea; text-align: left; font-variant-numeric: tabular-nums; cursor: pointer;
  &::after { display: none; }
  span { width: 18px; color: var(--rc-ink-faint); font-size: 12px; text-align: right; }
  strong { font: 600 14px/1.3 'Inter', sans-serif; }
  &:hover { background: #ffffff0d; }
  &.invalid strong { color: #ff5a6e; }
  // The best lap of the session in fuchsia, as everywhere in sim racing; valid laps stay white.
  &.best strong { color: #e14bff; }
  &.stint-best strong { color: #3ddc5a; }
  &.selected { box-shadow: inset 3px 0 #ff0024; background: #ff002426; strong { color: var(--rc-ink); } }
  &.best.selected strong { color: #e14bff; }
  &.stint-best.selected strong { color: #3ddc5a; }
  &.invalid.selected strong { color: #ff5a6e; } }
.tele-laps-head { display: flex; align-items: center; justify-content: space-between; padding: 0 8px 8px 12px; h2 { padding: 0; } }
.tele-steps { display: flex; gap: 4px;
  button { min-width: 26px; min-height: 26px; padding: 0; clip-path: none; font-size: 13px; } }
.tele-note { margin: 8px 0 0; padding: 0 12px; color: #77777d; font-size: 11px; }
.tele-main .tele-note { padding: 0; }

.tele-main { display: grid; gap: 8px; min-width: 0; align-content: start; }
// Small group label with a thin line: what to look at, without boxing the panel again.
.tele-section { display: flex; align-items: center; gap: 10px; margin: 4px 0 -2px; color: var(--rc-ink-muted); font-size: 11px; font-weight: 700; letter-spacing: .08em; text-transform: uppercase;
  small { color: #77777d; font-weight: 500; letter-spacing: 0; text-transform: none; }
  &::after { content: ''; flex: 1; height: 1px; background: var(--rc-surface-3); }
  &:first-child { margin-top: 0; } }
.tele-legend { display: inline-flex; align-items: center; gap: 5px; order: 2; color: var(--rc-ink-faint); font-size: 11px; font-weight: 500; letter-spacing: 0; text-transform: none;
  i { width: 8px; height: 8px; margin-left: 6px; } }
.tele-section::after { order: 1; }
[title] { cursor: help; }
// Lap and sectors: label column + four value columns, aligned to the five-column grid.
.tele-tr { display: contents; }
.tele-table { display: grid; grid-template-columns: repeat(5, minmax(0, 1fr)); column-gap: 10px; border: 1px solid $line; background: $cell; padding: 6px 0; font-variant-numeric: tabular-nums;
  // The cells sit inside .tele-tr (rows for screen readers): a direct child selector missed them, 16 px and no padding.
  // :where keeps it weaker than the header and lap-time rules below.
  :where(.tele-tr) > span { padding: 3px 12px; font-size: 13px; }
  .tele-th { color: var(--rc-ink); font: italic 700 13px 'Racer Display', 'Arial Narrow', sans-serif; text-transform: uppercase; text-align: center; padding-bottom: 6px; border-bottom: 1px solid $line; margin-bottom: 3px; }
  .tele-rh { color: var(--rc-ink-muted); font-weight: 700; text-align: right; }
  .tele-td { color: #e6e6ea; font-weight: 600; text-align: center; }
  .tele-td--time { font-size: 14px; }
  .lap-time { color: var(--rc-ink); }
  .invalid { color: #ff5a6e; }
  .best { color: #e14bff; }
  .stint-best { color: #3ddc5a; }
  .unreliable { color: var(--rc-ink-faint); font-style: italic; } }
.tele-grid { display: grid; grid-template-columns: repeat(5, minmax(0, 1fr)); gap: 10px; }
// Same rows in every column (title + three cells), so all cell edges line up.
.tele-col { display: grid; grid-template-rows: auto repeat(3, 1fr); gap: 6px;
  h3 { font-size: 13px; text-align: center; small { color: var(--rc-ink-faint); font: 500 11px 'Inter', sans-serif; text-transform: none; } } }
.tele-cell { display: grid; justify-items: center; gap: 4px; min-height: 56px; padding: 5px 6px; border: 1px solid $line; background: $cell; align-content: center; }
.tele-label { color: var(--rc-ink-muted); font-size: 11px; font-weight: 700; text-transform: uppercase; letter-spacing: .04em; }
.tele-wheels { display: grid; grid-template-columns: repeat(2, minmax(0, auto)); gap: 2px 14px; font: 600 14px/1.25 'Inter', sans-serif; font-variant-numeric: tabular-nums; color: #e6e6ea; b { font-weight: 600; } }
.tele-value { font: 600 14px/1.25 'Inter', sans-serif; color: #e6e6ea; &.muted { color: var(--rc-ink-faint); font-size: 11px; font-weight: 500; text-align: center; } }

.tele-row { display: grid; gap: 10px; }
.tele-row--lap { grid-template-columns: repeat(5, minmax(0, 1fr)); }
.tele-row--facts { grid-template-columns: repeat(5, minmax(0, 1fr)); }
.tele-card { padding: 8px 12px; border: 1px solid $line; @include controls.veil;
  h3 { margin-bottom: 6px; font-size: 13px; text-align: center; }
  dl { display: grid; gap: 3px; margin: 0; }
  // Label right, value left: the colons line up in every card.
  dl > div { display: grid; grid-template-columns: 1fr 1fr; gap: 6px; font-size: 13px; }
  dt { text-align: right; }
  dt { color: var(--rc-ink-muted); font-weight: 700; &::after { content: ':'; } }
  dd { margin: 0; color: #e6e6ea; font-weight: 600; font-variant-numeric: tabular-nums; }
  .lap-time { color: var(--rc-ink); &.invalid { color: #ff5a6e; } }
  .sector-time { color: #e6e6ea; }
  .best, .best-lap { color: #e14bff; }
  .warm { color: #ff5a6e; }
  .cooler { color: #ffd400; } }
.tele-cell.is-hover-total { cursor: help; &:focus-visible { outline: 2px solid var(--rc-ink); outline-offset: -2px; } }

@media (max-width: 1100px) {
  .tele-grid, .tele-row--lap, .tele-row--facts { grid-template-columns: repeat(3, minmax(0, 1fr)); }
}
@media (max-width: 720px) {
  .tele { grid-template-columns: 1fr; }
  .tele-lap-list { display: flex; max-height: none; overflow-x: auto; }
  .tele-lap { flex: 0 0 auto; }
  .tele-grid, .tele-row--lap, .tele-row--facts { grid-template-columns: repeat(2, minmax(0, 1fr)); }
  .data-bar { flex-wrap: wrap; .data-session { flex-basis: 100%; } }
}
// PIP-823: on a phone the laps are a row to swipe and the panel uses the whole width.
@include phone.touch {
@media (max-width: 720px) {
  .tele { grid-template-columns: minmax(0, 1fr); }
  .tele-lap { min-height: 44px; align-items: center; width: auto; span { width: auto; } }
  .tele-steps button { min-width: 44px; min-height: 44px; }
  .data-stint { flex: 1 1 0; min-width: 0; }
  .data-bar { row-gap: 8px; :deep(.rc-btn) { padding-inline: 12px; } }
  .tele-section { flex-wrap: wrap; }
  .tele-table { column-gap: 0; :where(.tele-tr) > span { padding: 3px 2px; } .tele-rh { padding-right: 6px; } }
}
}
</style>
