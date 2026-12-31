<script setup lang="ts">
import { useTouchLayout } from '~/composables/usePhoneLayout'
import StintBoard from '~/components/session-detail/StintBoard.vue'
import { sameClass, comparisonClass, sessionFastest } from '~/services/session-detail/stintReview'
import RcButton from '~/components/ui/RcButton.vue'
import { vRcSwitch } from '~/directives/rcSwitch'
import { Info } from '@lucide/vue'
import { sessionDataReferences } from '~/services/session-detail/sessionDataPresentation'
import SessionSummaryStrip from '~/components/session-detail/SessionSummaryStrip.vue'
import { repeatsSessionTimes, showStintTarget, stintTypeLabel, gripAbbreviation, lapPointAppearance, lapCountLabel, deltaClass } from '~/services/session-detail/sessionPresentation'
import { useHeaderBack } from '~/composables/useHeaderBack'
import { initialDetailTab, lapTokenInArchive } from '~/utils/sessionDetailTab'
import { noteFeatureUse } from '~/services/usage/featureUseNote'
// ============================================
// SessionDetailPage - Master / Detail Layout
// Now connected to Firebase for real data
// ============================================

import { computed, ref, shallowRef, onMounted, watch, nextTick } from 'vue'
import { localLapSource, type IracingSession, type LocalGameBridge } from '~/services/telemetry/lapSources'
import { evoModule } from '~/simulators/evo/module'
import { useLapRequest } from '~/composables/useLapRequest'
import { Line } from 'vue-chartjs'
import {
  Chart as ChartJS,
  CategoryScale,
  LinearScale,
  PointElement,
  LineElement,
  Title,
  Tooltip,
  Legend,
  Filler,
  type ChartDataset,
  type LegendItem,
  type ScriptableLineSegmentContext,
  type TooltipItem
} from 'chart.js'
import zoomPlugin from 'chartjs-plugin-zoom'
import { useTelemetryData } from '~/composables/useTelemetryData'
import {
  formatLapTime,
  formatCarName,
  formatTrackName,
  formatDateFull,
  formatTime,
  getSessionTypeLabel,
  getCarCategory,
  MAX_REASONABLE_LAP_MS
} from '~/utils/telemetryFormat'
import type { FullSession, SessionDocument } from '~/types/telemetry'
import { useTelemetryGateway } from '~/composables/useTelemetryGateway'
import { runSessionValidation } from '~/composables/useDebugValidator'
import { usePilotContext } from '~/composables/usePilotContext'
import { useFirebaseAuth } from '~/composables/useFirebaseAuth'
import { standingsManufacturerFromModel, standingsManufacturerLogo } from '~/services/overlay/standingsManufacturer'
import { usePublicPath } from '~/composables/usePublicPath'
import { autoSelectComparisonStints } from '~/services/session-detail/sessionCompareService'
import { recordingGame, sessionGame } from '~/services/telemetry/gameIdentity'
import { recordedSessionForDetail, sessionDetailTrackId, formatRecordedNumber, compatibleRecordedSession, lapOpensTelemetry } from '~/services/session-detail/recordedSessionAdapter'
import { vehicleSessionReferences } from '~/services/session-detail/vehicleSessionReferences'
import CommonSessionDetail from '~/components/sessions/CommonSessionDetail.vue'
import { getSessionDetailLoadError } from '~/services/session-detail/loadSessionDetailViewModel'
import {
  buildBestSectorSummary,
  buildComparisonRows,
  buildSessionDetailStint,
  buildSessionDetailLaps
} from '~/services/session-detail/sessionComparisonTableService'
import { timeToSeconds, secondsToTime } from '~/services/session-detail/sessionMath'
import { buildSessionDisplayModel } from '~/services/session-detail/buildSessionDisplayModel'
import {
  buildIncludedLapSummary,
  buildBoundaryLapExclusions,
  buildLapExclusionKey,
  buildLapTooltipLines,
  buildLapTooltipTitle,
  filterIncludedLapPoints,
  normalizeLapSeries,
  type LapSeriesSource,
  type NormalizedLapPoint
} from '~/services/session-detail/sessionLapSeries'
import { getRaceFuelBucket } from '~/services/telemetry/raceFuelClassification'
import type {
  TheoreticalReferenceDetails,
  TheoreticalReferenceSource
} from '~/services/telemetry/theoreticalTimesCalculator'
import type { SessionDetailLap, SessionDetailStint } from '~/types/sessionDetailViewModel'
import SessionDetailPanel from '~/components/session-detail/SessionDetailPanel.vue'
import SessionAnalysisPanel from '~/components/session-detail/analysis/SessionAnalysisPanel.vue'
import { analysisSessionToken } from '~/services/telemetry/lapAnalysis'
import { stintDepartureFuel } from '~/services/telemetry/raceFuelClassification'
import { sessionKindBests, type SessionKindBests } from '~/services/telemetry/lapChoice'
import type { StintSummary } from '~/services/telemetry/stintBlock'
import type { CompareTarget } from '~/composables/useCompareTargets'
import { useI18n } from '~/i18n'
import { parseTelemetryDate } from '~/utils/telemetryFormat'

ChartJS.register(CategoryScale, LinearScale, PointElement, LineElement, Title, Tooltip, Legend, Filler, zoomPlugin)

const currentUserNickname = ref<string>('')

const props = defineProps<{ sessionId: string; externalUserId?: string }>()
const emit = defineEmits<{ back: [], 'go-to-track': [trackId: string] }>()
const { t, locale, intlLocale } = useI18n()
const headerBack = useHeaderBack(() => emit('back'), () => t('sessionDetail.back'))

// Is this a shared session from another user?
const isSharedSession = computed(() => !!props.externalUserId)

const showDetailedLaps = ref(false)

// ========================================
// LAP EXCLUSION SYSTEM
// ========================================
const excludedLaps = ref<Set<string>>(new Set())
const excludedLapsB = ref<Set<string>>(new Set()) // For Stint B in compare mode
const excludedLapsCrossB = ref<Set<string>>(new Set()) // For Session B in cross-session mode
const showLapManager = ref(false)
type SessionChartRef = { chart?: ChartJS<'line'> }
// `_role` finds a series without reading its (translated) legend label.
type SessionChartDataset = ChartDataset<'line', Array<number | null>> & { _points?: NormalizedLapPoint[]; _role?: 'a' | 'b' | 'theo' | 'target' | 'grip' }

const chartRef = ref<SessionChartRef | null>(null)

// Layout mode for Stint Stats Card (1-5 variants)
const stintLayoutMode = ref<1 | 2 | 3 | 4 | 5>(1)
// Comparison visibility is independent from the retained A/B selection.
const comparisonOpen = ref(false)
// Racing style theme - fixed to gold
const racingStyle = ref<'gold'>('gold')
// Compare table style mode: A=Gold, B=DualColor, C=Neutral, D=Gold+Badge
const compareStyleMode = ref<'A' | 'B' | 'C' | 'D'>('A')

function toggleLapExclusion(lapKey: string) {
  const newSet = new Set(excludedLaps.value)
  if (newSet.has(lapKey)) {
    newSet.delete(lapKey)
  } else {
    newSet.add(lapKey)
  }
  excludedLaps.value = newSet
}

function toggleLapExclusionB(lapKey: string) {
  const newSet = new Set(excludedLapsB.value)
  if (newSet.has(lapKey)) {
    newSet.delete(lapKey)
  } else {
    newSet.add(lapKey)
  }
  excludedLapsB.value = newSet
}

// Cross-session exclusion toggle (uses lapNumber field)
function toggleLapExclusionCrossB(lapKey: string) {
  const newSet = new Set(excludedLapsCrossB.value)
  if (newSet.has(lapKey)) {
    newSet.delete(lapKey)
  } else {
    newSet.add(lapKey)
  }
  excludedLapsCrossB.value = newSet
}

function resetExcludedLaps() {
  excludedLaps.value = new Set()
}

function resetExcludedLapsB() {
  excludedLapsB.value = new Set()
}

function resetExcludedLapsCrossB() {
  excludedLapsCrossB.value = new Set()
}

function resetZoom() {
  if (chartRef.value?.chart) {
    chartRef.value.chart.resetZoom()
  }
}

function zoomIn() {
  if (chartRef.value?.chart) {
    chartRef.value.chart.zoom(1.2)
  }
}

function zoomOut() {
  if (chartRef.value?.chart) {
    chartRef.value.chart.zoom(0.8)
  }
}

// ========================================
// FIREBASE DATA LOADING
// ========================================
const telemetryGateway = useTelemetryGateway()

const { getTheoreticalTimes, fetchSessionFull } = telemetryGateway
const commonSession = ref<FullSession | null>(null)
const originalSession = ref<FullSession | null>(null)
const fullSession = ref<FullSession | null>(null)
const isEvoSession = computed(() => recordingGame(originalSession.value) === 'evo')
// PIP-797: an EVO session shows its Telemetria when this PC has the telemetry of its laps (the EVO logger's own
// folder, matched by the recording's id); otherwise it stays as before, without the tab.
const evoLocal = shallowRef<IracingSession | null>(null)
const localBridge = (): LocalGameBridge | null =>
  typeof window === 'undefined' ? null : ((window as Window & { electronAPI?: LocalGameBridge }).electronAPI ?? null)
watch(() => isEvoSession.value ? String((originalSession.value as { session_id?: unknown } | null)?.session_id ?? '') : '', async id => {
  evoLocal.value = null
  const b = localBridge()
  if (!id || !b || !evoModule.local) return
  const found = (await evoModule.local.list(b).catch(() => [])).find(s => s.sessionId === id && s.laps.length > 0) ?? null
  if (id === String((originalSession.value as { session_id?: unknown } | null)?.session_id ?? '')) evoLocal.value = found
}, { immediate: true })
const evoLapSource = computed(() => { const b = localBridge(); return evoLocal.value && b && evoModule.local ? localLapSource('evo', evoModule.local, b, evoLocal.value) : null })
// The Telemetria is hidden only for an EVO session without lap telemetry on this PC.
const telemetryOff = computed(() => isEvoSession.value && !evoLocal.value)
// An EVO lap opens in the Telemetria only when its own trace is on this PC (never another lap instead; Astra 13/12).
const evoTraceLaps = computed(() => new Set((evoLocal.value?.laps ?? []).map(l => l.lap_number)))
const lapOpens = (lap: { lap?: number, lapNumber?: number }) => lapOpensTelemetry({ hidden: telemetryOff.value, evo: isEvoSession.value, traceLaps: evoTraceLaps.value }, Number(lap.lap ?? lap.lapNumber))
// PIP-618: "Avanzata" tab, the lap analysis (our Track Titan) from the logger's lap files.
// Lap files carry the session id of the logger (YYYYMMDD_HHMMSS); other sessions have none.
// 01/11 (user decision): three views on one level, each named by its question: Passo e costanza (the
// session), Dove migliorare (the two laps, corner by corner), Telemetria (every channel). They replace
// Sessione | Telemetria and the Semplice / Avanzata switch inside Telemetria.
type DetailTab = 'sessione' | 'avanzata'
// 01/11: two views, Sessione and Telemetria. "Dove migliorare" repeated the Telemetria: its two own pieces moved
// there (the whole-session zones beside the corner list, the advice of the opened corner).
const DETAIL_TABS: { id: DetailTab, label: 'sessionDetail.header.tabPace' | 'sessionDetail.header.tabTelemetry', title: 'sessionDetail.header.tabPaceTitle' | 'sessionDetail.header.tabTelemetryTitle' }[] = [
  { id: 'sessione', label: 'sessionDetail.header.tabPace', title: 'sessionDetail.header.tabPaceTitle' },
  { id: 'avanzata', label: 'sessionDetail.header.tabTelemetry', title: 'sessionDetail.header.tabTelemetryTitle' },
]
const detailTab = ref<DetailTab>('sessione')
/** The two views of the lap comparison share one panel: switching between them keeps the laps and the reference. */
const lapView = computed(() => detailTab.value === 'avanzata')
// 01/11 (Codex): once opened, the Telemetria stays mounted (hidden on Sessione): the laps chosen, a lap by link
// and the removed reference are still there when the driver comes back.
const panelMounted = ref(lapView.value)
watch(lapView, on => { if (on) panelMounted.value = true })
// 01/11: the session page (Sessione and Telemetria alike) uses the whole window (menus unchanged): switching
// between the two views never moves the tabs (02/11: the narrow Sessione made them jump right).
function setWideMain(on: boolean) {
  if (typeof document === 'undefined') return
  if (on) document.documentElement.style.setProperty('--app-main-max-width', 'none')
  else document.documentElement.style.removeProperty('--app-main-max-width')
}
onMounted(() => setWideMain(true))
onBeforeUnmount(() => setWideMain(false))
// PIP-635: si apre sulla Telemetria quando i giri possono esserci (programma desktop, o archivio online
// del pilota visto dal coach); altrimenti, o se poi non ci sono giri, resta Sessione. Una scelta dell'utente vince sempre.
const tabChosen = ref(false)
// 02/11: the view that leaves fades out (150 ms), then the new one fades in. The switch moves at once
// (pendingTab), the content changes after the exit. No wait with reduced motion.
const pendingTab = ref<DetailTab | null>(null)
let leaveTimer: ReturnType<typeof setTimeout> | null = null
const VIEW_LEAVE_MS = 150
function chooseTab(tab: DetailTab) {
  tabChosen.value = true
  if (leaveTimer) { clearTimeout(leaveTimer); leaveTimer = null }
  const reduced = typeof window !== 'undefined' && window.matchMedia?.('(prefers-reduced-motion: reduce)').matches
  if (tab === detailTab.value || reduced || typeof window === 'undefined') { pendingTab.value = null; detailTab.value = tab; return }
  pendingTab.value = tab
  leaveTimer = setTimeout(() => { leaveTimer = null; detailTab.value = tab; pendingTab.value = null }, VIEW_LEAVE_MS)
}
const shownTab = computed(() => pendingTab.value ?? detailTab.value)
onBeforeUnmount(() => { if (leaveTimer) clearTimeout(leaveTimer) })
// A lap clicked in the Sessione table opens Telemetria with that lap as "Tu" (Garage 61's lap list).
// Owner 13/12: the same lap clicked again after choosing another one in the panel opens it again (useLapRequest).
const { lap: analysisLap, request: requestAnalysisLap } = useLapRequest()
function openLapTelemetry(lap: { lap?: number, lapNumber?: number }) {
  if (!lapOpens(lap)) return
  void requestAnalysisLap(Number(lap.lap ?? lap.lapNumber) || null)
  chooseTab('avanzata')
}
function onTelemetryUnavailable() { if (!tabChosen.value) detailTab.value = 'sessione' }
const analysisToken = computed(() => analysisSessionToken(
  (originalSession.value as { session_id?: unknown } | null)?.session_id,
  props.sessionId,
  originalSession.value?.session_info?.date_start ?? fullSession.value?.session_info?.date_start,
))
// 02/11: each lap knows its stint's departure fuel (PIP-649 rule): "Stint qualifica" / "Stint gara" in Cambia.
// dev.10: + the stint, the lap's fuel used and the pit flags, for the stint block under the Telemetria map.
// dev.11 (Codex): the stint is this page's own stint number (session.stints, same order), the key of its stint
// table and of stintSummaries: one numbering, whatever the file stored (0, missing). The logger never repeats one.
const analysisLaps = computed(() => (fullSession.value?.stints ?? []).flatMap((stint, index) => (stint.laps ?? []).map(lap => ({ lap, stintFuel: stintDepartureFuel(stint), stint: session.value?.stints?.[index]?.number ?? index + 1 })))
  .map(({ lap, stintFuel, stint }) => ({ stint_fuel: stintFuel, stint, lap_number: lap.lap_number, lap_time_ms: lap.lap_time_ms ?? null, is_valid: lap.is_valid ?? null, sector_times_ms: lap.sectors_reliable ? lap.sector_times_ms ?? null : null,
    air_temp: lap.air_temp ?? null, road_temp: lap.road_temp ?? null, track_grip_status: lap.track_grip_status ?? null,
    fuel_used: typeof lap.fuel_start === 'number' && typeof lap.fuel_remaining === 'number' ? Math.round((lap.fuel_start - lap.fuel_remaining) * 100) / 100 : null,
    has_pit_stop: lap.has_pit_stop ?? null, pit_out_lap: lap.pit_out_lap ?? null, fuel_remaining: typeof lap.fuel_remaining === 'number' ? lap.fuel_remaining : null })))
// PIP-632: traccia d'uso nel diario quando si apre la Telemetria (solo il numero di giri).
watch(detailTab, (tab, before) => { if (tab !== 'sessione' && before === 'sessione' && !isEvoSession.value) noteFeatureUse({ event: 'telemetry.opened', laps: analysisLaps.value.length }) })

const isLoading = ref(true)
const loadError = ref<string | null>(null)

// 02/11 (user decision): no "Condividi sessione" any more (3 shared sessions in all, 2 by the owner); links
// already sent still open. Laps are shared from the Telemetria.
const showAutoSelectToast = ref(false)
let autoSelectToastTimer: ReturnType<typeof setTimeout> | null = null


// Get pilot context (will be set when coach views a pilot)
const targetUserId = usePilotContext()
// PIP-651: a shared link carries the tab it was shared from (?tab=telemetria).
const sharedTab = useRoute().query.tab
// Keep explicit links, otherwise start with the session summary.
watch(originalSession, (session) => {
  if (!session || tabChosen.value) return
  detailTab.value = initialDetailTab({
    evo: isEvoSession.value, foreign: !!props.externalUserId, hasLapToken: !!analysisToken.value, viewingPilot: !!targetUserId.value,
    desktop: typeof window !== 'undefined' && typeof (window as Window & { electronAPI?: { listLapTraces?: unknown } }).electronAPI?.listLapTraces === 'function',
    inArchive: lapTokenInArchive(analysisToken.value),
    requested: sharedTab === 'telemetria' || sharedTab === 'migliorare' ? 'avanzata' : sharedTab === 'sessione' ? 'sessione' : undefined,
  })
}, { immediate: true })

// PIP-728 (review 21/12): the local summaries are brought to the current best rules in the background; when that
// rewrites this session's summary the open page reads it again, quietly (no loading screen, the old view kept on error).
async function loadDetail(quiet = false) {
  if (!quiet) { isLoading.value = true; loadError.value = null }
  try {
    const result = await telemetryGateway.getSessionDetailViewModel({
      sessionId: props.sessionId,
      externalUserId: props.externalUserId,
      targetUserId: targetUserId.value
    })

    currentUserNickname.value = result.currentUserNickname
    originalSession.value = result.fullSession
    const sharedInput = recordedSessionForDetail(result.fullSession)
    if (result.fullSession && !sharedInput) {
      commonSession.value = result.fullSession
      fullSession.value = null
    } else {
      fullSession.value = sharedInput
    }
    loadError.value = result.loadError

    if (result.fullSession) {
      console.log(
        '[SESSION_DETAIL] Loaded session:',
        result.fullSession.session_info.track,
        result.fullSession.stints.length,
        'stints',
        props.externalUserId ? '(SHARED)' : ''
      )
    }
  } catch (error: unknown) {
    console.error('[SESSION_DETAIL] Load error:', error)
    if (!quiet) loadError.value = getSessionDetailLoadError(error)
  } finally {
    isLoading.value = false

    // DEV: Auto-run validation tests
    if (import.meta.env.DEV && fullSession.value && !isEvoSession.value) {
      // Use nextTick to ensure session computed is updated
      nextTick(() => {
        runSessionValidation(session.value, fullSession.value)
      })
    }
  }
}
onMounted(() => loadDetail())
function reloadAfterRewrite(event: Event) {
  const detail = (event as CustomEvent<{ uid?: string | null, scope?: string }>).detail || {}
  if (detail.scope === 'local-summaries' && !props.externalUserId) void loadDetail(true)
}
onMounted(() => window.addEventListener('acc:telemetry-cache-invalidated', reloadAfterRewrite))
onBeforeUnmount(() => window.removeEventListener('acc:telemetry-cache-invalidated', reloadAfterRewrite))

// ========================================
// COMPARE MODE STATE - Checkbox-based
// ========================================
const compareModeActive = ref(false)
const compareSelection = ref<number[]>([])
const activeTableTab = ref<string>('COMPARE') // COMPARE, A-{stintNum}, B-{stintNum}

const isCompareMode = computed(() => comparisonOpen.value && compareModeActive.value && compareSelection.value.length === 2)
const stintA = computed(() => compareSelection.value[0] ?? selectedStintNumber.value)
const stintB = computed(() => compareSelection.value[1] ?? null)

function handleStintClick(stintNum: number) {
  if (compareModeActive.value) {
    toggleCompareSelection(stintNum)
  } else if (hasBuilderContent.value) {
    // When builder has content, row clicks are IGNORED
    // The right panel is now f(builder), not f(viewedStint)
    // User must use Reset to return to navigation mode
    return
  } else {
    selectedStintNumber.value = stintNum
  }
}

function toggleCompareSelection(stintNum: number) {
  const idx = compareSelection.value.indexOf(stintNum)
  if (idx >= 0) {
    compareSelection.value.splice(idx, 1)
  } else if (compareSelection.value.length < 2) {
    compareSelection.value.push(stintNum)
  }
}

function toggleCompareMode() {
  compareModeActive.value = !compareModeActive.value
  if (!compareModeActive.value) {
    compareSelection.value = []
    activeTableTab.value = 'A'
    // Also clear cross-session
    crossSessionId.value = null
    crossSessionData.value = null
  }
}

// ========================================
// CROSS-SESSION COMPARE
// ========================================
const showSessionPicker = ref(false)
const crossSessionId = ref<string | null>(null)
const crossSessionData = ref<FullSession | null>(null)
const isCrossSessionMode = computed(() => comparisonOpen.value && crossSessionId.value !== null)

// External session (from shared link)
const crossSessionUserId = ref<string | null>(null)
const { currentUser: comparisonCurrentUser, cloudSessionReady: referencesAuthReady } = useFirebaseAuth()
const crossSessionNickname = ref<string | null>(null)
const isExternalSession = computed(() => !!crossSessionUserId.value && crossSessionUserId.value !== comparisonCurrentUser.value?.uid)

function openSessionPicker() {
  comparisonOpen.value = true
  showSessionPicker.value = true
}

// Auto-select best stints when Session B is loaded for immediate comparison
function autoSelectBestStints(sessionBData: FullSession): void {
  const { primaryStint: s1StintNum, secondaryStint: s2BestStintNum } = autoSelectComparisonStints({
    primarySession: session.value, secondarySession: sessionBData,
    bestRaceStint: bestRaceStint.value, bestQualyStint: bestQualyStint.value
  })
  if (!s1StintNum || !s2BestStintNum) return
  // --- Apply selections ---
  selectedCrossStintA.value = s1StintNum
  stintASource.value = 'a'
  selectedCrossStintB.value = s2BestStintNum
  stintBSource.value = 'b'

  console.log(`[AUTO-SELECT] S1 best: #${s1StintNum}, S2 best: #${s2BestStintNum}`)

  // Show toast notification
  if (autoSelectToastTimer) clearTimeout(autoSelectToastTimer)
  showAutoSelectToast.value = true
  autoSelectToastTimer = setTimeout(() => {
    showAutoSelectToast.value = false
  }, 5000)
}

let comparisonLoadVersion = 0
const comparisonLoadError = ref<string | null>(null)
async function handleSessionBSelect(sessionId: string, userId?: string, nickname?: string) {
  clearCrossSession()
  clearCompare()
  referenceRemoved.value = false
  const version = ++comparisonLoadVersion
  comparisonLoadError.value = null
  showSessionPicker.value = false
  try {
    // The picker lists the signed-in user's sessions; shared links supply their owner explicitly.
    const ownerId = userId || comparisonCurrentUser.value?.uid
    if (!ownerId) throw new Error('Utente non disponibile')
    const data = await fetchSessionFull(sessionId, ownerId)
    if (version !== comparisonLoadVersion) return
    if (!data) throw new Error('Sessione non disponibile')
    crossSessionId.value = sessionId
    crossSessionUserId.value = ownerId
    crossSessionNickname.value = nickname || (ownerId === comparisonCurrentUser.value?.uid ? currentUserNickname.value : null)
    const sharedInput = recordedSessionForDetail(data)
    if (!sharedInput || !fullSession.value || !compatibleRecordedSession(fullSession.value, sharedInput) || (!userId && !isEvoSession.value && !sameClass(fullSession.value.session_info.car, sharedInput.session_info.car))) throw new Error('Gioco o variante pista non compatibile')
    crossSessionData.value = sharedInput
    activeTableTab.value = 'COMPARE'
    autoSelectBestStints(sharedInput)
    // PIP-652: the same session is compared in the Telemetria too: its laps become references there.
    const token = analysisSessionToken((data as { session_id?: unknown }).session_id, sessionId, data.session_info?.date_start)
    const mine = ownerId === comparisonCurrentUser.value?.uid
    const when = String(data.session_info?.date_start ?? '')
    compareTarget.value = token ? { ownerUid: ownerId, sessionToken: token, sharedSessionId: mine ? null : sessionId,
      label: mine ? t('sessionDetail.compare.sessionOf', { date: `${when.slice(8, 10)}/${when.slice(5, 7)}` }) : (nickname || t('sessions.picker.driver')) } : null
    // PIP-695: seen from the Telemetria the toast speaks of laps, not stints.
    const day = `${when.slice(8, 10)}/${when.slice(5, 7)}`
    compareLapsToast.value = mine ? t('telemetry.choice.compareAdded', { date: day }) : t('telemetry.choice.compareAddedOf', { date: day, driver: nickname || t('sessions.picker.driver') })
  } catch {
    if (version === comparisonLoadVersion) comparisonLoadError.value = t('sessionDetail.compare.loadError')
  }
}

// PIP-652: one "Confronta" for the whole page. The picked session drives the stint comparison (Sessione)
// and brings its laps to the Telemetria; a lap link goes to the Telemetria as the reference.
const compareTarget = ref<CompareTarget | null>(null)
const pendingLapLink = ref<string | null>(null)
// 01/11: ✕ on the reference takes the comparison away from the whole page (the session compared too) and
// stays: leaving the lap views, reloading their laps or a link still downloading never brings it back.
// A new choice (Confronta, a link, Cambia) clears it.
const referenceRemoved = ref(false)
function removeCompare() {
  referenceRemoved.value = true
  pendingLapLink.value = null
  clearCrossSession()
  clearCompare()
  comparisonOpen.value = false
}
// Keyboard on the three views (tabs pattern): ← → move, Home / End jump.
function onTabKey(event: KeyboardEvent) {
  const order = DETAIL_TABS.map(tab => tab.id)
  const at = order.indexOf(shownTab.value)
  const next = event.key === 'ArrowRight' ? order[(at + 1) % order.length] : event.key === 'ArrowLeft' ? order[(at - 1 + order.length) % order.length]
    : event.key === 'Home' ? order[0] : event.key === 'End' ? order[order.length - 1] : null
  if (!next) return
  event.preventDefault()
  // The element is read now: after the tick event.currentTarget is null (Codex 01/11).
  const list = event.currentTarget as HTMLElement | null
  chooseTab(next)
  void nextTick(() => list?.querySelector<HTMLElement>('[aria-selected="true"]')?.focus())
}
const compareLapsToast = ref('')
// PIP-695: a session link pasted in the Telemetria's "Cambia il riferimento": its lap token and track.
async function readLinkedSession(sessionId: string, userId: string) {
  const data = await fetchSessionFull(sessionId, userId)
  // PIP-794: with its game, so a link to another game's session is refused (watertight simulators).
  return data ? { sessionToken: analysisSessionToken((data as { session_id?: unknown }).session_id, sessionId, data.session_info?.date_start), track: String(data.session_info?.track ?? ''), game: recordingGame(data) } : null
}

// 02/11: "I miei giri" of the Riferimento window shows the best qualifying and race lap of each past session:
// the summaries of the driver's newest sessions (one page, as the "Affianca" list), read once per driver.
const sessionBestsCache = new Map<string, Promise<Record<string, SessionKindBests>>>()
function readSessionBests(ownerUid: string) {
  let pending = sessionBestsCache.get(ownerUid)
  if (!pending) {
    const own = ownerUid === comparisonCurrentUser.value?.uid
    pending = telemetryGateway.getSessionsPage(own ? undefined : ownerUid, {}, 1, 50, true).then(({ sessions }) => {
      if (!sessions.length) throw new Error('no sessions read')
      const out: Record<string, SessionKindBests> = {}
      // PIP-794: only this game's sessions (an EVO session never gives its bests to an ACC lap, nor the reverse).
      const game = recordingGame(originalSession.value)
      for (const s of sessions) {
        if (sessionGame(s) !== game) continue
        const token = analysisSessionToken(s.meta?.sourceSessionId, s.sessionId, s.meta?.date_start)
        const summary = s.summary
        if (token && summary) out[token] = sessionKindBests(summary)
      }
      return out
    })
    pending.catch(() => sessionBestsCache.delete(ownerUid))
    sessionBestsCache.set(ownerUid, pending)
  }
  return pending
}

function clearCrossSession() {
  compareTarget.value = null
  comparisonLoadVersion++
  crossSessionId.value = null
  crossSessionData.value = null
  crossSessionUserId.value = null
  crossSessionNickname.value = null
  selectedCrossStintA.value = null
  selectedCrossStintB.value = null
  // Also clear multi-stint strategy selections
  strategyASecond.value = null
  strategyBSecond.value = null
  // Reset source tracking
  stintASource.value = 'a'
  stintBSource.value = 'b'
  stintASecondSource.value = 'a'
  stintBSecondSource.value = 'b'
}

// Cross-session stint selection (separate from same-session compare)
const selectedCrossStintA = ref<number | null>(null)  // Stint for Strategy A
const selectedCrossStintB = ref<number | null>(null)  // Stint for Strategy B

// Source tracking: which session each stint comes from ('a' = main, 'b' = cross)
const stintASource = ref<'a' | 'b'>('a')
const stintBSource = ref<'a' | 'b'>('b')
const stintASecondSource = ref<'a' | 'b'>('a')
const stintBSecondSource = ref<'a' | 'b'>('b')

// Computed: stints from Session B formatted for display
const crossSessionStints = computed(() => secondarySession.value.stints)

// Cross-session compare mode is active when both stints are selected
const isCrossSessionCompare = computed(() =>
  isCrossSessionMode.value && selectedCrossStintA.value !== null && selectedCrossStintB.value !== null
)

function handleCrossStintClickA(stintNum: number) {
  selectedCrossStintA.value = stintNum
}

function handleCrossStintClickB(stintNum: number) {
  selectedCrossStintB.value = stintNum
}

// ========================================
// STRATEGY MULTI-STINT (up to 2 consecutive stints per strategy)
// ========================================
// Second stint for Strategy A (first stint is selectedCrossStintA)
const strategyASecond = ref<number | null>(null)
// Second stint for Strategy B (first stint is selectedCrossStintB)
const strategyBSecond = ref<number | null>(null)

// Is strategy mode active (at least one strategy has 2 stints)
const isStrategyMode = computed(() =>
  strategyASecond.value !== null || strategyBSecond.value !== null
)

// Helper: get stints array for a given source
function getStintsForSource(source: 'a' | 'b'): SessionDetailStint[] {
  if (source === 'a') return session.value.stints
  // Source 'b': cross-session data
  if (!crossSessionData.value) return []
  return crossSessionStints.value
}

// Helper: get laps data for a given source and stint number
function getLapsForSource(source: 'a' | 'b', stintNum: number): SessionDetailLap[] {
  if (source === 'a') {
    return session.value.lapsData[stintNum as keyof typeof session.value.lapsData] || []
  }
  return secondarySession.value.lapsData[stintNum] || []
}

// Check if next consecutive stint exists for Strategy A
const canAddNextStintA = computed(() => {
  if (!selectedCrossStintA.value) return false
  if (strategyASecond.value !== null) return false
  const nextStint = selectedCrossStintA.value + 1
  const stints = getStintsForSource(stintASource.value)
  return stints.some((stint) => stint.number === nextStint)
})

// Check if next consecutive stint exists for Strategy B
const canAddNextStintB = computed(() => {
  if (!selectedCrossStintB.value) return false
  if (strategyBSecond.value !== null) return false
  const nextStint = selectedCrossStintB.value + 1
  const stints = getStintsForSource(stintBSource.value)
  return stints.some((stint) => stint.number === nextStint)
})

function addNextStintA() {
  if (!selectedCrossStintA.value || !canAddNextStintA.value) return
  strategyASecond.value = selectedCrossStintA.value + 1
  stintASecondSource.value = stintASource.value
}

function removeSecondStintA() {
  strategyASecond.value = null
}

function addNextStintB() {
  if (!selectedCrossStintB.value || !canAddNextStintB.value) return
  strategyBSecond.value = selectedCrossStintB.value + 1
  stintBSecondSource.value = stintBSource.value
}

function removeSecondStintB() {
  strategyBSecond.value = null
}

function clearCompare() {
  compareSelection.value = []
  compareModeActive.value = false
  activeTableTab.value = 'A'
}

// ========================================
// BUILDER PANEL - UX Refactor
// ========================================
// Viewing state (separate from selection - for row click navigation)
const viewingStintA = ref<number | null>(null)
const viewingStintB = ref<number | null>(null)

// Builder visibility: show when any content is added
const hasBuilderContent = computed(() => {
  return selectedCrossStintA.value !== null || selectedCrossStintB.value !== null
})

// Auto-compare: ready when both A and B have at least 1 stint
const isBuilderCompareReady = computed(() => {
  return selectedCrossStintA.value !== null && selectedCrossStintB.value !== null
})

// Builder same-session compare: active when builder is ready AND no cross-session is loaded
// This handles the case where user selects [+A] and [+B] within the same session
const isBuilderSameSessionCompare = computed(() => {
  return comparisonOpen.value && isBuilderCompareReady.value && !isCrossSessionMode.value
})

// Builder SINGLE STINT mode: when builder has exactly 1 stint (not compare mode yet)
// In this mode, right panel shows the single stint from builder, not viewedStint
const isBuilderSingleStintMode = computed(() => {
  return comparisonOpen.value && hasBuilderContent.value && !isBuilderCompareReady.value
})

// Get the single stint from builder (whichever slot has it)
const builderSingleStint = computed(() => {
  if (!isBuilderSingleStintMode.value) return null
  const stintNum = selectedCrossStintA.value ?? selectedCrossStintB.value
  if (!stintNum) return null
  return session.value.stints.find(s => s.number === stintNum) || null
})

const builderSingleStintNumber = computed(() => {
  return selectedCrossStintA.value ?? selectedCrossStintB.value ?? null
})

const builderSingleStintLaps = computed(() => {
  const stintNum = builderSingleStintNumber.value
  if (!stintNum) return []
  return session.value.lapsData[stintNum] || []
})

// Builder stint data for same-session comparison (uses selectedCrossStintA/B but from same session)
const builderStintA = computed(() => {
  if (!selectedCrossStintA.value) return null
  return session.value.stints.find(s => s.number === selectedCrossStintA.value) || null
})

const builderStintB = computed(() => {
  if (!selectedCrossStintB.value) return null
  return session.value.stints.find(s => s.number === selectedCrossStintB.value) || null
})

const builderStintALaps = computed(() => {
  if (!selectedCrossStintA.value) return []
  return session.value.lapsData[selectedCrossStintA.value as keyof typeof session.value.lapsData] || []
})

const builderStintBLaps = computed(() => {
  if (!selectedCrossStintB.value) return []
  return session.value.lapsData[selectedCrossStintB.value as keyof typeof session.value.lapsData] || []
})

// Multi-stint strategy support: Array of all stints in each strategy
// Now reads from correct session based on source tracking
const strategyAStints = computed(() => {
  const stints: SessionDetailStint[] = []
  if (selectedCrossStintA.value) {
    const sourceStints = getStintsForSource(stintASource.value)
    const stint1 = sourceStints.find((stint) => stint.number === selectedCrossStintA.value)
    if (stint1) stints.push(stint1)
  }
  if (strategyASecond.value) {
    const sourceStints = getStintsForSource(stintASecondSource.value)
    const stint2 = sourceStints.find((stint) => stint.number === strategyASecond.value)
    if (stint2) stints.push(stint2)
  }
  return stints
})

const strategyBStints = computed(() => {
  const stints: SessionDetailStint[] = []

  if (selectedCrossStintB.value) {
    const sourceStints = getStintsForSource(stintBSource.value)
    const stint1 = sourceStints.find((stint) => stint.number === selectedCrossStintB.value)
    if (stint1) stints.push(stint1)
  }
  if (strategyBSecond.value) {
    const sourceStints = getStintsForSource(stintBSecondSource.value)
    const stint2 = sourceStints.find((stint) => stint.number === strategyBSecond.value)
    if (stint2) stints.push(stint2)
  }
  return stints
})

// Max number of stints between strategies (for looping)
const maxStrategyStints = computed(() => {
  return Math.max(strategyAStints.value.length, strategyBStints.value.length)
})

// Total duration for each strategy (in ms)
const strategyATotalDurationMs = computed(() => {
  return strategyASummaryRows.value.reduce((sum, s) => sum + (s.durationMs || 0), 0)
})

const strategyBTotalDurationMs = computed(() => {
  return strategyBSummaryRows.value.reduce((sum, s) => sum + (s.durationMs || 0), 0)
})

// Concatenated laps for all stints in Strategy A (with stint markers)
// Uses source tracking to read laps from correct session
const strategyAAllLaps = computed(() => {
  const allLaps: SessionDetailLap[] = []
  const sources = [stintASource.value, stintASecondSource.value]
  strategyAStints.value.forEach((stint, stintIdx) => {
    const source = sources[stintIdx] || 'a'
    const stintLaps = getLapsForSource(source, stint.number)
    stintLaps.forEach((lap, lapIdx) => {
      allLaps.push({
        ...lap,
        _stintIndex: stintIdx,
        _stintNumber: stint.number,
        _isStintStart: lapIdx === 0,
        _globalIndex: allLaps.length + 1
      })
    })
  })
  return allLaps
})

// Concatenated laps for all stints in Strategy B (with stint markers)
// Uses source tracking to read laps from correct session
const strategyBAllLaps = computed(() => {
  const allLaps: SessionDetailLap[] = []
  const sources = [stintBSource.value, stintBSecondSource.value]
  strategyBStints.value.forEach((stint, stintIdx) => {
    const source = sources[stintIdx] || 'b'
    const stintLaps = getLapsForSource(source, stint.number)
    stintLaps.forEach((lap, lapIdx) => {
      allLaps.push({
        ...lap,
        _stintIndex: stintIdx,
        _stintNumber: stint.number,
        _isStintStart: lapIdx === 0,
        _globalIndex: allLaps.length + 1
      })
    })
  })
  return allLaps
})

// Format duration from ms to compact format (e.g., 10m 40.100s)
function formatDuration(ms: number | undefined): string {
  if (!ms) return '—'
  const totalMs = ms
  const minutes = Math.floor(totalMs / 60000)
  const seconds = Math.floor((totalMs % 60000) / 1000)
  const millis = totalMs % 1000

  return `${minutes}m ${String(seconds).padStart(2, '0')}.${String(millis).padStart(3, '0')}s`
}

// Reset entire builder
function resetBuilder(): void {
  selectedCrossStintA.value = null
  strategyASecond.value = null
  selectedCrossStintB.value = null
  strategyBSecond.value = null
  stintASource.value = 'a'
  stintBSource.value = 'b'
  stintASecondSource.value = 'a'
  stintBSecondSource.value = 'b'
}


// Check if stint can be added to Builder A
function canAddToBuilderA(stintNum: number): boolean {
  // NEW RULE: stint cannot be in both strategies - check if already in B (from same source)
  if (selectedCrossStintB.value === stintNum && stintBSource.value === 'a') return false
  if (strategyBSecond.value === stintNum && stintBSecondSource.value === 'a') return false

  // Case 1: No stint selected yet in A - any can be added (if not in B)
  if (!selectedCrossStintA.value) return true

  // Case 2: Already in builder A
  if (selectedCrossStintA.value === stintNum) return false
  if (strategyASecond.value === stintNum) return false

  // Case 3: If A already has a stint from a DIFFERENT session, block
  if (stintASource.value !== 'a') return false

  // Case 4: Can only add consecutive stint as second
  if (!strategyASecond.value) {
    return stintNum === selectedCrossStintA.value + 1
  }

  return false
}

// Check if stint can be added to Builder B
function canAddToBuilderB(stintNum: number): boolean {
  // NEW RULE: stint cannot be in both strategies - check if already in A
  if (selectedCrossStintA.value === stintNum && stintASource.value === 'a') return false
  if (strategyASecond.value === stintNum && stintASecondSource.value === 'a') return false

  // Case 1: No stint selected yet in B - any can be added (if not in A)
  if (!selectedCrossStintB.value) return true

  // Case 2: Already in builder B
  if (selectedCrossStintB.value === stintNum) return false
  if (strategyBSecond.value === stintNum) return false

  // Case 3: If B already has a stint from a DIFFERENT session, block
  if (stintBSource.value !== 'a') return false

  // Case 4: Can only add consecutive stint as second
  if (!strategyBSecond.value) {
    return stintNum === selectedCrossStintB.value + 1
  }

  return false
}

// Get tooltip for [+A] button
function getAddToBuilderTooltipA(stintNum: number): string {
  // Check if in Strategy B first
  if (selectedCrossStintB.value === stintNum && stintBSource.value === 'a') return t('sessionDetail.builder.alreadyB')
  if (strategyBSecond.value === stintNum && stintBSecondSource.value === 'a') return t('sessionDetail.builder.alreadyB')

  if (!selectedCrossStintA.value) return t('sessionDetail.builder.addA')
  if (selectedCrossStintA.value === stintNum) return t('sessionDetail.builder.alreadyA')
  if (strategyASecond.value === stintNum) return t('sessionDetail.builder.alreadyA')
  // If A has stint from different session, block
  if (stintASource.value !== 'a') return t('sessionDetail.builder.sameSession')
  if (!strategyASecond.value && stintNum === selectedCrossStintA.value + 1) {
    return t('sessionDetail.builder.addSecond')
  }
  if (strategyASecond.value) return t('sessionDetail.builder.max2')
  return t('sessionDetail.builder.consecutive')
}

// Get tooltip for [+B] button
function getAddToBuilderTooltipB(stintNum: number): string {
  // Check if in Strategy A first
  if (selectedCrossStintA.value === stintNum && stintASource.value === 'a') return t('sessionDetail.builder.alreadyA')
  if (strategyASecond.value === stintNum && stintASecondSource.value === 'a') return t('sessionDetail.builder.alreadyA')

  if (!selectedCrossStintB.value) return t('sessionDetail.builder.addB')
  if (selectedCrossStintB.value === stintNum) return t('sessionDetail.builder.alreadyB')
  if (strategyBSecond.value === stintNum) return t('sessionDetail.builder.alreadyB')
  // If B has stint from different session, block
  if (stintBSource.value !== 'a') return t('sessionDetail.builder.sameSession')
  if (!strategyBSecond.value && stintNum === selectedCrossStintB.value + 1) {
    return t('sessionDetail.builder.addSecond')
  }
  if (strategyBSecond.value) return t('sessionDetail.builder.max2')
  return t('sessionDetail.builder.consecutive')
}

// Add stint to Builder A (source = which session it comes from)
function addToBuilderA(stintNum: number, source: 'a' | 'b' = 'a'): void {
  if (!(source === 'a' ? canAddToBuilderA(stintNum) : canAddToBuilderACross(stintNum))) return
  if (!selectedCrossStintA.value) {
    selectedCrossStintA.value = stintNum
    stintASource.value = source
    return
  }
  if (!strategyASecond.value && stintNum === selectedCrossStintA.value + 1 && source === stintASource.value) {
    strategyASecond.value = stintNum
    stintASecondSource.value = source
  }
}

// Add stint to Builder B (source = which session it comes from)
function addToBuilderB(stintNum: number, source: 'a' | 'b' = 'a'): void {
  if (!(source === 'a' ? canAddToBuilderB(stintNum) : canAddToBuilderBCross(stintNum))) return
  if (!selectedCrossStintB.value) {
    selectedCrossStintB.value = stintNum
    stintBSource.value = source
    return
  }
  if (!strategyBSecond.value && stintNum === selectedCrossStintB.value + 1 && source === stintBSource.value) {
    strategyBSecond.value = stintNum
    stintBSecondSource.value = source
  }
}

// Cross-session specific: Check if stint from Source B can be added to Strategy A
function canAddToBuilderACross(stintNum: number): boolean {
  if (selectedCrossStintB.value === stintNum && stintBSource.value === 'b') return false
  if (strategyBSecond.value === stintNum && stintBSecondSource.value === 'b') return false
  if (!selectedCrossStintA.value) return true
  // Already selected in A from source 'b'
  if (selectedCrossStintA.value === stintNum && stintASource.value === 'b') return false
  if (strategyASecond.value === stintNum && stintASecondSource.value === 'b') return false
  // If A already has a stint from Session 1 (source 'a'), block ALL Session 2 buttons
  if (stintASource.value !== 'b') return false
  // Can add consecutive as second (only if first is also from source 'b')
  if (!strategyASecond.value && stintNum === selectedCrossStintA.value + 1) {
    return true
  }
  return false
}

// Cross-session specific: Tooltip for [+A] button on Source B stints
function getAddToBuilderTooltipACross(stintNum: number): string {
  if (!selectedCrossStintA.value) return t('sessionDetail.builder.addAFromS2')
  if (selectedCrossStintA.value === stintNum && stintASource.value === 'b') return t('sessionDetail.builder.alreadyA')
  if (strategyASecond.value === stintNum && stintASecondSource.value === 'b') return t('sessionDetail.builder.alreadyA')
  // If A has stint from Session 1, block
  if (stintASource.value !== 'b') return t('sessionDetail.builder.sameSession')
  if (!strategyASecond.value && stintNum === selectedCrossStintA.value + 1) {
    return t('sessionDetail.builder.addSecond')
  }
  if (strategyASecond.value) return t('sessionDetail.builder.max2')
  return t('sessionDetail.builder.consecutiveSame')
}

// Cross-session specific: Check if stint from Source B can be added to Strategy B
function canAddToBuilderBCross(stintNum: number): boolean {
  // Check if already in Strategy A from source 'b'
  if (selectedCrossStintA.value === stintNum && stintASource.value === 'b') return false
  if (strategyASecond.value === stintNum && stintASecondSource.value === 'b') return false

  if (!selectedCrossStintB.value) return true
  // Already in B
  if (selectedCrossStintB.value === stintNum) return false
  if (strategyBSecond.value === stintNum) return false
  // If B already has a stint from Session 1 (source 'a'), block ALL Session 2 buttons
  if (stintBSource.value !== 'b') return false
  // Can add consecutive stint as second
  if (!strategyBSecond.value) {
    return stintNum === selectedCrossStintB.value + 1
  }
  return false
}

// Cross-session specific: Tooltip for [+B] button on Source B stints
function getAddToBuilderTooltipBCross(stintNum: number): string {
  if (selectedCrossStintA.value === stintNum && stintASource.value === 'b') return t('sessionDetail.builder.alreadyA')
  if (strategyASecond.value === stintNum && stintASecondSource.value === 'b') return t('sessionDetail.builder.alreadyA')

  if (!selectedCrossStintB.value) return t('sessionDetail.builder.addB')
  if (selectedCrossStintB.value === stintNum) return t('sessionDetail.builder.alreadyB')
  if (strategyBSecond.value === stintNum) return t('sessionDetail.builder.alreadyB')
  // If B has stint from Session 1, block
  if (stintBSource.value !== 'b') return t('sessionDetail.builder.sameSession')
  if (!strategyBSecond.value && stintNum === selectedCrossStintB.value + 1) {
    return t('sessionDetail.builder.addSecond')
  }
  if (strategyBSecond.value) return t('sessionDetail.builder.max2')
  return t('sessionDetail.builder.consecutive')
}

// Cross-session specific: Add stint from Source B to Strategy B
function addToBuilderBCross(stintNum: number): void {
  if (!selectedCrossStintB.value) {
    selectedCrossStintB.value = stintNum
    stintBSource.value = 'b'
    return
  }
  if (!strategyBSecond.value && stintNum === selectedCrossStintB.value + 1 && stintBSource.value === 'b') {
    strategyBSecond.value = stintNum
    stintBSecondSource.value = 'b'
  }
}

// Cross-session specific: Add stint from Source B to Strategy A
function addToBuilderACross(stintNum: number): void {
  if (!selectedCrossStintA.value) {
    selectedCrossStintA.value = stintNum
    stintASource.value = 'b'
    return
  }
  if (!strategyASecond.value && stintNum === selectedCrossStintA.value + 1 && stintASource.value === 'b') {
    strategyASecond.value = stintNum
    stintASecondSource.value = 'b'
  }
}

// Remove stint A1 (also clears A2)
function removeBuilderStintA1(): void {
  selectedCrossStintA.value = null
  strategyASecond.value = null
  stintASource.value = 'a'
  stintASecondSource.value = 'a'
}

// Remove stint B1 (also clears B2)
function removeBuilderStintB1(): void {
  selectedCrossStintB.value = null
  strategyBSecond.value = null
  stintBSource.value = 'b'
  stintBSecondSource.value = 'b'
}

// Check if stint is part of Builder A (with source awareness)
function isStintInBuilderA(stintNum: number, source: 'a' | 'b' = 'a'): boolean {
  return (selectedCrossStintA.value === stintNum && stintASource.value === source) ||
         (strategyASecond.value === stintNum && stintASecondSource.value === source)
}

// Check if stint is part of Builder B (with source awareness)
function isStintInBuilderB(stintNum: number, source: 'a' | 'b' = 'a'): boolean {
  return (selectedCrossStintB.value === stintNum && stintBSource.value === source) ||
         (strategyBSecond.value === stintNum && stintBSecondSource.value === source)
}

// View functions (navigation only, no selection change)
// Updates the detail panel when clicking on a stint row in cross-session mode
function viewStintA(stintNum: number): void {
  // Update the main detail view to show this stint's data
  selectedStintNumber.value = stintNum
}

function viewStintB(stintNum: number): void {
  // For Session B, we can't use selectedStintNumber (it's for Session A)
  // The cross-session compare view already shows both stints when both are selected
  // This click just provides visual feedback
}

// Select stint for viewing in detail panel (normal mode - no builder)
function selectStintForView(stintNum: number): void {
  selectedStintNumber.value = stintNum
}

// ========================================
// TRANSFORMED SESSION DATA
// ========================================
// Italian keeps its own uppercase months; other languages use the browser's long date.
function formatHeaderDate(date: string): string {
  const parsed = locale.value === 'it' ? null : parseTelemetryDate(date)
  return parsed ? parsed.toLocaleDateString(intlLocale.value, { day: 'numeric', month: 'long', year: 'numeric' }).toUpperCase() : formatDateFull(date)
}
function toDisplayModel(fullSession: FullSession | null, sessionId: string) {
  return buildSessionDisplayModel({
    sessionId, fullSession, maxReasonableLapMs: MAX_REASONABLE_LAP_MS,
    formatLapTime, formatCarName, formatDateFull: formatHeaderDate, formatTime, getSessionTypeLabel
  })
}
const session = computed(() => toDisplayModel(fullSession.value, props.sessionId))
// Header: the maker's badge beside the car (the standings HUD set), only for a known maker.
const { getPublicPath } = usePublicPath()
const carLogo = computed(() => {
  const key = standingsManufacturerFromModel(session.value?.car ?? null)
  return key ? standingsManufacturerLogo(key, getPublicPath) : null
})
const secondarySession = computed(() => toDisplayModel(crossSessionData.value, crossSessionId.value || ''))

// ========================================
// THEORETICAL TIMES - Using centralized getTheoreticalTimes with temp adjustment
// ========================================
type TheoreticalTimesData = {
  theoQualy: number | null
  theoRace: number | null
  theoAvgRace: number | null
  dominantGrip: string
  stintTemp: number
  historicQualy: number | null
  historicQualyTemp: number | null
  historicRace: number | null
  historicRaceTemp: number | null
  historicAvgRace: number | null
  historicAvgRaceTemp: number | null
  fuelBucket: string | null
  qualyReference: TheoreticalReferenceDetails
  raceReference: TheoreticalReferenceDetails
  avgRaceReference: TheoreticalReferenceDetails
}

function emptyTheoreticalReference(
  source: TheoreticalReferenceSource,
  fuelBucket: TheoreticalReferenceDetails['fuelBucket'] = null,
  stintTemp = 23
): TheoreticalReferenceDetails {
  return {
    source,
    fuelBucket,
    historicMs: null,
    historicTemp: null,
    historicTempRounded: null,
    stintTemp,
    tempDiff: null,
    adjustmentMs: null,
    adjustedMs: null,
    hasHistoricTemp: false
  }
}

const emptyTheoreticalTimes: TheoreticalTimesData = {
  theoQualy: null, theoRace: null, theoAvgRace: null,
  dominantGrip: 'Optimum', stintTemp: 23,
  historicQualy: null, historicQualyTemp: null,
  historicRace: null, historicRaceTemp: null,
  historicAvgRace: null, historicAvgRaceTemp: null,
  fuelBucket: null,
  qualyReference: emptyTheoreticalReference('qualy'),
  raceReference: emptyTheoreticalReference('raceBest'),
  avgRaceReference: emptyTheoreticalReference('raceAvg')
}
const stintTheoreticals = ref<Record<string, TheoreticalTimesData>>({})
const theoreticalTimes = computed(() => stintTheoreticals.value[`${effectiveStintSource.value}:${effectiveStintNumber.value}`] ?? emptyTheoreticalTimes)
// NOTE: Watch for theo recalculation is defined AFTER stintConditions (around line 550)

// ========================================
// Initial selection follows the fastest valid lap across all stints
// ========================================
const selectedStintNumber = ref(1)
// A later update to conditions or historical times must not replace the driver's selection.
let initializedSession: string | undefined
watch(session, model => {
  if (!fullSession.value || !model.stints.length || initializedSession === props.sessionId) return
  selectedStintNumber.value = sessionFastest(model).numbers[0] ?? model.stints[0]!.number
  initializedSession = props.sessionId
}, { immediate: true })

const effectiveStintSource = computed<LapSeriesSource>(() => isBuilderSingleStintMode.value ? (selectedCrossStintA.value !== null ? stintASource.value : stintBSource.value) : 'a')
const effectiveStintNumber = computed(() => isBuilderSingleStintMode.value ? builderSingleStintNumber.value ?? selectedStintNumber.value : selectedStintNumber.value)
const selectedStintLaps = computed(() => getLapsForSource(effectiveStintSource.value, effectiveStintNumber.value))
const selectedStint = computed(() => {
  const stint = getStintsForSource(effectiveStintSource.value).find(s => s.number === effectiveStintNumber.value)
  if (!stint) return undefined
  const points = normalizeLapSeries({ laps: selectedStintLaps.value, source: effectiveStintSource.value, strategy: 'A', stintNumber: stint.number })
  const metrics = buildIncludedLapSummary(filterIncludedLapPoints(points, excludedLaps.value))
  return { ...stint, bestMs: metrics.bestMs, avgMs: metrics.avgMs, best: formatLapTime(metrics.bestMs), avg: metrics.avgWarning ? t('sessionDetail.min5Laps') : formatLapTime(metrics.avgMs), avgWarning: metrics.avgWarning }
})

function formatFuelStart(fuel: number | null | undefined): string {
  if (typeof fuel !== 'number' || !Number.isFinite(fuel) || fuel <= 0) return '—'
  return `${fuel.toFixed(Number.isInteger(fuel) ? 0 : 1)} L`
}

const stintReferenceLabel = computed(() => {
  if (selectedStint.value?.type !== 'R') return ''
  const fuelStart = selectedStint.value.fuelStart
  const bucket = getRaceFuelBucket(fuelStart)
  if (!bucket) {
    const fuelLabel = formatFuelStart(fuelStart)
    return fuelLabel === '—'
      ? 'Riferimento: fuel partenza non disponibile'
      : `Riferimento: ${fuelLabel} · fuori storico`
  }
  return `Riferimento: fuel partenza ${bucket}L`
})

function formatReferenceTemp(temp: number | null): string {
  return typeof temp === 'number' && Number.isFinite(temp) ? `${Math.round(temp)}°C` : t('sessionDetail.na')
}

function formatReferenceCorrection(ms: number | null): string {
  if (typeof ms !== 'number' || !Number.isFinite(ms)) return t('sessionDetail.na')
  const seconds = ms / 1000
  if (seconds === 0) return '0.000s'
  return `${seconds > 0 ? '+' : ''}${seconds.toFixed(3)}s`
}

function formatTheoreticalReferenceLabel(reference: TheoreticalReferenceDetails | null, label: string): string {
  if (!reference) return ''
  const bucket = reference.fuelBucket ? ` | bucket ${reference.fuelBucket}L` : ''
  if (!reference.historicMs) {
    return `${label}: nessuno storico compatibile${bucket}`
  }

  const historicTemp = reference.hasHistoricTemp
    ? formatReferenceTemp(reference.historicTempRounded)
    : 'n/d'
  return `${label}: storico ${formatLapTime(reference.historicMs)}${bucket} | temp storico ${historicTemp} | temp stint ${formatReferenceTemp(reference.stintTemp)} | corr. ${formatReferenceCorrection(reference.adjustmentMs)}`
}

const stintBestReference = computed(() => selectedStint.value?.type === 'Q'
  ? theoreticalTimes.value.theoQualy : theoreticalTimes.value.theoRace)
const hasStintReference = computed(() => Boolean(stintBestReference.value ||
  (selectedStint.value?.type !== 'Q' && theoreticalTimes.value.theoAvgRace)))

// A filtered stint can differ from the session even when there was only one.
const singleStint = computed(() => session.value.stints.length === 1 && !comparisonOpen.value)
const summaryMatchesStint = computed(() => {
  const stint = selectedStint.value
  if (!singleStint.value || !stint || hasStintReference.value || excludedLaps.value.size) return false
  return repeatsSessionTimes(sessionDataReferences(fullSession.value), stint)
})

const selectedBestTheoreticalReference = computed(() => {
  if (!selectedStint.value) return null
  return selectedStint.value.type === 'Q'
    ? theoreticalTimes.value.qualyReference
    : theoreticalTimes.value.raceReference
})

const selectedAvgTheoreticalReference = computed(() => {
  if (selectedStint.value?.type !== 'R') return null
  return theoreticalTimes.value.avgRaceReference
})

const selectedBestTheoreticalReferenceLabel = computed(() => {
  if (!selectedStint.value) return ''
  const label = selectedStint.value.type === 'Q' ? 'BEST storico qualifica' : 'BEST storico gara'
  return formatTheoreticalReferenceLabel(selectedBestTheoreticalReference.value, label)
})

const selectedAvgTheoreticalReferenceLabel = computed(() => {
  return formatTheoreticalReferenceLabel(selectedAvgTheoreticalReference.value, 'AVG teorica gara')
})

// DISPLAYED STINT: the stint shown in the right panel (single stint mode)
// Rule: if builder has content → use builder's stint, else use viewedStint
const displayedStint = computed(() => {
  return selectedStint.value
})

const displayedStintNumber = computed(() => {
  if (isBuilderSingleStintMode.value) {
    return builderSingleStintNumber.value
  }
  return selectedStintNumber.value
})

const displayedStintLaps = computed(() => selectedStintLaps.value)

const isLimitedData = computed(() => displayedStintLaps.value.length <= 1)
const isSingleStint = computed(() => session.value.stints.length === 1)

// Compare mode stint data (same-session)
const compareStintA = computed(() => stintA.value ? session.value.stints.find(s => s.number === stintA.value) : null)
const compareStintB = computed(() => stintB.value ? session.value.stints.find(s => s.number === stintB.value) : null)
const compareStintALaps = computed(() => stintA.value ? (session.value.lapsData[stintA.value as keyof typeof session.value.lapsData] || []) : [])
const compareStintBLaps = computed(() => stintB.value ? (session.value.lapsData[stintB.value as keyof typeof session.value.lapsData] || []) : [])

// CROSS-SESSION compare stint data
const crossStintA = computed(() => strategyAStints.value[0] ?? null)
const crossStintB = computed(() => strategyBStints.value[0] ?? null)
const crossStintALaps = computed(() => selectedCrossStintA.value ? getLapsForSource(stintASource.value, selectedCrossStintA.value) : [])
const crossStintBLaps = computed(() => selectedCrossStintB.value ? getLapsForSource(stintBSource.value, selectedCrossStintB.value) : [])

// Current tab laps for table (in compare mode)
const currentTabLaps = computed(() => activeTableTab.value === 'A' ? compareStintALaps.value : compareStintBLaps.value)
const currentTabStint = computed(() => activeTableTab.value === 'A' ? compareStintA.value : compareStintB.value)

// Cross-session tab laps for table
const currentCrossTabLaps = computed(() => activeTableTab.value === 'A' ? crossStintALaps.value : crossStintBLaps.value)
const currentCrossTabStint = computed(() => activeTableTab.value === 'A' ? crossStintA.value : crossStintB.value)

// Get laps for individual stint tabs (handles A-{num} and B-{num} format)
function getTableStintSource(side: 'A' | 'B', stintNumber: number): LapSeriesSource {
  if (side === 'A') return stintNumber === strategyASecond.value ? stintASecondSource.value : stintASource.value
  return stintNumber === strategyBSecond.value ? stintBSecondSource.value : stintBSource.value
}
function getLapsForTable(): SessionDetailLap[] {
  if (!comparisonOpen.value) return displayedStintLaps.value
  const match = /^([AB])-(\d+)$/.exec(activeTableTab.value)
  if (match) {
    const side = match[1] as 'A' | 'B'
    const number = Number(match[2])
    return getLapsForSource(getTableStintSource(side, number), number)
  }
  return displayedStintLaps.value
}

// ========================================
// BEST SECTORS & BEST LAP HIGHLIGHTING
// ========================================
// Computes best S1, S2, S3 and best lap time for the currently displayed laps.
// Uses raw ms values for accurate comparison.
const bestSectors = computed(() => buildBestSectorSummary(getLapsForTable()))

function isBestSector(lap: SessionDetailLap, sectorIndex: number): boolean {
  const sms = lap.sector_times_ms || []
  const val = sms[sectorIndex]
  if (!val || val <= 0) return false
  const best = [bestSectors.value.s1, bestSectors.value.s2, bestSectors.value.s3][sectorIndex]
  return best !== null && val === best
}

function isBestLap(lap: SessionDetailLap): boolean {
  const ms = lap.lap_time_ms || lap.lapTimeMs
  return bestSectors.value.lapMs !== null && ms === bestSectors.value.lapMs
}

// ========================================
// SIDE-BY-SIDE COMPARISON DATA
// ========================================
// Get aligned lap data for comparison view (A vs B side by side)
const comparisonLapsData = computed(() => {
  let lapsA: SessionDetailLap[] = []
  let lapsB: SessionDetailLap[] = []

  if (isBuilderSameSessionCompare.value) {
    lapsA = includedLapPointsA.value.map(comparisonLapFromPoint)
    lapsB = includedLapPointsB.value.map(comparisonLapFromPoint)
  } else if (isCrossSessionCompare.value) {
    lapsA = includedLapPointsA.value.map(comparisonLapFromPoint)
    lapsB = includedLapPointsB.value.map(comparisonLapFromPoint)
  } else if (isCompareMode.value) {
    lapsA = includedLapPointsA.value.map(comparisonLapFromPoint)
    lapsB = includedLapPointsB.value.map(comparisonLapFromPoint)
  }

  return buildComparisonRows({ lapsA, lapsB })
})

// ========================================
// STRATEGY MULTI-STINT DATA (for A2 and B2)
// ========================================
// Second stint for Strategy A (from current session)
const crossStintA2 = computed(() => {
  if (!strategyASecond.value) return null
  const stint = session.value.stints.find(s => s.number === strategyASecond.value)
  if (!stint) return null
  return { ...stint, avgCleanLap: stint.avg }
})

const crossStintA2Laps = computed(() => {
  if (!strategyASecond.value) return []
  return session.value.lapsData[strategyASecond.value as keyof typeof session.value.lapsData] || []
})

// Second stint for Strategy B (from cross session)
const crossStintB2 = computed(() => {
  if (!strategyBSecond.value || !crossSessionData.value) return null
  const raw = crossSessionData.value.stints.find((stint) => stint.stint_number === strategyBSecond.value)
  if (!raw) return null
  return buildSessionDetailStint(raw, formatLapTime)
})

const crossStintB2Laps = computed(() => {
  if (!strategyBSecond.value || !crossSessionData.value) return []
  const stintData = crossSessionData.value.stints.find((stint) => stint.stint_number === strategyBSecond.value)
  if (!stintData || !stintData.laps) return []
  return buildSessionDetailLaps(stintData.laps, formatLapTime)
})

// Strategy total durations (sum of both stints)
const strategyATotalDuration = computed(() => {
  let total = 0
  if (crossStintA.value) {
    const duration1 = getStintDurationMinutes(crossStintA.value) || getCrossStintDurationMinutes(crossStintALaps.value)
    total += duration1
  }
  if (crossStintA2.value) {
    const duration2 = getStintDurationMinutes(crossStintA2.value) || getCrossStintDurationMinutes(crossStintA2Laps.value)
    total += duration2
  }
  return total
})

const strategyBTotalDuration = computed(() => {
  let total = 0
  if (crossStintB.value) {
    total += getCrossStintDurationMinutes(crossStintBLaps.value)
  }
  if (crossStintB2.value) {
    total += getCrossStintDurationMinutes(crossStintB2Laps.value)
  }
  return total
})

// Best stint info for label - separate for Q and R
const bestQualyStint = computed(() => {
  const qualyStints = session.value.stints.filter(s => s.type === 'Q' && s.laps >= 2)
  if (qualyStints.length === 0) return null
  let best = qualyStints[0]!
  qualyStints.forEach(s => {
    if (parseFloat(s.deltaVsTheo) < parseFloat(best.deltaVsTheo)) best = s
  })
  return best
})

const bestRaceStint = computed(() => {
  const raceStints = session.value.stints.filter(s => s.type === 'R' && s.laps >= 2)
  if (raceStints.length === 0) return null
  let best = raceStints[0]!
  raceStints.forEach(s => {
    if (parseFloat(s.deltaVsTheo) < parseFloat(best.deltaVsTheo)) best = s
  })
  return best
})

// Helper to check if stint is best in its category
function isBestStint(stint: { type: string; number: number }): boolean {
  if (stint.type === 'Q') return bestQualyStint.value?.number === stint.number
  if (stint.type === 'R') return bestRaceStint.value?.number === stint.number
  return false
}

// Helper to check stint reliability - returns warning info or null if OK
function getStintWarning(stint: { type: string; number: number }): { icon: string; message: string } | null {
  const laps = session.value.lapsData[stint.number as keyof typeof session.value.lapsData] || []
  const nonPitLaps = laps.filter(l => !l.pit)
  const validLaps = nonPitLaps.filter(l => l.valid)

  // All laps invalid = disaster
  if (nonPitLaps.length > 0 && validLaps.length === 0) {
    return { icon: '⚠️', message: t('sessionDetail.warning.allInvalid') }
  }

  // Race stint with < 5 laps = unreliable
  if (stint.type === 'R' && nonPitLaps.length < 5) {
    return { icon: '⚠️', message: t('sessionDetail.warning.raceShort', { laps: lapCountLabel(nonPitLaps.length) }) }
  }

  // Qualy stint with only 1 lap = unreliable
  if (stint.type === 'Q' && nonPitLaps.length <= 1) {
    return { icon: '⚠️', message: t('sessionDetail.warning.limited') }
  }

  return null
}

function getBarColor(pct: number): string {
  if (pct < 35) return '#ef4444'      // Red
  if (pct < 75) return '#f97316'       // Orange
  return '#10b981'                     // Green
}

// Dynamic gradient color based on percentage (0-100)
// 0-30%: Red to Orange, 30-70%: Orange to Yellow, 70-100%: Yellow to Green
function getGradientColor(pct: number): string {
  if (pct <= 30) {
    // Red to Orange (0-30%)
    const t = pct / 30
    const r = 239
    const g = Math.round(68 + (115 - 68) * t)  // 68 to 115
    const b = Math.round(68 + (22 - 68) * t)   // 68 to 22
    return `rgb(${r}, ${g}, ${b})`
  } else if (pct <= 70) {
    // Orange to Warm Yellow (30-70%)
    const t = (pct - 30) / 40
    const r = Math.round(249 + (251 - 249) * t)  // 249 to 251
    const g = Math.round(115 + (191 - 115) * t)  // 115 to 191 (#fbbf24)
    const b = Math.round(22 + (36 - 22) * t)     // 22 to 36
    return `rgb(${r}, ${g}, ${b})`
  } else {
    // Warm Yellow to Green (70-100%)
    const t = (pct - 70) / 30
    const r = Math.round(251 + (16 - 251) * t)   // 251 to 16
    const g = Math.round(191 + (185 - 191) * t)  // 191 to 185
    const b = Math.round(36 + (129 - 36) * t)    // 36 to 129
    return `rgb(${r}, ${g}, ${b})`
  }
}

// ========================================
// COMPARE MODE HELPER FUNCTIONS
// ========================================
function getStintTempDisplay(laps: SessionDetailLap[]): string {
  const temperatures = laps.filter(lap => !lap.pit && timeToSeconds(lap.time) > 0)
    .map(lap => lap.airTemp ?? lap.air)
    .filter((value): value is number => typeof value === 'number' && Number.isFinite(value))
  return temperatures.length ? `${Math.round(temperatures.reduce((a, b) => a + b, 0) / temperatures.length)}°` : '—'
}

function getStintGripDisplay(laps: SessionDetailLap[]): string {
  const validLaps = laps.filter(l => !l.pit && l.grip && l.grip !== 'Unknown')
  if (validLaps.length === 0) return '—'

  // Count grip occurrences
  const gripCounts: Record<string, number> = {}
  for (const lap of validLaps) {
    const grip = lap.grip === 'Opt' ? 'Optimum' : (lap.grip ?? 'Optimum')
    gripCounts[grip] = (gripCounts[grip] || 0) + 1
  }

  // Return the dominant grip
  let dominant = 'Optimum'
  let maxCount = 0
  for (const [grip, count] of Object.entries(gripCounts)) {
    if (count > maxCount) {
      maxCount = count
      dominant = grip
    }
  }
  return dominant
}

function getStintDurationMinutes(stint: Pick<SessionDetailStint, 'durationMs'> | null | undefined): number {
  if (!stint?.durationMs) return 0
  return Math.floor(stint.durationMs / 60000)
}

// Precise duration format: "mm:ss.ms" (e.g., "51:34.765")
function getStintDurationPrecise(stint: Pick<SessionDetailStint, 'durationMs'> | null | undefined): string {
  if (!stint?.durationMs) return '0:00.000'
  return formatDurationMs(stint.durationMs)
}

// Calculate duration from laps array (for cross-session where durationMs might not be available)
function getCrossStintDurationMinutes(laps: SessionDetailLap[]): number {
  if (!laps || laps.length === 0) return 0
  // Sum all lap times in ms
  const totalMs = laps.reduce((sum, lap) => sum + (lap.lapTimeMs || 0), 0)
  return Math.round(totalMs / 60000)
}

// Precise duration from laps: "mm:ss.ms"
function getCrossStintDurationPrecise(laps: SessionDetailLap[]): string {
  if (!laps || laps.length === 0) return '0:00.000'
  const totalMs = laps.reduce((sum, lap) => sum + (lap.lapTimeMs || 0), 0)
  return formatDurationMs(totalMs)
}

// Helper: format milliseconds to "mm:ss.ms" or "h:mm:ss.ms"
function formatDurationMs(totalMs: number): string {
  const totalSeconds = totalMs / 1000
  const hours = Math.floor(totalSeconds / 3600)
  const minutes = Math.floor((totalSeconds % 3600) / 60)
  const seconds = Math.floor(totalSeconds % 60)
  const milliseconds = Math.round(totalMs % 1000)

  if (hours > 0) {
    return `${hours}:${minutes.toString().padStart(2, '0')}:${seconds.toString().padStart(2, '0')}.${milliseconds.toString().padStart(3, '0')}`
  }
  return `${minutes}:${seconds.toString().padStart(2, '0')}.${milliseconds.toString().padStart(3, '0')}`
}

// Format sector time with full milliseconds precision (29.543 instead of 29.5)
function formatSectorTime(sectorTime: string | number | null | undefined): string {
  if (!sectorTime) return '—'

  // If it's already a string
  if (typeof sectorTime === 'string') {
    const strTime = sectorTime as string
    // Check if it already has 3 decimal places
    const parts = strTime.split('.')
    if (parts.length === 2 && parts[1]) {
      const decimals = parts[1].padEnd(3, '0').slice(0, 3)
      return `${parts[0]}.${decimals}`
    }
    return strTime
  }

  // If it's a number (milliseconds or seconds)
  if (typeof sectorTime === 'number') {
    // If > 1000, assume milliseconds and convert to seconds
    const secs = sectorTime > 1000 ? sectorTime / 1000 : sectorTime
    return secs.toFixed(3)
  }

  return '—'
}

// Format compare delta between two times (ms)
// Positive = B is slower than A, Negative = B is faster than A
function formatCompareDelta(aMs: number | null | undefined, bMs: number | null | undefined): string {
  if (!aMs || !bMs) return '—'
  const deltaMs = aMs - bMs
  const deltaSec = deltaMs / 1000
  if (deltaSec === 0) return '0.000'
  const sign = deltaSec > 0 ? '+' : ''
  return `${sign}${deltaSec.toFixed(3)}`
}

// Get delta class for coloring (A vs B)
function getCompareDeltaClass(aMs: number | null | undefined, bMs: number | null | undefined): string {
  if (!aMs || !bMs) return 'far'
  const deltaMs = aMs - bMs
  const deltaSec = deltaMs / 1000

  if (deltaSec < 0) return 'faster'     // A is faster (green)
  if (deltaSec === 0) return 'ontarget'
  if (deltaSec <= 0.3) return 'close'   // A is slightly slower (yellow)
  if (deltaSec <= 0.5) return 'margin'  // A is moderately slower (orange)
  return 'far'                          // A is much slower (red)
}

// CROSS-SESSION delta functions
function getCrossCompareDelta(metric: 'best' | 'avg'): string {
  const stintA = crossStintA.value
  const stintB = crossStintB.value
  if (!stintA || !stintB) return '—'

  // Parse lap time strings back to ms for delta calculation
  const timeA = metric === 'best' ? stintA.best : stintA.avgCleanLap
  const timeB = metric === 'best' ? stintB.best : stintB.avgCleanLap

  const msA = parseLapTimeToMs(timeA)
  const msB = parseLapTimeToMs(timeB)

  if (!msA || !msB) return '—'

  const deltaMs = msA - msB
  const deltaSec = deltaMs / 1000
  if (deltaSec === 0) return '0.000'
  const sign = deltaSec > 0 ? '+' : ''
  return `${sign}${deltaSec.toFixed(3)}`
}

function getCrossCompareDeltaClass(metric: 'best' | 'avg'): string {
  const stintA = crossStintA.value
  const stintB = crossStintB.value
  if (!stintA || !stintB) return 'far'

  const timeA = metric === 'best' ? stintA.best : stintA.avgCleanLap
  const timeB = metric === 'best' ? stintB.best : stintB.avgCleanLap

  const msA = parseLapTimeToMs(timeA)
  const msB = parseLapTimeToMs(timeB)

  if (!msA || !msB) return 'far'

  const deltaSec = (msA - msB) / 1000

  if (deltaSec < 0) return 'faster'
  if (deltaSec === 0) return 'ontarget'
  if (deltaSec <= 0.3) return 'close'
  if (deltaSec <= 0.5) return 'margin'
  return 'far'
}

// Helper to parse "M:SS.mmm" to ms
function parseLapTimeToMs(timeStr: string | undefined): number | null {
  if (!timeStr || timeStr === '—:—.---' || timeStr === '—') return null
  const match = timeStr.match(/^(\d+):(\d+)\.(\d+)$/)
  if (!match || !match[1] || !match[2] || !match[3]) return null
  const mins = match[1]
  const secs = match[2]
  const ms = match[3]
  return parseInt(mins) * 60000 + parseInt(secs) * 1000 + parseInt(ms)
}

// STINT CONDITIONS - Temp, Grip evolution with percentages
// ========================================
function getStintConditions(stintLaps: SessionDetailLap[]) {
  const laps = stintLaps.filter(l => !l.pit && timeToSeconds(l.time) > 0)
  if (laps.length === 0) {
    return {
      airTemp: { start: 0, mid: 0, end: 0, changed: false },
      grip: { dominant: 'Optimum', percentages: [], changed: false, display: 'Optimum' }
    }
  }

  const midIndex = Math.floor(laps.length / 2)
  const endIndex = laps.length - 1

  // Air Temperature (rounded to integers)
  const tempStart = Math.round(laps[0]?.airTemp || 0)
  const tempMid = Math.round(laps[midIndex]?.airTemp || tempStart)
  const tempEnd = Math.round(laps[endIndex]?.airTemp || tempStart)
  const tempChanged = Math.abs(tempStart - tempEnd) >= 2 || Math.abs(tempStart - tempMid) >= 2

  // Grip - count occurrences, filter Unknown, track first occurrence order
  const gripCounts: Record<string, number> = {}
  const gripOrder: string[] = []  // Track order of first occurrence
  let validGripLaps = 0

  // Normalize grip values (handle abbreviations)
  const normalizeGrip = (grip: string) => {
    if (grip === 'Opt') return 'Optimum'
    return grip
  }

  for (const lap of laps) {
    let grip = lap.grip || 'Unknown'
    grip = normalizeGrip(grip)

    if (grip !== 'Unknown') {
      if (!gripCounts[grip]) {
        gripOrder.push(grip)  // Add to order on first occurrence
      }
      gripCounts[grip] = (gripCounts[grip] || 0) + 1
      validGripLaps++
    }
  }

  // Calculate percentages and find dominant
  const percentages: { grip: string; pct: number }[] = []
  let dominant = 'Unknown'
  let maxCount = 0

  for (const grip of gripOrder) {  // Iterate in first-occurrence order
    const count = gripCounts[grip] || 0
    if (count === 0) continue
    const pct = Math.round((count / validGripLaps) * 100)
    percentages.push({ grip, pct })
    if (count > maxCount) {
      maxCount = count
      dominant = grip
    }
  }

  // Build display string (already in chronological order)
  const changed = percentages.length > 1
  let display = dominant
  if (changed) {
    display = percentages.map(p => `${p.grip} (${p.pct}%)`).join(' → ')
  }

  // Calculate average temperature for the stint
  const avgTemp = tempChanged
    ? Math.round((tempStart + tempMid + tempEnd) / 3)
    : tempStart

  return {
    airTemp: { start: tempStart, mid: tempMid, end: tempEnd, changed: tempChanged, avg: avgTemp },
    grip: { dominant, percentages, changed, display }
  }
}
const stintConditions = computed(() => getStintConditions(selectedStintLaps.value))

// ========================================
// THEORETICAL TIMES WATCHER - Recalculate when stint/session changes
// ========================================
// 02/11: also when the account is ready: computed before sign-in, the references read an empty history and were
// never computed again ("Non disponibile" on every stint until a reload).
watch(
  [fullSession, crossSessionData, () => props.externalUserId || targetUserId.value, crossSessionUserId, () => referencesAuthReady.value],
  async ([primary, secondary, primaryOwner, secondaryOwner], _previous, onCleanup) => {
    let stale = false
    onCleanup(() => { stale = true })
    stintTheoreticals.value = {}
    for (const [source, fs, owner] of [['a', primary, primaryOwner], ['b', secondary, secondaryOwner || primaryOwner]] as const) {
      if (!fs) continue
      const info = fs.session_info
      const trackId = sessionDetailTrackId(fs)
      const evo = recordingGame(fs) === 'evo'
      let vehicleHistory: SessionDocument[] = []
      if (evo) {
        try { vehicleHistory = await useTelemetryGateway('evo').getVehicleHistory(owner || undefined, trackId) }
        catch { /* Missing owner history leaves references empty. */ }
      }
      if (stale) return
      // Sequential reads let the gateway reuse its cached projection for every stint.
      for (const stint of fs.stints) {
        const conditions = getStintConditions(buildSessionDetailLaps(stint.laps, formatLapTime))
        const dominantGrip = conditions.grip.dominant
        const availableTemperatures = stint.laps.map(lap => lap.air_temp).filter(Number.isFinite)
        const stintTemp = evo ? (availableTemperatures.length
          ? availableTemperatures.reduce((sum, value) => sum + value, 0) / availableTemperatures.length : Number.NaN)
          : conditions.airTemp.avg || Math.round(info.start_air_temp || 23)
        try {
          const theo = evo ? vehicleSessionReferences(fs, vehicleHistory, dominantGrip, stintTemp, stint.type === 'Qualify' ? Number.NaN : stint.fuel_start)
            : await getTheoreticalTimes(trackId, dominantGrip, stintTemp, getCarCategory(info.car || ''), owner || undefined, stint.type === 'Qualify' ? null : stint.fuel_start)
          if (stale) return
          stintTheoreticals.value = { ...stintTheoreticals.value, [`${source}:${stint.stint_number}`]: { ...theo, dominantGrip, stintTemp } }
        } catch {
          if (stale) return
          // Missing owner history stays unavailable; never substitute the visitor's reference.
          stintTheoreticals.value = { ...stintTheoreticals.value, [`${source}:${stint.stint_number}`]: emptyTheoreticalTimes }
        }
      }
    }
  },
  { immediate: true }
)

// ========================================
// CHART - supports Compare Mode + Target Zone + Lap Exclusion
// ========================================
// Centralized target threshold constant (0.6s = 6 decimi)
const TARGET_THRESHOLD_S = 0.6

function lapExclusionKey(lap: SessionDetailLap, source: LapSeriesSource, stintNumber: number | null | undefined): string {
  return buildLapExclusionKey({
    source,
    stintNumber,
    lapNumber: lap?.lap ?? lap?.lapNumber ?? lap?.lap_number ?? lap?.number
  })
}

function buildStrategyPoints(params: {
  stints: Array<{ number: number }>
  sources: LapSeriesSource[]
  strategy: 'A' | 'B'
}): NormalizedLapPoint[] {
  const points: NormalizedLapPoint[] = []
  params.stints.forEach((stint, index) => {
    const source = params.sources[index] || params.sources[0] || 'a'
    const stintPoints = normalizeLapSeries({
      laps: getLapsForSource(source, stint.number),
      source,
      strategy: params.strategy,
      stintNumber: stint.number,
      stintIndex: index,
      displayStart: points.length
    })
    points.push(...stintPoints)
  })
  return points
}

function isLapExcludedInCurrentTable(lap: SessionDetailLap): boolean {
  if (!comparisonOpen.value) return excludedLaps.value.has(lapExclusionKey(lap, effectiveStintSource.value, displayedStintNumber.value))
  const match = /^([AB])-(\d+)$/.exec(activeTableTab.value)
  const side = (match?.[1] ?? 'A') as 'A' | 'B'
  const stint = match ? Number(match[2]) : displayedStintNumber.value
  const source = match ? getTableStintSource(side, stint!) : effectiveStintSource.value
  const excluded = side === 'A' ? excludedLaps.value : isCrossSessionCompare.value ? excludedLapsCrossB.value : excludedLapsB.value
  return excluded.has(lapExclusionKey(lap, source, stint))
}

const chartLapPointsA = computed(() => {
  if (isBuilderSameSessionCompare.value) {
    return buildStrategyPoints({
      stints: strategyAStints.value,
      sources: [stintASource.value, stintASecondSource.value],
      strategy: 'A'
    })
  }

  if (isCrossSessionCompare.value) {
    const stints = selectedCrossStintA.value
      ? [{ number: selectedCrossStintA.value }, ...(isStrategyMode.value && strategyASecond.value ? [{ number: strategyASecond.value }] : [])]
      : []
    return buildStrategyPoints({ stints, sources: [stintASource.value, stintASecondSource.value], strategy: 'A' })
  }

  if (isCompareMode.value && stintA.value) {
    return normalizeLapSeries({
      laps: compareStintALaps.value,
      source: 'a',
      strategy: 'A',
      stintNumber: stintA.value
    })
  }

  return normalizeLapSeries({
    laps: displayedStintLaps.value,
    source: effectiveStintSource.value,
    strategy: 'A',
    stintNumber: displayedStintNumber.value ?? 0
  })
})

const chartLapPointsB = computed(() => {
  if (isBuilderSameSessionCompare.value) {
    return buildStrategyPoints({
      stints: strategyBStints.value,
      sources: [stintBSource.value, stintBSecondSource.value],
      strategy: 'B'
    })
  }

  if (isCompareMode.value && stintB.value) {
    return normalizeLapSeries({
      laps: compareStintBLaps.value,
      source: 'a',
      strategy: 'B',
      stintNumber: stintB.value
    })
  }

  if (isCrossSessionCompare.value && selectedCrossStintB.value) {
    const stints = [{ number: selectedCrossStintB.value }, ...(isStrategyMode.value && strategyBSecond.value ? [{ number: strategyBSecond.value }] : [])]
    return buildStrategyPoints({ stints, sources: [stintBSource.value, stintBSecondSource.value], strategy: 'B' })
  }

  return []
})

// Only a changed selection resets manual overrides, never a recomputation of its metrics.
watch(() => chartLapPointsA.value.map(p => p.exclusionKey).join('|'), () => {
  excludedLaps.value = buildBoundaryLapExclusions(chartLapPointsA.value)
}, { immediate: true })
watch(() => chartLapPointsB.value.map(p => p.exclusionKey).join('|'), () => {
  excludedLapsB.value = buildBoundaryLapExclusions(chartLapPointsB.value)
  excludedLapsCrossB.value = buildBoundaryLapExclusions(chartLapPointsB.value)
}, { immediate: true })
const isAnyComparison = computed(() => isCompareMode.value || isBuilderSameSessionCompare.value || isCrossSessionCompare.value)
function strategyCaption(points: NormalizedLapPoint[]): string {
  return [...new Set(points.map(p => `${isCrossSessionMode.value ? (p.source === 'b' ? 'S2 ' : 'S1 ') : ''}#${p.stintNumber}`))].join(' + ')
}
const comparisonTitle = computed(() => isAnyComparison.value ? `A: ${strategyCaption(chartLapPointsA.value)} · B: ${strategyCaption(chartLapPointsB.value)}` : '')

const includedLapPointsA = computed(() => filterIncludedLapPoints(chartLapPointsA.value, excludedLaps.value))

const includedLapPointsB = computed(() => {
  return isCrossSessionCompare.value
    ? filterIncludedLapPoints(chartLapPointsB.value, excludedLapsCrossB.value)
    : filterIncludedLapPoints(chartLapPointsB.value, excludedLapsB.value)
})

function formatSummaryTime(ms: number | null): string | null {
  return ms == null ? null : formatLapTime(ms)
}

function buildStrategySummaryRows(stints: SessionDetailStint[], points: NormalizedLapPoint[]) {
  return stints.map((stint, stintIndex) => {
    const summary = buildIncludedLapSummary(points.filter((point) => point.stintIndex === stintIndex))
    return {
      ...stint,
      laps: summary.laps,
      validLapsCount: summary.validLapsCount,
      bestMs: summary.bestMs,
      best: formatSummaryTime(summary.bestMs),
      avgMs: summary.avgMs,
      avg: summary.avgWarning ? t('sessionDetail.min5Laps') : formatSummaryTime(summary.avgMs),
      avgWarning: summary.avgWarning,
      durationMs: stint.durationMs || Math.round(getLapsForSource(points.find(p => p.stintIndex === stintIndex)?.source ?? 'a', stint.number).reduce((sum, lap) => sum + timeToSeconds(lap.time) * 1000, 0)),
      paceDurationMs: summary.durationMs
    }
  })
}

const strategyASummaryRows = computed(() => buildStrategySummaryRows(strategyAStints.value, includedLapPointsA.value))
const strategyBSummaryRows = computed(() => buildStrategySummaryRows(strategyBStints.value, includedLapPointsB.value))

function comparisonLapFromPoint(point: NormalizedLapPoint) {
  return {
    ...point.raw,
    time: point.time,
    lapTime: point.time,
    lap: point.sessionLapNumber,
    lapNumber: point.sessionLapNumber,
    valid: point.valid,
    pit: point.pit,
    _stintIndex: point.stintIndex,
    _stintNumber: point.stintNumber,
    _isStintStart: point.isStintStart,
    _globalIndex: point.displayIndex
  }
}

const chartData = computed(() => {
  const lapsA = includedLapPointsA.value
  const lapsB = includedLapPointsB.value

  const stintData = isCrossSessionCompare.value
    ? crossStintA.value
    : isCompareMode.value
      ? compareStintA.value
      : selectedStint.value
  const isQualy = stintData?.type === 'Q'

  // Get theoretical from computed (with temp adjustment)
  const theoMs = isQualy ? theoreticalTimes.value.theoQualy : theoreticalTimes.value.theoRace
  const theoSecA = theoMs ? theoMs / 1000 : 0

  // Target Zone = Theoretical + TARGET_THRESHOLD_S
  const targetLine = theoSecA > 0 ? theoSecA + TARGET_THRESHOLD_S : 0

  // Find best lap time in stint (for purple marker)
  const bestLapTime = stintData?.best
  const bestLapSec = timeToSeconds(bestLapTime)

  // Helper to check if lap TIME is on-target (under the target line) - ignores validity
  const isTimeOnTarget = (lap: NormalizedLapPoint) => {
    if (lap.pit) return false
    return lap.timeSeconds <= targetLine
  }

  // Helper to check if lap is valid and on-target
  const isOnTarget = (lap: NormalizedLapPoint) => {
    if (lap.pit || !lap.valid) return false
    return isTimeOnTarget(lap)
  }

  // Helper to check if lap is the best lap
  const isBestLap = (lap: NormalizedLapPoint) => {
    if (lap.pit || !lap.valid) return false
    return lap.time === bestLapTime
  }

  const appearanceA = lapsA.map(l => lapPointAppearance(l))

  const datasets: SessionChartDataset[] = [
    {
      _role: 'a',
      label: isBuilderSameSessionCompare.value
        ? t('sessionDetail.chart.strategyStints', { side: 'A', stints: strategyAStints.value.map(s => `#${s.number}`).join('+') })
        : isCompareMode.value
          ? `A: Stint #${stintA.value}`
          : isCrossSessionCompare.value
            ? `${t('sessionDetail.chart.strategy', { side: 'A' })} · Stint #${selectedCrossStintA.value}${strategyASecond.value ? '+#' + strategyASecond.value : ''}`
          : t('sessionDetail.chart.time'),
      data: lapsA.map(l => l.timeSeconds),
      borderColor: '#3b82f6',
      backgroundColor: 'rgba(59,130,246,0.1)',
      pointBackgroundColor: appearanceA.map(p => p.color),
      pointBorderColor: appearanceA.map(p => p.color),
      pointStyle: appearanceA.map(p => p.shape),
      pointBorderWidth: 2,
      pointRadius: 4,
      tension: 0,
      order: 1,
      _points: lapsA,
      // Segment coloring for multi-stint strategies
      segment: (isBuilderSameSessionCompare.value || isCrossSessionCompare.value) ? {
        borderColor: (ctx: ScriptableLineSegmentContext) => {
          const lap = lapsA[ctx.p1DataIndex]
          // Use lighter blue for 2nd stint
          return (lap?.stintIndex ?? 0) > 0 ? '#60a5fa' : '#3b82f6'
        }
      } : undefined
    },
    {
      _role: 'theo',
      label: t('sessionDetail.chart.theoretical', { type: stintData?.type === 'Q' ? 'Q' : 'R' }),
      data: lapsA.map(() => theoSecA),
      borderColor: '#f59e0b',
      borderDash: [5, 5],
      pointRadius: 0,
      order: 3
    }
  ]

  // Add target zone line for Race stints (when toggle is on)
  if (showTargetZone.value && lapsA.length && showStintTarget(targetLine, isQualy, isAnyComparison.value)) {
    datasets.push({
      _role: 'target',
      label: t('sessionDetail.chart.target', { seconds: TARGET_THRESHOLD_S }),
      data: lapsA.map(() => targetLine),
      borderColor: 'rgba(16, 185, 129, 0.6)',
      borderWidth: 2,
      borderDash: [3, 3],
      backgroundColor: 'rgba(16, 185, 129, 0.05)',
      fill: 'origin', // Fill from line to bottom (Y=0)
      pointRadius: 0,
      order: 4
    })
  }

  // Add grip zone backgrounds (when toggle is on and there's variation)
  if (!isAnyComparison.value && showGripZones.value && hasGripVariation.value && lapsA.length > 0) {
    // Find max Y value in the data for zone height
    const maxY = Math.max(...lapsA.map(l => l.timeSeconds)) + 5

    gripZones.value.forEach((zone, zoneIdx) => {
      const color = gripColors[zone.gripLevel] || gripColors['Opt']
      // Create data array with null for laps outside this zone
      const zoneData = lapsA.map((_, idx) => {
        const lapNum = idx + 1
        if (lapNum >= zone.startLap && lapNum <= zone.endLap) {
          return maxY
        }
        return null
      })

      datasets.push({
        _role: 'grip',
        label: `_grip_${zoneIdx}`, // Hidden label (starts with _)
        data: zoneData,
        borderColor: 'transparent',
        backgroundColor: color?.bg,
        fill: 'origin',
        pointRadius: 0,
        order: 10 + zoneIdx, // Behind everything
        spanGaps: false
      })
    })
  }

  if (lapsB.length > 0) {
    const stintLabels = isBuilderSameSessionCompare.value
      ? strategyBStints.value.map(s => `#${s.number}`).join('+')
      : isCompareMode.value
        ? `#${stintB.value}`
        : `#${selectedCrossStintB.value}${strategyBSecond.value ? '+#' + strategyBSecond.value : ''}`

    const appearanceB = lapsB.map(l => lapPointAppearance(l))

    datasets.splice(1, 0, {
      _role: 'b',
      label: isCompareMode.value ? `B: Stint ${stintLabels}` : t('sessionDetail.chart.strategyStints', { side: 'B', stints: stintLabels }),
      data: lapsB.map(l => l.timeSeconds),
      borderColor: '#8b5cf6',
      backgroundColor: 'rgba(139,92,246,0.1)',
      pointBackgroundColor: appearanceB.map(p => p.color),
      pointBorderColor: appearanceB.map(p => p.color),
      pointStyle: appearanceB.map(p => p.shape),
      pointBorderWidth: 2,
      pointRadius: 4,
      tension: 0,
      _points: lapsB,
      segment: {
        borderColor: (ctx: ScriptableLineSegmentContext) => {
          // Change line color at stint boundaries
          const lap = lapsB[ctx.p1DataIndex]
          return (lap?.stintIndex ?? 0) > 0 ? '#a78bfa' : '#8b5cf6'
        }
      }
    })
  }

  // Generate X-axis labels from actual lap numbers (skipping excluded laps)
  // In normal mode: labels come directly from filtered lapsA lap numbers
  // In compare modes: use max range to align both series
  let labels: string[]

  if (isBuilderSameSessionCompare.value || isCrossSessionCompare.value || isCompareMode.value) {
    // Compare mode: use continuous numbering for alignment
    const maxLapCount = Math.max(lapsA.length, lapsB.length)
    labels = Array.from({ length: maxLapCount }, (_, i) => `${t('sessionDetail.chart.lapAbbr')}${i + 1}`)
  } else {
    // Normal mode: labels from actual lap numbers, skipping excluded
    labels = lapsA.map(l => `${t('sessionDetail.chart.lapAbbr')}${l.sessionLapNumber}`)
  }
  const maxLapCount = labels.length

  // Extend Strategy A data with null values if shorter than max (so line stops where data ends)
  if ((isBuilderSameSessionCompare.value || isCrossSessionCompare.value || isCompareMode.value) && lapsA.length < maxLapCount) {
    // Find Strategy A dataset and extend with nulls
    const strategyADataset = datasets.find(d => d._role === 'a')
    if (strategyADataset && Array.isArray(strategyADataset.data)) {
      const currentLength = strategyADataset.data.length
      for (let i = currentLength; i < maxLapCount; i++) {
        strategyADataset.data.push(null)
        if (Array.isArray(strategyADataset.pointBackgroundColor)) {
          strategyADataset.pointBackgroundColor.push('transparent')
        }
        if (Array.isArray(strategyADataset.pointRadius)) {
          strategyADataset.pointRadius.push(0)
        }
      }
    }

    // Extend theo and target lines to max length
    const theoDataset = datasets.find(d => d._role === 'theo')
    if (theoDataset && Array.isArray(theoDataset.data) && theoDataset.data.length < maxLapCount) {
      const theoValue = theoDataset.data[0] ?? null
      for (let i = theoDataset.data.length; i < maxLapCount; i++) {
        theoDataset.data.push(theoValue)
      }
    }

    const targetDataset = datasets.find(d => d._role === 'target')
    if (targetDataset && Array.isArray(targetDataset.data) && targetDataset.data.length < maxLapCount) {
      const targetValue = targetDataset.data[0] ?? null
      for (let i = targetDataset.data.length; i < maxLapCount; i++) {
        targetDataset.data.push(targetValue)
      }
    }
  }

  const visibleDatasets = datasets.filter(d => d._role !== 'theo' || (!isAnyComparison.value && theoSecA > 0))
  return { labels, datasets: visibleDatasets }
})

const chartOptions = computed(() => ({
  responsive: true,
  maintainAspectRatio: false,
  plugins: {
    legend: {
      display: chartData.value.datasets.filter(d => !d.label?.startsWith('_')).length > 1,
      position: 'bottom' as const,
      labels: {
        color: 'rgba(255,255,255,0.7)',
        font: { size: 11 },
        filter: (item: LegendItem) => !item.text.startsWith('_') // Hide internal labels
      }
    },
    tooltip: {
      backgroundColor: 'rgba(15,15,25,0.95)',
      callbacks: {
        title: (items: TooltipItem<'line'>[]) => {
          if (!items.length) return ''
          const pointItem = items.find((item) => (item.dataset as SessionChartDataset)._points?.[item.dataIndex])
          const point = pointItem
            ? (pointItem.dataset as SessionChartDataset)._points?.[pointItem.dataIndex]
            : undefined
          if (point) return buildLapTooltipTitle(point)
          // Show the lap label (e.g. "G5") from the X-axis labels
          return t('sessionDetail.chart.lap', { lap: items[0]?.label?.replace(/^\D+/, '') || '' })
        },
        label: (ctx: TooltipItem<'line'>) => {
          if (ctx.dataset.label?.startsWith('_')) return '' // Hide internal tooltip
          const point = (ctx.dataset as SessionChartDataset)._points?.[ctx.dataIndex]
          const raw = typeof ctx.raw === 'number' ? ctx.raw : null
          if (point && raw !== null) {
            const lines = [`${ctx.dataset.label}: ${secondsToTime(raw)}`, ...buildLapTooltipLines(point)]
            const target = timeToSeconds(consistencyStats.value.targetLine)
            if (!isAnyComparison.value && showTargetZone.value && displayedStint.value?.type === 'R' && !point.pit && target > 0) {
              lines.push(raw <= target ? t('sessionDetail.chart.inTarget') : t('sessionDetail.chart.outTarget'))
            }
            return lines
          }
          if (ctx.raw == null) return ''
          return raw === null ? '' : `${ctx.dataset.label}: ${secondsToTime(raw)}`
        }
      }
    },
    zoom: {
      pan: {
        enabled: true,
        mode: 'x' as const,
        modifierKey: undefined as undefined
      },
      zoom: {
        wheel: {
          enabled: true,
          modifierKey: 'ctrl' as const
        },
        pinch: {
          enabled: true
        },
        mode: 'x' as const,
        drag: {
          enabled: false
        }
      },
      limits: {
        x: { min: 'original' as const, max: 'original' as const }
      }
    }
  },
  scales: {
    x: { grid: { color: 'rgba(255,255,255,0.08)' }, ticks: { color: 'rgba(255,255,255,0.6)', font: { size: 11 } } },
    y: { grid: { color: 'rgba(255,255,255,0.08)' }, ticks: { color: 'rgba(255,255,255,0.6)', font: { size: 11 }, callback: (v: string | number) => typeof v === 'number' ? secondsToTime(v) : v } }
  }
}))

// ========================================
// HELPERS
// ========================================
function getTypeLabel(type: string) {
  const known = ['qualify', 'race', 'unknown'] as const
  if (type === 'practice') return t('sessions.type.practiceShort')
  return (known as readonly string[]).includes(type) ? t(`sessions.type.${type as typeof known[number]}`) : type.toUpperCase()
}
// Calculate delta vs theoretical for a stint (using correct grip-based theoretical with temp adjustment)
function getStintDeltaVsTheo(stint: typeof session.value.stints[0]): string {
  const reference = stintTheoreticals.value[`a:${stint.number}`]
  const theoMs = stint.type === 'Q' ? reference?.theoQualy : reference?.theoRace
  const points = normalizeLapSeries({ laps: session.value.lapsData[stint.number] || [], source: 'a', strategy: 'A', stintNumber: stint.number })
  const exclusions = stint.number === effectiveStintNumber.value && !isAnyComparison.value ? excludedLaps.value : buildBoundaryLapExclusions(points)
  const actualMs = buildIncludedLapSummary(filterIncludedLapPoints(points, exclusions)).bestMs
  if (!theoMs || !actualMs) return '—'
  const delta = (actualMs - theoMs) / 1000
  return `${delta >= 0 ? '+' : ''}${delta.toFixed(3)}`
}

// dev.11 (user 05/11): this page's STINT and RIFERIMENTO numbers for every stint, handed to the
// Telemetria's block under the minimap, so the two places never disagree (same laps, same exclusions,
// same historical reference as getStintDeltaVsTheo and the stint table).
const stintSummaries = computed<Record<number, StintSummary>>(() => Object.fromEntries((session.value?.stints ?? []).map((stint, index) => {
  const reference = stintTheoreticals.value[`a:${stint.number}`]
  const points = normalizeLapSeries({ laps: session.value.lapsData[stint.number] || [], source: 'a', strategy: 'A', stintNumber: stint.number })
  // The stint list's rule (getStintDeltaVsTheo): your exclusions on the shown stint, the standard ones elsewhere and
  // in a comparison (Codex 05/11: the comparison view mixes two sides; the block follows this one list, by decision).
  const exclusions = stint.number === effectiveStintNumber.value && !isAnyComparison.value ? excludedLaps.value : buildBoundaryLapExclusions(points)
  const metrics = buildIncludedLapSummary(filterIncludedLapPoints(points, exclusions))
  const qualify = stint.type === 'Q'
  return [stint.number ?? index + 1, {
    kind: qualify ? 'qualify' : 'race',
    bestMs: metrics.bestMs ?? null,
    avgMs: qualify || metrics.avgWarning ? null : metrics.avgMs ?? null,
    refBestMs: (qualify ? reference?.theoQualy : reference?.theoRace) ?? null,
    refAvgMs: qualify ? null : reference?.theoAvgRace ?? null,
  } satisfies StintSummary]
})))

// For colored dots in comparison box
function getDeltaDotClass(d: string | undefined) {
  if (!d) return 'dot--neutral'
  const v = parseFloat(d)
  if (v <= 0) return 'dot--fast'
  if (v <= 0.3) return 'dot--ok'
  if (v <= 0.5) return 'dot--margin'
  return 'dot--far'
}

// Calculate avg delta vs theoretical avg
function getAvgDelta(): string {
  if (!selectedStint.value) return '-'
  const avgSec = timeToSeconds(selectedStint.value.avg)
  const theoSec = timeToSeconds(selectedStint.value.theoretical)
  // For avg, theo is typically +0.5-1s slower than best
  const theoAvgSec = theoSec + 0.5 // Simplified: theo avg = theo best + 0.5s
  const delta = avgSec - theoAvgSec
  return delta >= 0 ? `+${delta.toFixed(3)}` : delta.toFixed(3)
}

// Calculate theoretical average (simplified: +0.5s from theo best)
function getTheoAvg(): string {
  if (!selectedStint.value) return '-'
  const theoSec = timeToSeconds(selectedStint.value.theoretical)
  return secondsToTime(theoSec + 0.5)
}

// ========================================
// DELTA CALCULATIONS (explicit for Best and Avg)
// Uses theoreticalTimes computed for accurate comparison
// ========================================
const deltaBest = computed(() => {
  if (!selectedStint.value) return { value: '-', seconds: 0, class: 'neutral' }

  // Parse actual best time from stint (string format M:SS.mmm)
  const actualSec = timeToSeconds(selectedStint.value.best)
  if (actualSec === 0) return { value: '-', seconds: 0, class: 'neutral' }

  // Get theoretical based on stint type
  let theoMs: number | null = null
  if (selectedStint.value.type === 'Q') {
    theoMs = theoreticalTimes.value.theoQualy
  } else {
    theoMs = theoreticalTimes.value.theoRace
  }

  if (!theoMs) return { value: '-', seconds: 0, class: 'neutral' }

  const theoSec = theoMs / 1000
  const delta = actualSec - theoSec
  const formatted = delta >= 0 ? `+${delta.toFixed(3)}` : delta.toFixed(3)
  return {
    value: formatted,
    seconds: delta,
    class: deltaClass(formatted)
  }
})

const deltaAvg = computed(() => {
  if (!selectedStint.value) return { value: '-', seconds: 0, class: 'neutral' }

  // Parse actual avg time from stint
  const actualSec = timeToSeconds(selectedStint.value.avg)
  if (actualSec === 0) return { value: '-', seconds: 0, class: 'neutral' }

  // Avg delta only meaningful for Race stints
  if (selectedStint.value.type === 'Q') return { value: '-', seconds: 0, class: 'neutral' }

  const theoAvgMs = theoreticalTimes.value.theoAvgRace
  if (!theoAvgMs) return { value: '-', seconds: 0, class: 'neutral' }

  const theoAvgSec = theoAvgMs / 1000
  const delta = actualSec - theoAvgSec
  const formatted = delta >= 0 ? `+${delta.toFixed(3)}` : delta.toFixed(3)
  return {
    value: formatted,
    seconds: delta,
    class: deltaClass(formatted)
  }
})

// ========================================
// CONSISTENCY STATS (laps under target threshold)
// ========================================
const consistencyStats = computed(() => {
  if (!selectedStint.value || selectedStintLaps.value.length === 0) {
    return { onTarget: 0, total: 0, pct: 0, targetLine: '-' }
  }

  // Get theoretical time based on stint type (with temp adjustment)
  const isQualy = selectedStint.value.type === 'Q'
  const theoMs = isQualy ? theoreticalTimes.value.theoQualy : theoreticalTimes.value.theoRace

  if (!theoMs) {
    return { onTarget: 0, total: 0, pct: 0, targetLine: '-' }
  }

  // Target = Theoretical + TARGET_THRESHOLD_S
  const theoSec = theoMs / 1000
  const targetLine = theoSec + TARGET_THRESHOLD_S

  // Include all laps (valid and invalid), excluding only pit laps
  const allLaps = includedLapPointsA.value.filter(l => !l.pit && l.timeSeconds > 0)
  const total = allLaps.length

  let onTarget = 0
  allLaps.forEach(lap => {
    const lapSec = timeToSeconds(lap.time)
    if (lapSec <= targetLine) onTarget++
  })

  return {
    onTarget,
    total,
    pct: total > 0 ? Math.round((onTarget / total) * 100) : 0,
    targetLine: secondsToTime(targetLine)
  }
})

// ========================================
// VALIDITY STATS (percentage of valid laps)
// ========================================
const validityStats = computed(() => {
  const allLaps = includedLapPointsA.value.filter(l => !l.pit && l.timeSeconds > 0)
  const total = allLaps.length
  const valid = allLaps.filter(l => l.valid).length
  const invalid = total - valid

  return {
    valid,
    invalid,
    total,
    pct: total > 0 ? Math.round((valid / total) * 100) : 100
  }
})

// ========================================
// STINT DURATION (from JSON stint_drive_time_ms)
// ========================================
const stintDuration = computed(() => {
  if (!selectedStint.value) {
    return { hours: 0, minutes: 0, seconds: 0, milliseconds: 0, formatted: '0:00.000', totalMs: 0 }
  }

  // Use pre-calculated duration from JSON (fallback to 0 if missing)
  let totalMs = selectedStint.value.durationMs || 0

  if (totalMs === 0 && selectedStintLaps.value.length > 0) {
    // Fallback: sum lap times if durationMs not available
    selectedStintLaps.value.forEach(lap => {
      totalMs += timeToSeconds(lap.time) * 1000
    })
  }

  // Calculate precise values WITHOUT rounding
  const totalSeconds = totalMs / 1000
  const hours = Math.floor(totalSeconds / 3600)
  const minutes = Math.floor((totalSeconds % 3600) / 60)
  const seconds = Math.floor(totalSeconds % 60)
  const milliseconds = Math.round(totalMs % 1000) // Only round ms to integer

  // Precise format: "15m 34.465s" or "1h 04m 31.123s" for >1h
  let formatted = ''

  if (hours > 0) {
    // "1h 04m 31.123s" - full format with hours
    formatted = `${hours}h ${minutes.toString().padStart(2, '0')}m ${seconds.toString().padStart(2, '0')}.${milliseconds.toString().padStart(3, '0')}s`
  } else {
    // "15m 34.465s" - minutes + seconds.milliseconds
    formatted = `${minutes}m ${seconds.toString().padStart(2, '0')}.${milliseconds.toString().padStart(3, '0')}s`
  }

  return { hours, minutes, seconds, milliseconds, formatted, totalMs }
})

// Toggle for showing target zone on chart
const showTargetZone = ref(true)

// Toggle for showing grip zones on chart
const showGripZones = ref(false)

// Grip level colors for visualization
const gripColors: Record<string, { bg: string; border: string; label: string }> = {
  'Opt': { bg: 'rgba(16, 185, 129, 0.15)', border: '#10b981', label: 'Optimum' },
  'Green': { bg: 'rgba(132, 204, 22, 0.15)', border: '#84cc16', label: 'Green' },
  'Greasy': { bg: 'rgba(234, 179, 8, 0.15)', border: '#eab308', label: 'Greasy' },
  'Damp': { bg: 'rgba(249, 115, 22, 0.15)', border: '#f97316', label: 'Damp' },
  'Wet': { bg: 'rgba(59, 130, 246, 0.15)', border: '#3b82f6', label: 'Wet' },
  'Flooded': { bg: 'rgba(139, 92, 246, 0.15)', border: '#8b5cf6', label: 'Flooded' }
}

// Check if current stint has grip variation
const hasGripVariation = computed(() => {
  const laps = selectedStintLaps.value
  if (laps.length < 2) return false
  const firstGrip = laps[0]?.grip
  return laps.some(l => l.grip !== firstGrip)
})

// Get grip zones for current stint (groups of consecutive laps with same grip)
const gripZones = computed(() => {
  const laps = selectedStintLaps.value
  if (laps.length === 0) return []

  const zones: { gripLevel: string; startLap: number; endLap: number }[] = []
  let currentGrip = laps[0]?.grip || 'Opt'
  let startLap = 1

  laps.forEach((lap, idx) => {
    if (lap.grip !== currentGrip) {
      zones.push({ gripLevel: currentGrip, startLap, endLap: idx })
      currentGrip = lap.grip || 'Unknown'
      startLap = idx + 1
    }
  })
  // Add final zone
  zones.push({ gripLevel: currentGrip, startLap, endLap: laps.length })

  return zones
})
const advanced = ref(false)
const boardUsesRemote = ref(true)
const boardActive = computed(() => !advanced.value && !!session.value.stints.length && !!session.value.stints.find(s=>s.number===selectedStintNumber.value))
const tabHost = shallowRef<HTMLElement|null>(null)
function findTabHost() { tabHost.value = document.getElementById('session-view-tabs') }
const touchLayout=useTouchLayout()
onMounted(findTabHost)
watch(touchLayout,()=>nextTick(findTabHost),{flush:'post'})
let staged: {id:string; data:FullSession; owner:string} | null = null
let previewVersion = 0
watch(()=>props.sessionId,()=>{boardUsesRemote.value=true; previewVersion++; staged=null; advanced.value=false})
async function loadCandidate(id:string) {
  const request = ++previewVersion
  const owner = comparisonCurrentUser.value?.uid
  const primary = fullSession.value
  if(!owner || !primary) return null
  const raw = await telemetryGateway.fetchSessionFull(id,owner)
  const data = raw && recordedSessionForDetail(raw)
  if(request!==previewVersion || !data || primary!==fullSession.value || owner!==comparisonCurrentUser.value?.uid ||
    !compatibleRecordedSession(primary,data) || (!isEvoSession.value && !sameClass(primary.session_info.car,data.session_info.car)))return null
  staged={id,data,owner}
  return toDisplayModel(data,id)
}
function commitCandidate(id:string) {
  if(!staged || staged.id!==id || staged.owner!==comparisonCurrentUser.value?.uid)return
  const {data,owner}=staged
  clearCrossSession()
  crossSessionId.value=id
  crossSessionUserId.value=owner
  crossSessionData.value=data
  const token=analysisSessionToken((data as {session_id?:unknown}).session_id,id,data.session_info.date_start)
  compareTarget.value=token?{ownerUid:owner,sessionToken:token,sharedSessionId:null,label:secondarySession.value.car+' · '+secondarySession.value.date}:null
  referenceRemoved.value=false
  staged=null
}
function changeAnalysisMode() {
  resetBuilder()
  clearCrossSession()
  comparisonOpen.value=false
  advanced.value=!advanced.value
}
</script>

<template>
  <CommonSessionDetail v-if="commonSession" :session="commonSession" :owner-id="externalUserId">
  </CommonSessionDetail>
  <div v-else class="session-detail-wrapper" :class="{ 'session-detail-wrapper--telemetry': detailTab === 'avanzata' }">
  <!-- PIP-653: the share outcome goes to the site's notification column (useAppNotifications); this one keeps
       its "Cambia" action, so it joins the same column with the same racing-toast look. -->
  <Teleport defer to="#app-toast-slot">
    <Transition name="autoselect-toast">
      <div v-if="showAutoSelectToast" class="autoselect-notification">
        <span class="autoselect-notification-text">{{ lapView && compareLapsToast ? compareLapsToast : t('sessionDetail.autoSelect.text') }}</span>
        <button v-if="!lapView" type="button" class="autoselect-notification-action" @click="showAutoSelectToast = false; resetBuilder()">{{ t('sessionDetail.autoSelect.change') }}</button>
        <button type="button" class="autoselect-notification-close" :aria-label="t('common.close')" @click="showAutoSelectToast = false">✕</button>
      </div>
    </Transition>
  </Teleport>
  <!-- 01/11: in Telemetria the page also takes the free space right of the centred column (wider charts). -->
  <LayoutPageContainer class="session-detail-page session-detail-page--wide" :class="{ 'is-view-leaving': pendingTab !== null }">
    <!-- NAV -->
    <div v-if="!headerBack" class="nav-bar">
      <button v-if="!headerBack" class="nav-btn" @click="emit('back')">
        <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M15 18l-6-6 6-6"/></svg>
        {{ t('sessionDetail.back') }}
      </button>

    </div>

    <!-- LOADING STATE -->
    <div v-if="isLoading" class="loading-state">
      <div class="loading-spinner"></div>
      <p>{{ t('sessionDetail.loading') }}</p>
    </div>

    <!-- ERROR STATE -->
    <div v-else-if="loadError" class="error-state">
      <p class="error-icon">⚠️</p>
      <p class="error-text">{{ loadError }}</p>
      <button v-if="!headerBack" class="nav-btn" @click="emit('back')">{{ t('sessionDetail.back') }}</button>
    </div>

    <template v-else>

    <header class="view-head">
      <Teleport defer :to="tabHost || 'body'" :disabled="!tabHost">
        <div v-if="!telemetryOff" class="detail-tabs view-tabs" role="tablist" tabindex="-1" :aria-label="t('sessionDetail.header.viewAria')" @keydown="onTabKey">
          <span class="tabsbar__indicator" aria-hidden="true" :class="{ 'on-telemetry': shownTab === 'avanzata' }" />
          <button v-for="tab in DETAIL_TABS" :key="tab.id" type="button" role="tab" :aria-selected="shownTab === tab.id" :tabindex="shownTab === tab.id ? 0 : -1" :class="{active:shownTab===tab.id}" :title="t(tab.title)" @click="chooseTab(tab.id)">{{ t(tab.label) }}</button>
        </div>
      </Teleport>
      <div class="view-title">
        <div><h1><button type="button" :title="t('sessionDetail.header.openTrack')" @click="emit('go-to-track',session.trackId)">{{session.track}}</button></h1>
          <span>{{session.date}} · {{session.time}}</span></div>
        <div v-if="!lapView||telemetryOff" class="view-car"><img v-if="carLogo" :src="carLogo.src" alt="">{{session.car}} <span>{{getTypeLabel(session.type)}}</span></div>
        <span v-if="panelMounted && !telemetryOff && !isEvoSession" v-show="lapView" id="session-head-share" class="head-share"/>
      </div>
      <div v-if="panelMounted && !telemetryOff" v-show="lapView" id="session-head-laps"/>
    </header>

    <SessionAnalysisPanel v-if="panelMounted && !telemetryOff" v-show="lapView" :active="lapView" :session-token="evoLocal?.sessionToken ?? analysisToken" :lap-source="evoLapSource" :laps="analysisLaps" :stint-summaries="stintSummaries" :initial-lap="analysisLap" :pilot-uid="externalUserId || (targetUserId && !externalUserId ? targetUserId : null)" :shared-session-id="externalUserId ? props.sessionId : null" :foreign="!!externalUserId" :compare-with="boardActive && !boardUsesRemote ? null : compareTarget" :pending-lap-link="pendingLapLink" :session-type="session?.type ?? null" :read-session="isEvoSession ? undefined : readLinkedSession" :read-session-bests="isEvoSession ? undefined : readSessionBests" @unavailable="onTelemetryUnavailable" @lap-link-handled="pendingLapLink = null" @remove-compare="removeCompare" :reference-removed="referenceRemoved" @reference-chosen="referenceRemoved = false" head-target="#session-head-laps" share-target="#session-head-share" />

    <!-- ========================================== -->
    <!-- MASTER / DETAIL LAYOUT -->
    <!-- ========================================== -->
    <!-- 01/11: its own condition: the Telemetria panel above stays mounted (hidden) once opened. -->
    <StintBoard v-if="fullSession && boardActive" v-show="!lapView || telemetryOff" :key="props.sessionId"
      :model="session" :other="secondarySession" :number="selectedStintNumber" :history="stintTheoreticals"
      :car="fullSession.session_info.car" :track-id="sessionDetailTrackId(fullSession)" :game="recordingGame(fullSession)||''"
      :session-id="props.sessionId" :load="loadCandidate" :can-open="lapOpens" @select="selectStintForView"
      @remote-active="boardUsesRemote=$event" @commit="commitCandidate" @clear="clearCrossSession" @open="openLapTelemetry" @advanced="changeAnalysisMode"/>
    <template v-if="!boardActive && (!lapView || telemetryOff)">
    <button v-if="advanced" class="nav-btn" @click="changeAnalysisMode">← {{t('sessionDetail.header.tabPace')}}</button>
    <SessionSummaryStrip v-if="fullSession" :session="fullSession" />
    <div
      v-if="!lapView || telemetryOff"
      class="master-detail"
      :class="{ 'master-detail--comparing': comparisonOpen, 'master-detail--single': singleStint }"
    >
      <!-- MASTER: Stint List with Header (collassata in modalita' Avanzata) -->
      <aside
        class="master"
      >
        <span v-if="singleStint && selectedStint && session.type === 'practice'" class="single-kind">{{ stintTypeLabel(selectedStint.type) }}</span>
        <div class="analysis-mode" role="group" :aria-label="t('sessionDetail.mode.aria')">
          <button type="button" :aria-pressed="!comparisonOpen" @click="comparisonOpen = false">{{ t('sessionDetail.mode.analysis') }}</button>
          <button type="button" :aria-pressed="comparisonOpen" :aria-controls="comparisonOpen ? 'session-comparison-builder' : undefined" @click="comparisonOpen = true">{{ t('sessionDetail.mode.compare') }}</button>
        </div>
        <div v-if="comparisonOpen" class="builder-panel" id="session-comparison-builder">
          <div class="builder-panel-header">
            <span class="builder-panel-title">{{ t('sessionDetail.builder.title') }}</span>
            <button v-if="hasBuilderContent" class="builder-clear" @click="resetBuilder">{{ t('sessionDetail.builder.clear') }}</button>
          </div>

          <!-- Slot A -->
          <div class="builder-slot builder-slot--a">
            <span class="builder-slot-label">A</span>
            <div class="builder-slot-content">
              <span v-if="!selectedCrossStintA" class="builder-slot-empty">{{ t('sessionDetail.builder.pickA') }}</span>
              <template v-else>
                <span :class="['builder-chip', stintASource === 'a' ? 'builder-chip--s1' : 'builder-chip--s2']">
                  <span v-if="isCrossSessionMode" class="chip-session-tag">{{ stintASource === 'a' ? 'S1' : 'S2' }}</span>
                  #{{ selectedCrossStintA }}
                  <button class="chip-remove" @click="removeBuilderStintA1" :title="strategyASecond ? t('sessionDetail.builder.removeAlso', { stint: strategyASecond }) : t('common.remove')">×</button>
                </span>
                <span v-if="strategyASecond" :class="['builder-chip', stintASecondSource === 'a' ? 'builder-chip--s1' : 'builder-chip--s2']">
                  <span v-if="isCrossSessionMode" class="chip-session-tag">{{ stintASecondSource === 'a' ? 'S1' : 'S2' }}</span>
                  + #{{ strategyASecond }}
                  <button class="chip-remove" @click="removeSecondStintA" :title="t('common.remove')">×</button>
                </span>
              </template>
            </div>
          </div>

          <!-- Slot B -->
          <div class="builder-slot builder-slot--b">
            <span class="builder-slot-label">B</span>
            <div class="builder-slot-content">
              <span v-if="!selectedCrossStintB" class="builder-slot-empty">{{ t('sessionDetail.builder.pickB') }}</span>
              <template v-else>
                <span :class="['builder-chip', stintBSource === 'a' ? 'builder-chip--s1' : 'builder-chip--s2']">
                  <span v-if="isCrossSessionMode" class="chip-session-tag">{{ stintBSource === 'a' ? 'S1' : 'S2' }}</span>
                  #{{ selectedCrossStintB }}
                  <button class="chip-remove" @click="removeBuilderStintB1" :title="strategyBSecond ? t('sessionDetail.builder.removeAlso', { stint: strategyBSecond }) : t('common.remove')">×</button>
                </span>
                <span v-if="strategyBSecond" :class="['builder-chip', stintBSecondSource === 'a' ? 'builder-chip--s1' : 'builder-chip--s2']">
                  <span v-if="isCrossSessionMode" class="chip-session-tag">{{ stintBSecondSource === 'a' ? 'S1' : 'S2' }}</span>
                  + #{{ strategyBSecond }}
                  <button class="chip-remove" @click="removeSecondStintB" :title="t('common.remove')">×</button>
                </span>
              </template>
            </div>
          </div>
        </div>

        <!-- <h2 class="master-title">Stint ({{ session.stints.length }})</h2> -->

        <!-- CONTROL PANEL - Simplified
        <div class="control-panel">
        </div>
        -->

        <!-- BUILDER PANEL: Always visible -->
        <!-- CROSS-SESSION MODE: Show two sections -->
        <template v-if="isCrossSessionMode">
          <!-- Session A Section -->
          <div class="cross-session-section">
            <div class="cross-session-header cross-session-header--a">
              <span class="cross-session-label">S1 — {{ currentUserNickname || t('sessionDetail.builder.you') }}</span>
              <span class="cross-session-date">{{ session.date }}</span>
            </div>

            <div class="stint-list stint-list--builder">
              <div
                v-for="stint in session.stints"
                :key="'a-' + stint.number"
                :class="['stint-item stint-item--builder stint-item--session-a', {
                  'builder-selected': isStintInBuilderA(stint.number, 'a') || isStintInBuilderB(stint.number, 'a'),
                  'viewing': selectedStintNumber === stint.number,
                  'best-stint': false
                }]"
                @click="viewStintA(stint.number)"
              >
                <!-- [+A] Button -->
                <button
                  v-if="comparisonOpen" class="stint-add-btn stint-add-btn--a"
                  :disabled="!canAddToBuilderA(stint.number)"
                  :title="getAddToBuilderTooltipA(stint.number)"
                  @click.stop="addToBuilderA(stint.number, 'a')"
                >+A</button>

                <!-- [+B] Button -->
                <button
                  v-if="comparisonOpen" class="stint-add-btn stint-add-btn--b"
                  :disabled="!canAddToBuilderB(stint.number)"
                  :title="getAddToBuilderTooltipB(stint.number)"
                  @click.stop="addToBuilderB(stint.number, 'a')"
                >+B</button>

                <!-- Trophy for best stint OR Warning icon OR empty space -->


                <!-- Stint Number -->
                <span class="stint-number">#{{ stint.number }}</span>

                <!-- Stint Type badge -->
                <span :class="['stint-type', `stint-type--${stint.type.toLowerCase()}`]">{{ stintTypeLabel(stint.type) }}</span>

                <!-- Laps count -->
                <span class="stint-laps">{{ stint.laps }}</span>
              </div>
            </div>
          </div>

          <!-- Session B Section -->
          <div class="cross-session-section">
            <div class="cross-session-header cross-session-header--b">
              <span class="cross-session-label">
                <template v-if="isExternalSession">
                  S2 — {{ crossSessionNickname || t('sessionDetail.builder.external') }}
                </template>
                <template v-else>
                  S2 — {{ currentUserNickname || t('sessionDetail.builder.you') }} ({{ t('sessionDetail.builder.other') }})
                </template>
              </span>
              <button class="cross-session-close" @click="clearCrossSession" :title="t('sessionDetail.builder.removeSource')">✕</button>
            </div>

            <div class="stint-list stint-list--builder">
              <div
                v-for="stint in crossSessionStints"
                :key="'b-' + stint.number"
                :class="['stint-item stint-item--builder stint-item--session-b', {
                  'builder-selected': isStintInBuilderA(stint.number, 'b') || isStintInBuilderB(stint.number, 'b')
                }]"
                @click="viewStintB(stint.number)"
              >
                <!-- [+A] Button -->
                <button
                  v-if="comparisonOpen" class="stint-add-btn stint-add-btn--a"
                  :disabled="!canAddToBuilderACross(stint.number)"
                  :title="getAddToBuilderTooltipACross(stint.number)"
                  @click.stop="addToBuilderACross(stint.number)"
                >+A</button>

                <!-- [+B] Button -->
                <button
                  v-if="comparisonOpen" class="stint-add-btn stint-add-btn--b"
                  :disabled="!canAddToBuilderBCross(stint.number)"
                  :title="getAddToBuilderTooltipBCross(stint.number)"
                  @click.stop="addToBuilderBCross(stint.number)"
                >+B</button>

                <!-- Trophy for best stint OR Warning icon OR empty space -->


                <!-- Stint Number -->
                <span class="stint-number">#{{ stint.number }}</span>

                <!-- Stint Type badge -->
                <span :class="['stint-type', `stint-type--${stint.type.toLowerCase()}`]">{{ stintTypeLabel(stint.type) }}</span>

                <!-- Laps count -->
                <span class="stint-laps">{{ stint.laps }}</span>
              </div>
            </div>
          </div>
        </template>

        <!-- NORMAL MODE: Single stint list with [+A] [+B] buttons -->
        <template v-else>
          <div v-if="!comparisonOpen && stintBestReference && session.stints.length > 1" class="stint-reference" aria-live="polite">
            <span>{{ t('sessionDetail.stint.reference') }} · Stint {{ effectiveStintNumber }}</span>
            <strong>{{ formatLapTime(stintBestReference) }}</strong>
            <small>{{ t('sessionDetail.stint.referenceHint') }}</small>
          </div>
          <div class="stint-columns" aria-hidden="true"><span>#</span><span>{{ t('sessions.list.type') }}</span><span>{{ t('sessions.list.laps') }}</span><span v-if="!comparisonOpen">{{ t('sessionDetail.stint.deltaRef') }}</span><span v-else>A / B</span></div>
          <div class="stint-list stint-list--builder">
            <div
            v-for="stint in session.stints"
            :key="stint.number"
            :class="['stint-item stint-item--builder', {
              selected: selectedStintNumber === stint.number,
              'builder-selected': comparisonOpen && (isStintInBuilderA(stint.number) || isStintInBuilderB(stint.number)),
              'best-stint': false
            }]"
            :role="comparisonOpen ? undefined : 'button'" :tabindex="comparisonOpen ? undefined : 0" :aria-label="t('sessionDetail.stint.viewAria', { stint: stint.number })" @keydown.enter="selectStintForView(stint.number)" @keydown.space.prevent="selectStintForView(stint.number)" @click="selectStintForView(stint.number)"
          >
            <!-- [+A] Button -->
            <button
              v-if="comparisonOpen" class="stint-add-btn stint-add-btn--a"
              :disabled="!canAddToBuilderA(stint.number)"
              :title="getAddToBuilderTooltipA(stint.number)"
              @click.stop="addToBuilderA(stint.number)"
            >+A</button>

            <!-- [+B] Button -->
            <button
              v-if="comparisonOpen" class="stint-add-btn stint-add-btn--b"
              :disabled="!canAddToBuilderB(stint.number)"
              :title="getAddToBuilderTooltipB(stint.number)"
              @click.stop="addToBuilderB(stint.number)"
            >+B</button>

            <!-- Trophy for best stint OR Warning icon OR empty space -->


            <!-- Stint Number -->
            <span class="stint-number">#{{ stint.number }}</span>

            <!-- Stint Type badge -->
            <span :class="['stint-type', `stint-type--${stint.type.toLowerCase()}`]">{{ stintTypeLabel(stint.type) }}</span>

            <!-- Laps count -->
            <span class="stint-laps">{{ stint.laps }}</span>

            <!-- Delta value only (no label) -->
            <span v-if="!comparisonOpen" :class="['stint-delta', `delta--${deltaClass(getStintDeltaVsTheo(stint))}`]">
              {{ getStintDeltaVsTheo(stint) }}
            </span>
          </div>
        </div>

        <!-- ALTRA SESSIONE BUTTON: Below stint list, hidden when cross-session active -->
        <RcButton
          v-if="comparisonOpen" compact class="altra-sessione-btn"
          @click="openSessionPicker">
          {{ t('sessionDetail.builder.otherSession') }}
        </RcButton>
        </template>
      </aside>

      <!-- DETAIL: Analysis Panel -->
      <section class="detail">
        <SessionDetailPanel
          :compact="singleStint"
          :comparison-open="comparisonOpen"
          :label="comparisonTitle || `Stint ${displayedStintNumber ?? '—'}`"
        >
        <!-- Header removed per UX audit - was adding noise without value -->
        <p v-if="comparisonLoadError" role="alert">{{ comparisonLoadError }}</p>

        <!-- Stint Header removed per user request (RACE/BEST pills) -->

        <!-- EMPTY STATE: ONLY when session has no stints at all (rare edge case) -->
        <div v-if="!isCompareMode && !isBuilderSameSessionCompare && !isCrossSessionCompare && session.stints.length === 0" class="empty-state-panel">
          <div class="empty-state-content">
            <h3 class="empty-state-title">{{ t('sessionDetail.empty.title') }}</h3>
            <p class="empty-state-text">{{ t('sessionDetail.empty.text') }}</p>
          </div>
        </div>

        <!-- 5) Limited Data / Reliability Warning -->
        <div v-if="!isCompareMode && !isBuilderSameSessionCompare && selectedStint && getStintWarning(selectedStint)" class="limited-data">
          {{ getStintWarning(selectedStint)?.icon }} {{ getStintWarning(selectedStint)?.message }}
        </div>

        <!-- ========================================== -->
        <!-- COMPARE MODE: Layout 1 - Headers + Table  -->
        <!-- ========================================== -->
        <div v-if="isCompareMode || isBuilderSameSessionCompare || isCrossSessionCompare" class="compare-layout stint-stats-card">
          <aside class="stint-context compare-context" :aria-label="t('sessionDetail.conditions.compareAria')">
            <section v-for="side in ['A', 'B'] as const" :key="side" class="compare-context-side">
              <h3 :class="['compare-context-title', `compare-context-title--${side.toLowerCase()}`]">{{ side }} · {{ strategyCaption(side === 'A' ? chartLapPointsA : chartLapPointsB) }}</h3>
              <dl class="stint-context-data">
                <div><dt>{{ t('sessionDetail.conditions.air') }}</dt><dd>{{ getStintTempDisplay((side === 'A' ? chartLapPointsA : chartLapPointsB).map(p => p.raw)) }}</dd></div>
                <div><dt>Grip</dt><dd>{{ getStintGripDisplay((side === 'A' ? chartLapPointsA : chartLapPointsB).map(p => p.raw)) }}</dd></div>
              </dl>
              <div class="compare-fuel" :data-testid="`comparison-fuel-${side}`">
                <h4>{{ t('sessionDetail.conditions.startFuel') }}</h4>
                <dl>
                  <div v-for="(stint, index) in (side === 'A' ? strategyAStints : strategyBStints)" :key="index">
                    <dt>Stint #{{ stint.number }}</dt>
                    <dd>{{ formatFuelStart(stint.fuelStart) }}</dd>
                  </div>
                </dl>
              </div>
            </section>
          </aside>

          <!-- Comparison Table - Multi-stint strategy support -->
          <div class="compare-table-wrap">
            <div class="ssc-table">
              <div class="ssc-table-header">
                <div class="ssc-th ssc-th--label"></div>
                <div class="ssc-th summary-side--a">{{ t('sessionDetail.table.strategyUpper', { side: 'A' }) }}</div>
                <div class="ssc-th summary-side--b">{{ t('sessionDetail.table.strategyUpper', { side: 'B' }) }}</div>
                <div class="ssc-th">DELTA</div>
              </div>

              <!-- Loop through each stint position -->
              <section v-for="(_, stintIndex) in maxStrategyStints" :key="stintIndex" class="comparison-stint-block" :aria-label="t('sessionDetail.table.blockAria', { position: stintIndex + 1 })">
                <div class="ssc-table-row comparison-stint-heading">
                  <div></div>
                  <div class="ssc-td summary-side--a">
                    <span v-if="strategyAStints[stintIndex]">Stint #{{ strategyAStints[stintIndex].number }}</span>
                    <span v-else class="comparison-no-stint">{{ t('sessionDetail.table.noStint') }}</span>
                  </div>
                  <div class="ssc-td summary-side--b">
                    <span v-if="strategyBStints[stintIndex]">Stint #{{ strategyBStints[stintIndex].number }}</span>
                    <span v-else class="comparison-no-stint">{{ t('sessionDetail.table.noStint') }}</span>
                  </div>
                  <div></div>
                </div>

                <!-- BEST row -->
                <div class="ssc-table-row">
                  <div class="ssc-td ssc-td--label">BEST</div>
                  <div class="ssc-td ssc-td--value">{{ strategyASummaryRows[stintIndex]?.best ?? '—' }}</div>
                  <div class="ssc-td ssc-td--value">{{ strategyBSummaryRows[stintIndex]?.best ?? '—' }}</div>
                  <div class="ssc-td">
                    <span v-if="strategyASummaryRows[stintIndex] && strategyBSummaryRows[stintIndex]"
                          :class="['ssc-delta', getCompareDeltaClass(strategyASummaryRows[stintIndex]?.bestMs, strategyBSummaryRows[stintIndex]?.bestMs)]">
                      {{ formatCompareDelta(strategyASummaryRows[stintIndex]?.bestMs, strategyBSummaryRows[stintIndex]?.bestMs) }}
                    </span>
                    <span v-else class="ssc-delta ssc-delta--empty">—</span>
                  </div>
                </div>

                <!-- AVG row -->
                <div class="ssc-table-row">
                  <div class="ssc-td ssc-td--label">{{ t('sessionDetail.table.avg') }}</div>
                  <div :class="['ssc-td', 'ssc-td--value', { 'ssc-td--warning': strategyASummaryRows[stintIndex]?.avgWarning }]">
                    <template v-if="strategyASummaryRows[stintIndex]?.avgWarning">{{ strategyASummaryRows[stintIndex]?.avg }}</template>
                    <template v-else>{{ strategyASummaryRows[stintIndex]?.avg ?? '—' }}</template>
                  </div>
                  <div :class="['ssc-td', 'ssc-td--value', { 'ssc-td--warning': strategyBSummaryRows[stintIndex]?.avgWarning }]">
                    <template v-if="strategyBSummaryRows[stintIndex]?.avgWarning">{{ strategyBSummaryRows[stintIndex]?.avg }}</template>
                    <template v-else>{{ strategyBSummaryRows[stintIndex]?.avg ?? '—' }}</template>
                  </div>
                  <div class="ssc-td">
                    <span v-if="strategyASummaryRows[stintIndex] && strategyBSummaryRows[stintIndex]"
                          :class="['ssc-delta', getCompareDeltaClass(strategyASummaryRows[stintIndex]?.avgMs, strategyBSummaryRows[stintIndex]?.avgMs)]">
                      {{ formatCompareDelta(strategyASummaryRows[stintIndex]?.avgMs, strategyBSummaryRows[stintIndex]?.avgMs) }}
                    </span>
                    <span v-else class="ssc-delta ssc-delta--empty">—</span>
                  </div>
                </div>

                <!-- Keep lap counts and duration on distinct, readable rows. -->
                <div class="ssc-table-row ssc-table-row--compact">
                  <div class="ssc-td ssc-td--label">{{ t('sessionDetail.table.valid') }}</div>
                  <div class="ssc-td ssc-td--compact">
                    <template v-if="strategyASummaryRows[stintIndex]">
                      {{ t('sessionDetail.table.ofCount', { count: strategyASummaryRows[stintIndex].validLapsCount ?? 0, total: strategyASummaryRows[stintIndex].laps ?? 0 }) }}
                    </template>
                    <template v-else>—</template>
                  </div>
                  <div class="ssc-td ssc-td--compact">
                    <template v-if="strategyBSummaryRows[stintIndex]">
                      {{ t('sessionDetail.table.ofCount', { count: strategyBSummaryRows[stintIndex].validLapsCount ?? 0, total: strategyBSummaryRows[stintIndex].laps ?? 0 }) }}
                    </template>
                    <template v-else>—</template>
                  </div>
                  <div class="ssc-td"></div>
                </div>
                <div class="ssc-table-row ssc-table-row--duration">
                  <div class="ssc-td ssc-td--label">{{ t('sessionDetail.table.duration') }}</div>
                  <div class="ssc-td ssc-td--value ssc-td--duration">{{ strategyASummaryRows[stintIndex] ? formatDuration(strategyASummaryRows[stintIndex]?.durationMs) : '—' }}</div>
                  <div class="ssc-td ssc-td--value ssc-td--duration">{{ strategyBSummaryRows[stintIndex] ? formatDuration(strategyBSummaryRows[stintIndex]?.durationMs) : '—' }}</div>
                  <div class="ssc-td"></div>
                </div>
              </section>

              <!-- TOTALE row (only if more than 1 stint in either strategy) -->
              <template v-if="maxStrategyStints > 1">
                <div class="ssc-stint-separator ssc-stint-separator--total">
                  <span>{{ t('sessionDetail.table.total') }}</span>
                </div>
                <div class="ssc-table-row ssc-table-row--total">
                  <div class="ssc-td ssc-td--label">{{ t('sessionDetail.table.duration') }}</div>
                  <div class="ssc-td ssc-td--value ssc-td--duration">{{ formatDuration(strategyATotalDurationMs) }}</div>
                  <div class="ssc-td ssc-td--value ssc-td--duration">{{ formatDuration(strategyBTotalDurationMs) }}</div>
                  <div class="ssc-td"></div>
                </div>
              </template>
            </div>
          </div>
        </div>

        <!-- ========================================== -->
        <!-- SINGLE STINT: Stats Card (non-compare mode) -->
        <!-- ========================================== -->
        <div v-if="!isCompareMode && !isCrossSessionCompare && !isBuilderSameSessionCompare && displayedStint"
             :class="['stint-stats-card', { 'stint-stats-card--summary': summaryMatchesStint }, `racing-theme--${racingStyle}`]">

          <aside class="stint-context" :aria-label="t('sessionDetail.conditions.stintAria')">
            <dl class="stint-context-data">
              <div class="stint-context-duration"><dt>{{ t('sessionDetail.conditions.duration') }}</dt><dd>{{ stintDuration.formatted }}</dd></div>
              <div><dt>{{ t('sessionDetail.conditions.air') }}</dt><dd>{{ isEvoSession ? formatRecordedNumber(selectedStintLaps.find(lap => Number.isFinite(lap.airTemp))?.airTemp, '°') : `${stintConditions.airTemp.avg || stintConditions.airTemp.start}°` }}</dd></div>
              <div><dt>Grip</dt><dd>{{ stintConditions.grip.dominant }}</dd></div>
              <div><dt>{{ t('sessionDetail.conditions.track') }}</dt><dd>{{ formatRecordedNumber(selectedStintLaps.find(lap => Number.isFinite(lap.roadTemp))?.roadTemp, '°') }}</dd></div>
              <div class="stint-context-fuel" data-testid="stint-start-fuel"><dt>{{ t('sessionDetail.conditions.startFuel') }}</dt><dd>{{ formatFuelStart(displayedStint?.fuelStart) }}</dd></div>
            </dl>
            <div v-if="selectedStint?.type === 'R' && consistencyStats.total > 0" class="stint-target">
              <div class="stint-target-heading">
                <span>{{ t('sessionDetail.target.threshold') }}</span>
                <details class="ssc-theory-meta target-info" :key="`${effectiveStintSource}:${effectiveStintNumber}`">
                  <summary :aria-label="t('sessionDetail.target.howAria')" :title="t('sessionDetail.target.howAria')"><Info :size="18" aria-hidden="true" /></summary>
                  <div class="reference-popover" role="note">
                    <strong class="reference-title">{{ t('sessionDetail.target.howTitle') }}</strong>
                    <p>{{ t('sessionDetail.target.howText') }}</p>
                    <dl>
                      <dt>{{ t('sessionDetail.target.referenceBest') }}</dt><dd>{{ formatLapTime(theoreticalTimes.theoRace) }}</dd>
                      <dt>{{ t('sessionDetail.target.margin') }}</dt><dd>+ {{ TARGET_THRESHOLD_S.toFixed(3).replace('.', locale === 'it' ? ',' : '.') }} s</dd>
                      <dt>{{ t('sessionDetail.target.threshold') }}</dt><dd>{{ consistencyStats.targetLine }}</dd>
                    </dl>
                  </div>
                </details>
              </div>
              <strong>{{ consistencyStats.targetLine }}</strong>
              <small>{{ t('sessionDetail.target.beyond') }}</small>
            </div>
          </aside>

            <div class="ssc-table" :class="{ 'ssc-table--solo': !hasStintReference }">
              <div class="ssc-table-header">
                <div class="ssc-th ssc-th--label"></div>
                <div class="ssc-th">STINT</div>
                <div class="ssc-th ssc-th--theo">
                  {{ t('sessionDetail.table.reference') }}
                  <span v-if="!hasStintReference">· {{ t('common.notAvailable') }}</span>
                  <details
              v-if="selectedBestTheoreticalReferenceLabel || selectedAvgTheoreticalReferenceLabel"
              class="ssc-theory-meta"
              data-testid="theoretical-reference-meta"
            >
              <summary :aria-label="t('sessionDetail.reference.detailsAria')" :title="t('sessionDetail.reference.detailsAria')"><Info :size="18" aria-hidden="true" /></summary>
              <div class="reference-popover" role="note">
                <strong class="reference-title">{{ t('sessionDetail.reference.title') }}</strong>
                <p>{{ t('sessionDetail.reference.text') }}</p>
                <section v-for="entry in [{ title: t('sessionDetail.reference.bestLap'), ref: selectedBestTheoreticalReference }, { title: t('overview.columns.avgRace'), ref: selectedAvgTheoreticalReference }]" :key="entry.title">
                  <template v-if="entry.ref">
                    <h5>{{ entry.title }}</h5>
                    <p v-if="!entry.ref.historicMs">{{ t('sessionDetail.reference.none') }}</p>
                    <dl v-else>
                      <dt>{{ t('sessionDetail.reference.historicTime') }}</dt><dd>{{ formatLapTime(entry.ref.historicMs) }}</dd>
                      <template v-if="entry.ref.fuelBucket"><dt>{{ t('sessionDetail.conditions.startFuel') }}</dt><dd>{{ entry.ref.fuelBucket }} L</dd></template>
                      <dt>{{ t('sessionDetail.reference.historicTemp') }}</dt><dd>{{ entry.ref.hasHistoricTemp ? formatReferenceTemp(entry.ref.historicTempRounded) : t('common.notAvailable') }}</dd>
                      <dt>{{ t('sessionDetail.reference.stintTemp') }}</dt><dd>{{ formatReferenceTemp(entry.ref.stintTemp) }}</dd>
                      <dt>{{ t('sessionDetail.reference.correction') }}</dt><dd>{{ formatReferenceCorrection(entry.ref.adjustmentMs) }}</dd>
                    </dl>
                  </template>
                </section>
              </div>
            </details>
                </div>
                <div class="ssc-th">DELTA</div>
              </div>
              <div class="ssc-table-row">
                <div class="ssc-td ssc-td--label">BEST</div>
                <div class="ssc-td ssc-td--value">{{ selectedStint?.best ?? '--' }}</div>
                <div class="ssc-td ssc-td--value ssc-td--theo">
                  {{ selectedStint?.type === 'Q'
                     ? (theoreticalTimes.theoQualy ? formatLapTime(theoreticalTimes.theoQualy) : '--')
                     : (theoreticalTimes.theoRace ? formatLapTime(theoreticalTimes.theoRace) : '--')
                  }}
                </div>
                <div class="ssc-td">
                  <span :class="['ssc-delta', deltaBest.class]">{{ deltaBest.value }}</span>
                </div>
              </div>
              <div class="ssc-table-row">
                <div class="ssc-td ssc-td--label">{{ t('sessionDetail.table.avg') }}</div>
                <div class="ssc-td ssc-td--value" :class="{ 'ssc-value--note': selectedStint?.avgWarning }">{{ selectedStint?.avg ?? '--' }}</div>
                <div class="ssc-td ssc-td--value ssc-td--theo">
                  {{ selectedStint?.type === 'Q' ? '—' : (theoreticalTimes.theoAvgRace ? formatLapTime(theoreticalTimes.theoAvgRace) : '--') }}
                </div>
                <div class="ssc-td">
                  <span v-if="selectedStint?.type !== 'Q'" :class="['ssc-delta', deltaAvg.class]">{{ deltaAvg.value }}</span>
                  <span v-else class="ssc-delta ssc-delta--na">—</span>
                </div>
              </div>
            </div>
            <div class="ssc-progress-section">
              <div v-if="selectedStint?.type === 'R' && consistencyStats.total > 0" class="ssc-progress-row">
                <div class="ssc-progress-label">
                  <span class="ssc-progress-title">{{ t('sessionDetail.progress.onTarget') }}</span>
                  <span class="ssc-progress-count">{{ t('sessionDetail.table.ofCount', { count: consistencyStats.onTarget, total: consistencyStats.total }) }}</span>
                </div>
                <div class="ssc-progress-bar">
                  <div class="ssc-progress-fill" :style="{ width: consistencyStats.pct + '%', background: getGradientColor(consistencyStats.pct) }"></div>
                </div>

              </div>
              <div v-if="validityStats.total > 0" class="ssc-progress-row">
                <div class="ssc-progress-label">
                  <span class="ssc-progress-title">{{ t('sessionDetail.progress.valid') }}</span>
                  <span class="ssc-progress-count">{{ t('sessionDetail.table.ofCount', { count: validityStats.valid, total: validityStats.total }) }}</span>
                </div>
                <div class="ssc-progress-bar">
                  <div class="ssc-progress-fill" :style="{ width: validityStats.pct + '%', background: getGradientColor(validityStats.pct) }"></div>
                </div>

              </div>
            </div>
        </div>

        <!-- Chart -->
        <div class="chart-section">
          <div class="chart-header-row">
            <h3 class="chart-title">
              <template v-if="isAnyComparison">{{ t('sessionDetail.chart.compareTitle') }} — {{ comparisonTitle }}</template>
              <template v-else>{{ t('sessionDetail.chart.title') }}</template>
            </h3>
            <!-- Chart Toolbar -->
            <div class="chart-toolbar">
              <button class="toolbar-btn" @click="zoomIn" :title="t('sessionDetail.chart.zoomIn')">
                <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><circle cx="11" cy="11" r="8"/><line x1="21" y1="21" x2="16.65" y2="16.65"/><line x1="11" y1="8" x2="11" y2="14"/><line x1="8" y1="11" x2="14" y2="11"/></svg>
              </button>
              <button class="toolbar-btn" @click="zoomOut" :title="t('sessionDetail.chart.zoomOut')">
                <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><circle cx="11" cy="11" r="8"/><line x1="21" y1="21" x2="16.65" y2="16.65"/><line x1="8" y1="11" x2="14" y2="11"/></svg>
              </button>
              <button class="toolbar-btn" @click="resetZoom" :title="t('sessionDetail.chart.zoomReset')">
                <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><polyline points="1 4 1 10 7 10"/><polyline points="23 20 23 14 17 14"/><path d="M20.49 9A9 9 0 0 0 5.64 5.64L1 10m22 4l-4.64 4.36A9 9 0 0 1 3.51 15"/></svg>
              </button>
              <div class="toolbar-divider"></div>
              <button :class="['toolbar-btn', { 'toolbar-btn--active': showLapManager }]" @click="showLapManager = !showLapManager" :title="t('sessionDetail.lapManager.title')">
                <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><rect x="3" y="3" width="18" height="18" rx="2" ry="2"/><line x1="3" y1="9" x2="21" y2="9"/><line x1="9" y1="21" x2="9" y2="9"/></svg>
              </button>
            </div>
          </div>

          <!-- Lap Manager Panel -->
          <div v-if="showLapManager" class="lap-manager">
            <div v-for="side in (isAnyComparison ? ['A', 'B'] : ['A'])" :key="side" class="lap-manager-section">
              <div class="lap-manager-header">
                <span class="lap-manager-title">{{ isAnyComparison ? t('sessionDetail.chart.strategy', { side }) : t('sessionDetail.lapManager.analysed') }}</span>
                <button class="lap-manager-reset" @click="side === 'A' ? resetExcludedLaps() : isCrossSessionCompare ? resetExcludedLapsCrossB() : resetExcludedLapsB()">{{ t('sessionDetail.lapManager.includeAll') }}</button>
              </div>
              <div class="lap-manager-grid">
                <button v-for="point in (side === 'A' ? chartLapPointsA : chartLapPointsB)" :key="point.exclusionKey"
                  :class="['lap-toggle-btn', { 'lap-toggle-btn--b': side === 'B', 'lap-toggle-btn--excluded': (side === 'A' ? excludedLaps : isCrossSessionCompare ? excludedLapsCrossB : excludedLapsB).has(point.exclusionKey), 'lap-toggle-btn--invalid': !point.valid, 'lap-toggle-btn--pit': point.pit }]"
                  :title="`Stint #${point.stintNumber} · ${t('sessionDetail.chart.lap', { lap: point.sessionLapNumber })} · ${point.time}`"
                  @click="side === 'A' ? toggleLapExclusion(point.exclusionKey) : isCrossSessionCompare ? toggleLapExclusionCrossB(point.exclusionKey) : toggleLapExclusionB(point.exclusionKey)">
                  #{{ point.stintNumber }} · {{ point.sessionLapNumber }}
                </button>
              </div>
            </div>
            <p class="lap-manager-info">{{ t('sessionDetail.lapManager.info') }}</p>
          </div>

          <div class="chart-wrap">
            <Line ref="chartRef" :data="chartData" :options="chartOptions" />
          </div>
          <div class="point-legend" :aria-label="t('sessionDetail.chart.legendAria')">
            <span class="key-valid">● {{ t('sessions.common.valid') }}</span><span class="key-invalid">● {{ t('sessions.common.invalid') }}</span>
            <span class="chart-zoom-hint">{{ t('sessionDetail.chart.zoomHint') }}</span>
          </div>
          <!-- Grip Legend -->
          <div v-if="hasGripVariation && showGripZones" class="grip-legend">
            <span class="grip-legend-title">Grip:</span>
            <div v-for="zone in gripZones" :key="`${zone.gripLevel}-${zone.startLap}`" class="grip-legend-item">
              <span class="grip-legend-dot" :style="{ backgroundColor: gripColors[zone.gripLevel]?.border || '#fff' }"></span>
              <span class="grip-legend-label">{{ gripColors[zone.gripLevel]?.label || zone.gripLevel }}</span>
              <span class="grip-legend-laps">({{ t('sessionDetail.chart.lapAbbr') }}{{ zone.startLap }}-{{ t('sessionDetail.chart.lapAbbr') }}{{ zone.endLap }})</span>
            </div>
          </div>
        </div>

        <!-- Laps Table -->
        <div class="laps-section">
          <div class="laps-header-row">
            <!-- Tabs with COMPARE option in comparison modes -->
            <!-- Tabs with COMPARE option in comparison modes -->
            <div v-if="isCompareMode || isCrossSessionCompare || isBuilderSameSessionCompare" class="laps-tabs">
              <button :class="['rc-btn rc-btn--compact rc-btn--toggle lap-tab lap-tab--compare', { 'is-active': activeTableTab === 'COMPARE' }]" :aria-pressed="activeTableTab === 'COMPARE'" @click="activeTableTab = 'COMPARE'">
                {{ t('sessionDetail.mode.compare') }}
              </button>
              <!-- All stints from Strategy A -->
              <button
                v-for="stint in strategyAStints"
                :key="'tab-a-' + stint.number"
                :class="['rc-btn rc-btn--compact rc-btn--toggle lap-tab lap-tab--a', { 'is-active': activeTableTab === 'A-' + stint.number }]" :aria-pressed="activeTableTab === 'A-' + stint.number"
                @click="activeTableTab = 'A-' + stint.number"
              >
                A: Stint #{{ stint.number }}
              </button>
              <!-- All stints from Strategy B -->
              <button
                v-for="stint in strategyBStints"
                :key="'tab-b-' + stint.number"
                :class="['rc-btn rc-btn--compact rc-btn--toggle lap-tab lap-tab--b', { 'is-active': activeTableTab === 'B-' + stint.number }]" :aria-pressed="activeTableTab === 'B-' + stint.number"
                @click="activeTableTab = 'B-' + stint.number"
              >
                B: Stint #{{ stint.number }}
              </button>
            </div>
            <h4 v-else class="laps-title">{{ t('sessionDetail.laps.title') }} <span class="swipe-hint" aria-hidden="true">↔</span></h4>
          </div>

          <!-- COMPARISON VIEW: Side-by-side A vs B -->
          <div v-if="activeTableTab === 'COMPARE' && (isCompareMode || isCrossSessionCompare || isBuilderSameSessionCompare)" class="laps-table-wrap">
            <table class="laps-table laps-table--compare">
              <thead>
                <tr>
                  <th class="col-index">#</th>
                  <th class="col-a" colspan="4">{{ t('sessionDetail.chart.strategy', { side: 'A' }) }}</th>
                  <th class="col-delta">Δ A-B</th>
                  <th class="col-b" colspan="4">{{ t('sessionDetail.chart.strategy', { side: 'B' }) }}</th>
                </tr>
                <tr class="sub-header">
                  <th></th>
                  <th class="col-a">{{ t('sessions.common.time') }}</th>
                  <th class="col-a">S1</th>
                  <th class="col-a">S2</th>
                  <th class="col-a">S3</th>
                  <th></th>
                  <th class="col-b">{{ t('sessions.common.time') }}</th>
                  <th class="col-b">S1</th>
                  <th class="col-b">S2</th>
                  <th class="col-b">S3</th>
                </tr>
              </thead>
              <tbody>
                <template v-for="row in comparisonLapsData" :key="'cmp-' + row.index">
                <!-- Stint header row when new stint begins -->
                  <tr v-if="row._isStintStartA || row._isStintStartB" class="stint-header-row">
                    <td class="stint-header-index"></td>
                    <td colspan="4" class="stint-header-cell stint-header-cell--a">
                      <span v-if="row._isStintStartA" class="stint-header-label">A: Stint #{{ row._stintNumberA }}</span>
                    </td>
                    <td class="stint-header-delta"></td>
                    <td colspan="4" class="stint-header-cell stint-header-cell--b">
                      <span v-if="row._isStintStartB" class="stint-header-label">B: Stint #{{ row._stintNumberB }}</span>
                    </td>
                  </tr>
                  <tr>
                    <td class="col-index">{{ row.index }}</td>
                    <!-- Strategia A data -->
                    <td class="col-a time" :class="{ 'lap-cell-invalid': row.lapA && !row.lapA.valid, 'lap-cell-pit': row.lapA?.pit }">{{ row.lapA ? (row.lapA.time || row.lapA.lapTime || '—') : '—' }}<span v-if="row.lapA?.pit" class="lap-state lap-state--pit">PIT</span></td>
                    <td class="col-a sector" :class="{ 'lap-cell-invalid': row.lapA && !row.lapA.valid, 'lap-cell-pit': row.lapA?.pit }">{{ row.lapA ? formatSectorTime(row.lapA.sectors?.[0] || row.lapA.s1) : '—' }}</td>
                    <td class="col-a sector" :class="{ 'lap-cell-invalid': row.lapA && !row.lapA.valid, 'lap-cell-pit': row.lapA?.pit }">{{ row.lapA ? formatSectorTime(row.lapA.sectors?.[1] || row.lapA.s2) : '—' }}</td>
                    <td class="col-a sector" :class="{ 'lap-cell-invalid': row.lapA && !row.lapA.valid, 'lap-cell-pit': row.lapA?.pit }">{{ row.lapA ? formatSectorTime(row.lapA.sectors?.[2] || row.lapA.s3) : '—' }}</td>
                    <!-- Delta -->
                    <td :class="['col-delta', 'delta', `delta--${row.deltaClass}`]">{{ row.deltaFormatted }}</td>
                    <!-- Strategia B data -->
                    <td class="col-b time" :class="{ 'lap-cell-invalid': row.lapB && !row.lapB.valid, 'lap-cell-pit': row.lapB?.pit }">{{ row.lapB ? (row.lapB.time || row.lapB.lapTime || '—') : '—' }}<span v-if="row.lapB?.pit" class="lap-state lap-state--pit">PIT</span></td>
                    <td class="col-b sector" :class="{ 'lap-cell-invalid': row.lapB && !row.lapB.valid, 'lap-cell-pit': row.lapB?.pit }">{{ row.lapB ? formatSectorTime(row.lapB.sectors?.[0] || row.lapB.s1) : '—' }}</td>
                    <td class="col-b sector" :class="{ 'lap-cell-invalid': row.lapB && !row.lapB.valid, 'lap-cell-pit': row.lapB?.pit }">{{ row.lapB ? formatSectorTime(row.lapB.sectors?.[1] || row.lapB.s2) : '—' }}</td>
                    <td class="col-b sector" :class="{ 'lap-cell-invalid': row.lapB && !row.lapB.valid, 'lap-cell-pit': row.lapB?.pit }">{{ row.lapB ? formatSectorTime(row.lapB.sectors?.[2] || row.lapB.s3) : '—' }}</td>
                  </tr>
                </template>
              </tbody>
            </table>
          </div>

          <!-- SINGLE STINT VIEW: Original table for A or B tab -->
          <div v-else class="laps-table-wrap">
            <table class="laps-table">
              <thead>
                <tr>
                  <th>{{ t('sessions.common.lap') }}</th>
                  <th>{{ t('sessions.common.time') }}</th>
                  <th>Δ best</th>
                  <th>S1</th>
                  <th>S2</th>
                  <th>S3</th>
                  <th>{{ t('sessionDetail.laps.fuel') }}</th>
                  <th>{{ t('sessionDetail.conditions.air') }}</th>
                  <th>Grip</th>

                </tr>
              </thead>
              <tbody>
                <tr
                  v-for="lap in getLapsForTable()"
                  :key="lap.lap || lap.lapNumber"
                  :class="{
                    'lap-pit': lap.pit,
                    'lap-invalid': !lap.valid,
                    'lap-excluded': isLapExcludedInCurrentTable(lap),
                    'lap-best': isBestLap(lap),
                    'lap-row--link': lapOpens(lap)
                  }"
                  :title="lapOpens(lap) ? t('sessionDetail.laps.openLap') : undefined"
                  @click="openLapTelemetry(lap)"
                >
                  <td class="lap-number-cell">{{ lap.lap || lap.lapNumber }}<span v-if="isLapExcludedInCurrentTable(lap)" class="lap-state lap-state--excluded" :title="t('sessionDetail.laps.excludedTitle')" :aria-label="t('sessionDetail.laps.excludedAria')">{{ t('sessionDetail.laps.excluded') }}</span><span v-if="lap.pit" class="lap-state lap-state--pit" :title="t('sessionDetail.laps.pitTitle')">PIT</span></td>
                  <td class="time">{{ lap.time || lap.lapTime }}</td>
                  <td :class="['delta', `delta--${deltaClass(lap.delta, lap.valid)}`]">{{ lap.delta || '—' }}</td>
                  <td :class="['sector', { 'sector--best': isBestSector(lap, 0) }]">{{ formatSectorTime(lap.sectors?.[0] || lap.s1) }}</td>
                  <td :class="['sector', { 'sector--best': isBestSector(lap, 1) }]">{{ formatSectorTime(lap.sectors?.[1] || lap.s2) }}</td>
                  <td :class="['sector', { 'sector--best': isBestSector(lap, 2) }]">{{ formatSectorTime(lap.sectors?.[2] || lap.s3) }}</td>
                  <td>{{ formatRecordedNumber(lap.fuel, 'L') }}</td>
                  <td>{{ formatRecordedNumber(lap.airTemp ?? lap.air, '°') }}</td>
                  <td><abbr :title="lap.grip">{{ gripAbbreviation(lap.grip) }}</abbr></td>
                </tr>
              </tbody>
            </table>
          </div>
        </div>


        </SessionDetailPanel>
      </section>
    </div>
    </template>
    </template>
  </LayoutPageContainer>

  <!-- Session Picker Modal for cross-session compare -->
  <UiSessionPickerModal
    :is-open="showSessionPicker"
    :current-track="session?.track || ''"
    :current-track-id="fullSession ? sessionDetailTrackId(fullSession) : undefined"
    :game-id="fullSession ? recordingGame(fullSession) || undefined : undefined"
    :category="fullSession && !isEvoSession ? comparisonClass(fullSession.session_info.car) : undefined"
    :exclude-session-id="props.sessionId"
    @close="showSessionPicker = false"
    @select="handleSessionBSelect"
  />
  </div>
</template>

<style lang="scss" scoped>
@use '@/assets/scss/variables' as *;
@use '@/assets/scss/racing-settings' as racing;

.session-detail-page { display: flex; flex-direction: column; height: 100%; }
// 06/11 (user): in Telemetria the page itself does not scroll on a normal window (its columns do), so the 15 px
// kept for a page scrollbar was an empty strip on the right (39 px of margin against 24 on the left). The space
// is no longer kept there; on a narrow window, where the columns stack, the page still scrolls.
.session-detail-wrapper.session-detail-wrapper--telemetry { scrollbar-gutter: auto; }
// 06/11 (user): while the skeleton loads, the page was a few pixels taller than the window: a scrollbar showed for
// a moment and everything jumped 15 px right when the laps arrived. With the columns side by side (above 1100 px,
// SessionAnalysisPanel) the page fits the window and never scrolls; below that the columns stack and it does.
@media (min-width: 1101px) { .session-detail-wrapper.session-detail-wrapper--telemetry { overflow-y: hidden; } }
// The left edge stays with the menu; the right edge goes to the window edge (minus a small margin) when the window
// is wider than the centred column.
// 01/11: Telemetria uses the whole window in every view (pilot, coach, admin): the main column opens
// (--app-main-max-width, set while the view is shown), the page keeps 24 px sides (0 inside the coach column,
// which has its own).
// Same sides as the menu and every other page (28 px, page scrollbar taken off the right); the coach layout sets its own.
.session-detail-page--wide { padding-left: var(--app-wide-page-pad, var(--app-page-x)); padding-right: var(--app-wide-page-pad, calc(var(--app-page-x) - var(--app-page-scrollbar))); }
// Telemetria keeps no room for the scrollbar: the whole 28 px stay there.
.session-detail-wrapper--telemetry .session-detail-page--wide { padding-right: var(--app-wide-page-pad, var(--app-page-x)); }

// NAV
.nav-bar { display: flex; justify-content: space-between; margin-bottom: 20px; }
.nav-btn {
  display: flex; align-items: center; gap: 6px;
  padding: 8px 14px; background: rgba(255,255,255,0.05);
  border: 1px solid rgba(255,255,255,0.1); border-radius: 6px;
  color: rgba(255,255,255,0.7); font-family: $font-primary; font-size: 12px;
  cursor: pointer; transition: all 0.15s;
  svg { width: 14px; height: 14px; }
  &:hover { background: rgba(255,255,255,0.08); color: var(--rc-ink); }
  &--accent { border-color: rgba($racing-red,0.3); color: rgba($racing-red,0.8); &:hover { border-color: $racing-red; color: $racing-red; } }
}

// LOADING & ERROR STATES
// 06/11 (user: things that flash for a moment): the spinner and "Caricamento sessione..." show only when the session
// takes longer than 0.4 s; a quick load goes straight to the page.
.loading-state { animation: rc-loading-late 200ms 400ms both; }
@keyframes rc-loading-late { from { opacity: 0; } }
.loading-state, .error-state {
  display: flex;
  flex-direction: column;
  align-items: center;
  justify-content: center;
  min-height: 400px;
  color: rgba(255,255,255,0.6);
  p { margin: 16px 0; font-size: 14px; }
}
.loading-spinner {
  width: 40px;
  height: 40px;
  border: 3px solid rgba(255,255,255,0.1);
  border-top-color: $racing-red;
  border-radius: 50%;
  animation: spin 1s linear infinite;
}
@keyframes spin { to { transform: rotate(360deg); } }
.error-state {
  .error-icon { font-size: 48px; margin-bottom: 8px; }
  .error-text { color: rgba(255,100,100,0.8); }
}

// HEADER
.session-header { margin-bottom: 20px; }
// PIP-618: in Avanzata the analysis needs the height, the header shrinks to one line.
// Breathing room under the navbar and before the content; two short lines on the left
// (track, then date and car), actions and the switch on the right.
// 02/11 (option A): the view switch is always first on the left, at the same place in Sessione and Telemetria;
// the row keeps one height and one spacing in both views (nothing jumps), the rest of it fades in.
.session-header--compact { display: flex; flex-wrap: wrap; align-items: center; justify-content: flex-start; gap: 10px 16px; min-height: 46px; margin: 4px 0 10px;
  .header-actions { order: -1; } .detail-tabs { order: -1; }
  .header-id, .header-laps { animation: rc-view-in 200ms ease-out; }
  .header-laps { display: flex; flex: 1 1 560px; min-width: 0; }
  .head-share { display: contents; }
  // 01/11: the lap views keep the title row on one line on a desktop window (1100 px and up).
  // 01/11: tabs, then Condividi, then the two laps aligned right.
  &.session-header--laps { .header-actions { gap: 8px; } .header-laps { justify-content: flex-end; } }
  @media (min-width: 1100px) { &.session-header--laps { flex-wrap: nowrap; .header-actions { flex-wrap: nowrap; flex-shrink: 0; } } }
  .header-id { display: flex; flex-wrap: wrap; align-items: center; gap: 8px 14px; min-width: 0; font-size: 14px; }
  .header-row { margin-bottom: 0; } .track-name { font-size: 24px; letter-spacing: 1px; } .header-meta { margin-bottom: 0; align-items: center; gap: 14px; font-size: 14px; }
  // PIP-666: on a phone the actions wrap under each other instead of pushing the switch off screen.
  .header-actions { display: flex; flex-wrap: wrap; align-items: center; gap: 12px; min-width: 0; }
  .detail-tabs { margin: 0; } }
.header-row { display: flex; align-items: center; gap: 12px; margin-bottom: 8px; }
// PIP-635: lo stesso titolo sportivo del dettaglio pista.
.track-name { @include racing.title; color: var(--rc-ink); margin: 0; }
.track-link { display: inline-flex; align-items: center; gap: 4px; padding: 0; border: 0; background: none; color: inherit; font: inherit; letter-spacing: inherit; cursor: pointer;
  svg { width: .7em; height: .7em; opacity: .35; transition: opacity .15s, transform .15s; }
  &:hover { color: var(--rc-ink); svg { opacity: 1; transform: translateX(2px); } } }
.laps-table tr.lap-row--link { cursor: pointer; &:hover td { background: #ffffff0a; } }
.type-badge {
  display: inline-grid; place-items: center; height: 22px; padding: 0 10px; border-radius: 0; font-size: 10px; font-weight: 700; letter-spacing: .06em; line-height: 1;
  &--practice { background: color-mix(in srgb, var(--racing-practice) 15%, transparent); border: 1px solid color-mix(in srgb, var(--racing-practice) 40%, transparent); color: var(--racing-practice); }
  &--qualify { background: color-mix(in srgb, var(--racing-qualify) 15%, transparent); border: 1px solid color-mix(in srgb, var(--racing-qualify) 40%, transparent); color: var(--racing-qualify); }
  &--race { background: color-mix(in srgb, var(--racing-race) 15%, transparent); border: 1px solid color-mix(in srgb, var(--racing-race) 40%, transparent); color: var(--racing-race); }
}
.share-session-btn {
  margin-left: auto;
  padding: 6px 12px;
  background: rgba(255, 255, 255, 0.08);
  border: 1px solid rgba(255, 255, 255, 0.2);
  border-radius: 6px;
  color: rgba(255, 255, 255, 0.7);
  font-size: 12px;
  font-weight: 500;
  cursor: pointer;
  transition: all 0.2s;

  &:hover {
    background: $racing-red;
    border-color: $racing-red;
    color: var(--rc-ink);
    box-shadow: 0 0 12px rgba($racing-red, 0.4);
  }
}
.header-meta { display: flex; gap: 8px; font-size: 13px; color: rgba(255,255,255,0.6); margin-bottom: 10px; .sep { color: rgba(255,255,255,0.2); } .car { color: rgba(255,255,255,0.5); } }
.meta-when { color: #e6e6ea; font-weight: 600; font-variant-numeric: tabular-nums; }
.meta-car { display: inline-flex; align-items: center; gap: 8px; padding: 2px 10px 2px 4px; border: 1px solid var(--rc-surface-3); background: var(--rc-surface-1); color: var(--rc-ink); font-weight: 700; }
.car-logo { width: 24px; height: 24px; object-fit: contain; }
.start-cond { display: flex; gap: 14px; font-size: 12px; color: rgba(255,255,255,0.7); }
.cond-label { font-size: 9px; font-weight: 700; letter-spacing: 1px; color: rgba(255,255,255,0.5); padding: 3px 8px; background: rgba(255,255,255,0.05); border-radius: 4px; }


// === KPI SESSIONE CON DELTA ===
.summary { display: flex; gap: 16px; margin-bottom: 20px; }
.summary-box {
  display: flex; flex-direction: column; gap: 4px;
  padding: 16px 24px; background: linear-gradient(145deg,#1a1a24,#12121a);
  border: 1px solid rgba(255,255,255,0.08); border-radius: 12px;
  min-width: 180px;
}
.kpi-label { font-size: 10px; font-weight: 600; text-transform: uppercase; letter-spacing: 1px; color: rgba(255,255,255,0.5); }
.kpi-value { font-family: var(--rc-font-body); font-variant-numeric: tabular-nums; font-size: 20px; font-weight: 700; color: var(--rc-ink); }
.kpi-theo { font-size: 11px; color: rgba(255,255,255,0.5); }
.kpi-delta {
  font-family: var(--rc-font-body); font-variant-numeric: tabular-nums; font-size: 13px; font-weight: 600;
  small { font-weight: 400; opacity: 0.7; }
}

// MASTER / DETAIL
.master-detail { display: grid; grid-template-columns: 380px 1fr; gap: 32px; flex: 1; min-height: 0; align-items: start; animation: rc-view-in 200ms ease-out; }
// 02/11: switching Sessione / Telemetria: the leaving view fades out, then the new one fades in (shown again =
// played again).
.session-detail-page.is-view-leaving {
  .master-detail, .session-header--compact .header-id, .session-header--compact .header-laps, :deep(.analysis) {
    opacity: 0; transition: opacity 150ms ease-in; pointer-events: none; }
}
// 06/11 (user: the content moved a few pixels between Sessione and Telemetria): a fade only, no slide.
@keyframes rc-view-in { from { opacity: 0; } to { opacity: 1; } }
@media (prefers-reduced-motion: reduce) { .master-detail, .session-header--compact .header-id, .session-header--compact .header-laps { animation: none; } }


// MASTER
.master {
  display: flex; flex-direction: column;
  background: linear-gradient(145deg,#151520,#0d0d12);
  border: 1px solid rgba(255,255,255,0.06); border-radius: 12px;
  padding: 16px; overflow: hidden;
  position: sticky; top: 20px; // Resta visibile durante scroll
  max-height: calc(100vh - 140px); // Evita overflow su schermi piccoli
}
.master-title { font: italic 700 14px 'Racer Display', 'Arial Narrow', sans-serif; color: var(--rc-ink); text-transform: uppercase; letter-spacing: .02em; margin: 0 0 12px 0; }

// 1) STINT HEADER LEGENDA
.stint-header {
  display: grid; grid-template-columns: 24px 32px 32px 32px 1fr;
  align-items: center; gap: 8px;
  padding: 8px 12px;
  background: rgba(255,255,255,0.04);
  border-radius: 6px;
  margin-bottom: 8px;
  font-size: 9px; font-weight: 600; text-transform: uppercase; letter-spacing: 0.5px;
  color: rgba(255,255,255,0.6);
  &--compare { grid-template-columns: 28px 24px 32px 32px 32px 1fr; }
}
.sh-best-icon { width: 24px; }
.sh-type, .sh-num, .sh-laps { text-align: center; }
.sh-delta { text-align: right; }

.single-stint-note {
  padding: 8px 12px;
  background: rgba($accent-info, 0.08);
  border: 1px solid rgba($accent-info, 0.2);
  border-radius: 6px;
  font-size: 11px;
  color: rgba($accent-info, 0.8);
  margin-bottom: 8px;
  text-align: center;
}

.stint-list { flex: none; overflow-y: auto; display: flex; flex-direction: column; gap: 4px; max-height: 50vh; }

// CROSS-SESSION SECTIONS
.cross-session-section {
  margin-bottom: 12px;

  &:last-child { margin-bottom: 0; }

  .stint-list {
    flex: none;
    max-height: 180px;
    overflow-y: auto;
  }
}

.cross-session-header {
  display: flex;
  align-items: center;
  justify-content: space-between;
  padding: 8px 12px;
  margin-bottom: 6px;
  border-radius: 6px;

  &--a {
    background: rgba(#3b82f6, 0.1);
    border: 1px solid rgba(#3b82f6, 0.25);
  }

  &--b {
    background: rgba(#8b5cf6, 0.1);
    border: 1px solid rgba(#8b5cf6, 0.25);
  }
}

.cross-session-label {
  font-size: 11px;
  font-weight: 700;
  text-transform: uppercase;
  letter-spacing: 0.5px;

  .cross-session-header--a & { color: #60a5fa; }
  .cross-session-header--b & { color: #a78bfa; }
}

.cross-session-date {
  font-size: 10px;
  color: rgba(255,255,255,0.4);
}

.cross-session-close {
  width: 20px;
  height: 20px;
  padding: 0;
  background: rgba(255,255,255,0.05);
  border: 1px solid rgba(255,255,255,0.1);
  border-radius: 4px;
  color: rgba(255,255,255,0.5);
  font-size: 10px;
  cursor: pointer;
  transition: all 0.15s;

  &:hover {
    background: rgba($racing-red, 0.2);
    border-color: rgba($racing-red, 0.4);
    color: $racing-red;
  }
}

.stint-item--b {
  &.selected, &.compare-b {
    background: rgba(#8b5cf6, 0.1);
    border-color: rgba(#8b5cf6, 0.35);
  }
}

.checkbox-checked--b {
  background: linear-gradient(135deg, #8b5cf6 0%, #7c3aed 100%) !important;
}

// STRATEGY MULTI-STINT STYLES
.strategy-selected {
  display: flex;
  flex-direction: column;
  gap: 6px;
  padding: 8px;
  margin-bottom: 8px;
  background: rgba(255,255,255,0.02);
  border-radius: 8px;
  border: 1px solid rgba(255,255,255,0.06);
}

.strategy-stint {
  display: flex;
  align-items: center;
  gap: 8px;
  padding: 6px 10px;
  border-radius: 6px;

  &--a, &--a2 {
    background: rgba(#3b82f6, 0.1);
    border: 1px solid rgba(#3b82f6, 0.25);
  }

  &--b, &--b2 {
    background: rgba(#8b5cf6, 0.1);
    border: 1px solid rgba(#8b5cf6, 0.25);
  }

  &--a2, &--b2 {
    background: rgba(255,255,255,0.03);
  }
}

.strategy-stint-label {
  font-size: 10px;
  font-weight: 700;
  padding: 2px 6px;
  border-radius: 4px;

  .strategy-stint--a &, .strategy-stint--a2 & {
    background: #3b82f6;
    color: white;
  }

  .strategy-stint--b &, .strategy-stint--b2 & {
    background: #8b5cf6;
    color: white;
  }
}

.strategy-stint-info {
  font-size: 11px;
  color: rgba(255,255,255,0.7);
  flex: 1;
}

.strategy-add-btn {
  padding: 6px 12px;
  font-size: 11px;
  font-weight: 500;
  background: rgba(#10b981, 0.1);
  border: 1px dashed rgba(#10b981, 0.4);
  border-radius: 6px;
  color: #10b981;
  cursor: pointer;
  transition: all 0.15s;

  &:hover {
    background: rgba(#10b981, 0.2);
    border-style: solid;
  }

  &--b {
    background: rgba(#8b5cf6, 0.1);
    border-color: rgba(#8b5cf6, 0.4);
    color: #a78bfa;

    &:hover {
      background: rgba(#8b5cf6, 0.2);
    }
  }
}

.strategy-remove-btn {
  width: 18px;
  height: 18px;
  padding: 0;
  background: rgba(255,255,255,0.05);
  border: 1px solid rgba(255,255,255,0.1);
  border-radius: 4px;
  color: rgba(255,255,255,0.5);
  font-size: 12px;
  cursor: pointer;

  &:hover {
    background: rgba($racing-red, 0.2);
    border-color: rgba($racing-red, 0.4);
    color: $racing-red;
  }
}

.stint-item.strategy-second {
  background: rgba(255,255,255,0.04);
  border-color: rgba(255,255,255,0.1);
}
.stint-item {
  display: grid; grid-template-columns: 24px 32px 32px 32px 1fr;
  align-items: center; gap: 8px;
  padding: 10px 12px; background: rgba(255,255,255,0.02);
  border: 1px solid rgba(255,255,255,0.04); border-radius: 6px;
  cursor: pointer; transition: all 0.12s; text-align: left;
  &--compare { grid-template-columns: 28px 24px 32px 32px 32px 1fr; }
  &:hover { background: rgba(255,255,255,0.04); }
  &.selected { background: rgba($racing-red,0.1); border-color: rgba($racing-red,0.3); }
  &.compare-selected { background: rgba(#8b5cf6,0.08); border-color: rgba(#8b5cf6,0.25); }
  &.compare-a { background: rgba(#3b82f6,0.1); border-color: rgba(#3b82f6,0.35); }
  &.compare-b { background: rgba(#8b5cf6,0.1); border-color: rgba(#8b5cf6,0.35); }
  //&.best-stint { border-color: rgba($accent-success, 0.3); }
}
.stint-laps { font-size: 11px; color: rgba(255,255,255,0.5); text-align: center; }

// BEST STINT ICON
.stint-best-icon {
  font-size: 14px;
  text-align: center;
  min-width: 24px;
}

// BEST EMOJI 🏆 (no background)
.stint-best-pill,
.best-pill {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  font-size: 14px;
  line-height: 1;
}

// BUILDER ACTIVE PILL (indicates builder is source)
.builder-active-pill {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  padding: 2px 6px;
  min-width: 24px;
  background: rgba(59, 130, 246, 0.15); // blue
  border: 1px solid rgba(59, 130, 246, 0.4);
  border-radius: 4px;
  font-family: $font-primary;
  font-size: 8px;
  font-weight: 700;
  letter-spacing: 0.5px;
  color: #3b82f6; // blue
  text-transform: uppercase;
}

// CONTROL PANEL
.control-panel {
  display: flex; align-items: center; gap: 10px;
  padding: 10px 12px;
  background: rgba(0,0,0,0.2);
  border: 1px solid rgba(255,255,255,0.06);
  border-radius: 6px;
  margin-bottom: 10px;
}
.control-btn {
  display: flex; align-items: center; gap: 6px;
  padding: 6px 12px;
  background: rgba(255,255,255,0.05);
  border: 1px solid rgba(255,255,255,0.1);
  border-radius: 6px;
  font-family: $font-primary;
  font-size: 11px; font-weight: 600;
  color: rgba(255,255,255,0.7);
  cursor: pointer;
  transition: all 0.15s;
  &:hover:not(:disabled) { background: rgba(#8b5cf6,0.15); border-color: rgba(#8b5cf6,0.4); color: var(--rc-ink); }
  &--active { background: rgba(#8b5cf6,0.2); border-color: rgba(#8b5cf6,0.5); color: #8b5cf6; }
  &--secondary {
    border-color: rgba(#3b82f6, 0.3);
    &:hover { background: rgba(#3b82f6,0.15); border-color: rgba(#3b82f6,0.5); color: #60a5fa; }
  }
  &:disabled { opacity: 0.3; cursor: not-allowed; }
}
.control-icon { font-size: 14px; }
.control-label { white-space: nowrap; }
.control-hint {
  font-size: 10px;
  color: rgba(255,255,255,0.4);
  &--ready { color: $accent-success; font-weight: 600; }
}

// CHECKBOX FOR COMPARE MODE
.stint-checkbox {
  display: flex; align-items: center; justify-content: center;
  width: 22px; height: 22px;
  border: 2px solid rgba(255,255,255,0.15);
  border-radius: 4px;
  background: rgba(0,0,0,0.2);
  transition: all 0.15s;
}
.checkbox-empty {
  width: 100%; height: 100%;
}
.checkbox-checked {
  width: 100%; height: 100%;
  display: flex; align-items: center; justify-content: center;
  background: linear-gradient(135deg, #8b5cf6, #6366f1);
  border-radius: 2px;
  font-size: 10px; font-weight: 700;
  color: var(--rc-ink);
}
.stint-item.compare-selected .stint-checkbox {
  border-color: #8b5cf6;
}
.stint-item.compare-a .stint-checkbox { border-color: #3b82f6; }
.stint-item.compare-a .checkbox-checked { background: linear-gradient(135deg, #3b82f6, #2563eb); }
.stint-item.compare-b .stint-checkbox { border-color: #8b5cf6; }

// Header checkbox column
.sh-checkbox {
  width: 22px;
  font-size: 10px;
  color: rgba(255,255,255,0.4);
  text-align: center;
}
.stint-type { padding: 3px 6px; border-radius: 3px; font-size: 9px; font-weight: 700; text-align: center;
  // PIP-654: the site-wide session colours.
  &--q { background: color-mix(in srgb, var(--racing-qualify) 15%, transparent); color: var(--racing-qualify); }
  &--r { background: color-mix(in srgb, var(--racing-race) 15%, transparent); color: var(--racing-race); }
  &--l { background: color-mix(in srgb, var(--racing-practice) 15%, transparent); color: var(--racing-practice); }
}
.stint-num { font-size: 11px; font-weight: 600; color: var(--rc-ink); text-align: center; }
.stint-delta { display: flex; align-items: center; gap: 6px; justify-self: end; padding: 4px 8px; border-radius: 4px; }
.delta-val { font-family: var(--rc-font-body); font-variant-numeric: tabular-nums; font-size: 11px; font-weight: 700; }
.delta-lbl { font-size: 8px; font-weight: 700; opacity: 0.8; }
.delta--faster { background: rgba($accent-success,0.12); color: $accent-success; .delta-val, .delta-lbl { color: $accent-success; } }
.delta--ontarget { background: rgba($accent-success,0.12); color: $accent-success; .delta-val, .delta-lbl { color: $accent-success; } }
.delta--close { background: rgba($accent-warning,0.12); color: $accent-warning; .delta-val, .delta-lbl { color: $accent-warning; } }
.delta--margin { background: rgba(#f97316,0.1); color: #f97316; .delta-val, .delta-lbl { color: #f97316; } }
.delta--far { background: rgba(255,100,100,0.1); color: rgb(255,100,100); .delta-val, .delta-lbl { color: rgb(255,100,100); } }

// DETAIL
.detail {
  display: flex; flex-direction: column;
  background: linear-gradient(145deg,#151520,#0d0d12);
  border: 1px solid rgba(255,255,255,0.06); border-radius: 12px;
  padding: 20px; overflow-y: auto;
}

// DETAIL HEADER - Clean minimal style
.detail-header {
  display: flex; align-items: center; gap: 12px;
  margin-bottom: 16px;
}
.detail-title { font-size: 16px; font-weight: 600; color: var(--rc-ink); margin: 0; }
.best-tag {
  font-size: 11px; font-weight: 600; color: $accent-success;
  padding: 4px 8px;
  background: rgba($accent-success, 0.1);
  border-radius: 4px;
  margin-left: auto;
}

// COMPARE MODE HEADER
.compare-header {
  display: flex; justify-content: space-between; align-items: center;
  padding: 12px 16px;
  background: rgba(#8b5cf6, 0.1);
  border: 1px solid rgba(#8b5cf6, 0.3);
  border-radius: 8px;
  margin-bottom: 16px;
}
.compare-info { display: flex; align-items: center; gap: 10px; }
.compare-label { font-size: 11px; font-weight: 600; color: rgba(255,255,255,0.6); }
.compare-a { font-size: 12px; font-weight: 700; color: #3b82f6; }
.compare-vs { font-size: 10px; color: rgba(255,255,255,0.4); }
.compare-b { font-size: 12px; font-weight: 700; color: #8b5cf6; }
.compare-close {
  padding: 6px 12px;
  background: rgba(255,255,255,0.05);
  border: 1px solid rgba(255,255,255,0.1);
  border-radius: 4px;
  font-size: 10px; color: rgba(255,255,255,0.6);
  cursor: pointer;
  &:hover { color: var(--rc-ink); border-color: rgba(255,255,255,0.2); }
}

// ============================================
// COMPARE LAYOUT - F1 / Racing Futuristic Style
// ============================================
.compare-layout {
  margin-bottom: 24px;
}

// Condition Headers - Racing style panels
.compare-conditions {
  display: grid;
  grid-template-columns: 1fr 1fr;
  gap: 12px;
  margin-bottom: 20px;
}

.compare-condition-card {
  position: relative;
  padding: 16px 20px;
  background: linear-gradient(135deg, rgba(15, 23, 42, 0.9) 0%, rgba(30, 41, 59, 0.7) 100%);
  border-radius: 6px;
  border: 1px solid rgba(255, 255, 255, 0.06);
  overflow: hidden;

  // Top accent line
  &::before {
    content: '';
    position: absolute;
    top: 0;
    left: 0;
    right: 0;
    height: 2px;
  }

  &--a {
    &::before { background: linear-gradient(90deg, #3b82f6 0%, rgba(59, 130, 246, 0.3) 100%); }
    .cond-stint-label { color: #60a5fa; }
  }

  &--b {
    &::before { background: linear-gradient(90deg, #8b5cf6 0%, rgba(139, 92, 246, 0.3) 100%); }
    .cond-stint-label { color: #a78bfa; }
  }
}

.cond-stint-label {
  font-family: $font-primary;
  font-size: 13px;
  font-weight: 700;
  letter-spacing: 1.5px;
  text-transform: uppercase;
  margin-bottom: 12px;
}

.cond-details {
  display: flex;
  flex-wrap: wrap;
  gap: 20px;
}

.cond-item {
  font-size: 12px;
  color: rgba(255, 255, 255, 0.9);
  font-weight: 500;
}

.cond-lbl {
  color: rgba(255, 255, 255, 0.45);
  font-weight: 400;
  margin-right: 6px;
  text-transform: uppercase;
  font-size: 10px;
  letter-spacing: 0.5px;
}

// Compare Table - Premium Racing Data Display
.compare-table-wrap {
  background: linear-gradient(180deg, rgba(15, 23, 42, 0.95) 0%, rgba(15, 23, 42, 0.8) 100%);
  border-radius: 8px;
  border: 1px solid rgba(255, 255, 255, 0.06);
  overflow: hidden;
}

.compare-table {
  width: 100%;
  border-collapse: collapse;

  th, td {
    padding: 14px 20px;
  }

  // Header row - subtle but distinct
  thead tr {
    background: linear-gradient(90deg, rgba(255,255,255,0.03) 0%, rgba(255,255,255,0.06) 50%, rgba(255,255,255,0.03) 100%);
    border-bottom: 1px solid rgba(255, 255, 255, 0.08);
  }

  th {
    color: rgba(255, 255, 255, 0.5);
    font-size: 10px;
    font-weight: 600;
    text-transform: uppercase;
    letter-spacing: 1px;
    text-align: left;

    &:first-child { width: 100px; }
  }

  tbody tr {
    transition: background 0.15s ease;

    &:hover {
      background: rgba(255, 255, 255, 0.02);
    }

    &:not(:last-child) td {
      border-bottom: 1px solid rgba(255, 255, 255, 0.04);
    }
  }

  td {
    text-align: left;
  }

  // Metric labels - left column
  .metric-label {
    font-family: $font-primary;
    font-size: 11px;
    font-weight: 700;
    color: rgba(255, 255, 255, 0.6);
    text-transform: uppercase;
    letter-spacing: 1px;
  }

  // Time values - monospace, prominent
  .metric-value {
    font-family: var(--rc-font-body); font-variant-numeric: tabular-nums;
    font-size: 15px;
    font-weight: 600;
    color: var(--rc-ink);
    letter-spacing: 0.5px;
  }

  // Delta badges - racing style with glow
  .metric-delta {
    font-family: var(--rc-font-body); font-variant-numeric: tabular-nums;
    font-size: 12px;
    font-weight: 700;
    letter-spacing: 0.5px;

    // Badge container
    padding: 6px 14px;
    border-radius: 4px;
    display: inline-block;
    min-width: 80px;
    text-align: center;

    // Green - B is faster (negative delta)
    &.delta--faster, &.delta--ontarget {
      background: linear-gradient(135deg, rgba(16, 185, 129, 0.2) 0%, rgba(16, 185, 129, 0.1) 100%);
      color: #34d399;
      border: 1px solid rgba(16, 185, 129, 0.35);
      box-shadow: 0 0 12px rgba(16, 185, 129, 0.15);
    }

    // Yellow - close
    &.delta--close {
      background: linear-gradient(135deg, rgba(234, 179, 8, 0.2) 0%, rgba(234, 179, 8, 0.1) 100%);
      color: #fbbf24;
      border: 1px solid rgba(234, 179, 8, 0.35);
      box-shadow: 0 0 12px rgba(234, 179, 8, 0.15);
    }

    // Orange - margin
    &.delta--margin {
      background: linear-gradient(135deg, rgba(249, 115, 22, 0.2) 0%, rgba(249, 115, 22, 0.1) 100%);
      color: #fb923c;
      border: 1px solid rgba(249, 115, 22, 0.35);
      box-shadow: 0 0 12px rgba(249, 115, 22, 0.15);
    }

    // Red - far (B much slower)
    &.delta--far {
      background: linear-gradient(135deg, rgba(239, 68, 68, 0.2) 0%, rgba(239, 68, 68, 0.1) 100%);
      color: #f87171;
      border: 1px solid rgba(239, 68, 68, 0.35);
      box-shadow: 0 0 12px rgba(239, 68, 68, 0.15);
    }

    // For strategy duration comparison
    &.delta--negative {
      background: linear-gradient(135deg, rgba(16, 185, 129, 0.2) 0%, rgba(16, 185, 129, 0.1) 100%);
      color: #34d399;
      border: 1px solid rgba(16, 185, 129, 0.35);
    }

    &.delta--positive {
      background: linear-gradient(135deg, rgba(239, 68, 68, 0.2) 0%, rgba(239, 68, 68, 0.1) 100%);
      color: #f87171;
      border: 1px solid rgba(239, 68, 68, 0.35);
    }
  }

  // Strategy section rows
  .strategy-section-row {
    background: rgba(255,255,255,0.02);
    border-top: 1px solid rgba(255,255,255,0.08);
  }

  .strategy-section-label {
    font-size: 10px;
    font-weight: 700;
    color: rgba(255,255,255,0.4);
    text-transform: uppercase;
    letter-spacing: 1.5px;
    padding: 8px 20px !important;
  }

  .strategy-totale-row {
    background: rgba(59, 130, 246, 0.05);
    border-top: 2px solid rgba(59, 130, 246, 0.2);
  }

  .strategy-totale-data {
    background: rgba(59, 130, 246, 0.03);
  }

  .metric-value--bold {
    font-weight: 800;
    font-size: 17px;
  }
}

// LEGACY: Keep old compare-cards-wrapper for backwards compatibility
.compare-cards-wrapper {
  display: grid;
  grid-template-columns: 1fr 1fr;
  gap: 16px;
  margin-bottom: 20px;
}
.compare-card {
  flex: 1;

  &--a {
    border-color: rgba(#3b82f6, 0.3);
    .ssc-header { border-bottom-color: rgba(#3b82f6, 0.2); }
  }
  &--b {
    border-color: rgba(#8b5cf6, 0.3);
    .ssc-header { border-bottom-color: rgba(#8b5cf6, 0.2); }
  }
}
.ssc-label-a { color: #3b82f6; }
.ssc-label-b { color: #8b5cf6; }
.ssc-table--compact {
  padding: 12px 16px;

  .ssc-table-row {
    padding: 8px 0;
    display: flex;
    justify-content: space-between;
    align-items: center;
  }
  .ssc-td--value {
    font-size: 16px;
  }
}
.laps-section--compare-b {
  margin-top: 20px;
  border-top: 1px solid rgba(#8b5cf6, 0.2);
  padding-top: 20px;
}
.laps-title--b {
  color: #8b5cf6;
}

// 4) THEO BOX - IMPROVED CONTRAST WITH CHIPS
.theo-box { display: flex; gap: 10px; margin-bottom: 16px; flex-wrap: wrap; }
.theo-chip {
  display: flex; flex-direction: column; gap: 2px;
  padding: 8px 12px;
  background: rgba(255,255,255,0.05);
  border: 1px solid rgba(255,255,255,0.1);
  border-radius: 6px;
}
.theo-chip--adj {
  background: rgba($accent-warning, 0.08);
  border-color: rgba($accent-warning, 0.2);
}
.theo-lbl { font-size: 9px; font-weight: 600; text-transform: uppercase; letter-spacing: 0.5px; color: rgba(255,255,255,0.6); }
.theo-val { font-family: var(--rc-font-body); font-variant-numeric: tabular-nums; font-size: 12px; font-weight: 600; color: var(--rc-ink); }

// 5) LIMITED DATA
.limited-data { padding: 10px 14px; background: rgba($accent-warning,0.1); border: 1px solid rgba($accent-warning,0.3); border-radius: 6px; font-size: 12px; color: $accent-warning; margin-bottom: 16px; }

// EMPTY STATE PANEL (when builder is empty - checklist 3️⃣)
.empty-state-panel {
  display: flex;
  align-items: center;
  justify-content: center;
  min-height: 300px;
  padding: 40px;
  background: linear-gradient(145deg, rgba(26, 32, 53, 0.5), rgba(21, 24, 40, 0.5));
  border: 1px solid rgba(255, 255, 255, 0.08);
  border-radius: 12px;
  margin-bottom: 20px;
}

.empty-state-content {
  text-align: center;
}

.empty-state-icon {
  font-size: 48px;
  display: block;
  margin-bottom: 16px;
  opacity: 0.6;
}

.empty-state-title {
  font-family: var(--rc-font-body);
  font-size: 18px;
  font-weight: 600;
  color: rgba(255, 255, 255, 0.8);
  margin: 0 0 8px 0;
}

.empty-state-text {
  font-size: 14px;
  color: rgba(255, 255, 255, 0.5);
  margin: 0;
}

// ========================================
// TEMPI vs TEMPI TEORICI COMPARISON BOX
// ========================================
.times-comparison {
  display: flex; flex-direction: column;
  background: linear-gradient(145deg, #1a2035, #151828);
  border: 1px solid rgba(255,255,255,0.1);
  border-radius: 10px;
  margin-bottom: 20px;
  overflow: hidden;
}

// Weather conditions bar
.tc-conditions {
  display: flex; gap: 24px;
  padding: 10px 20px;
  background: rgba(0,0,0,0.2);
  border-bottom: 1px solid rgba(255,255,255,0.06);
}
.tc-cond-item { display: flex; align-items: center; gap: 6px; }
.tc-cond-icon { font-size: 14px; }
.tc-cond-lbl { font-size: 10px; font-weight: 500; color: rgba(255,255,255,0.4); text-transform: uppercase; }
.tc-cond-val { font-size: 12px; font-weight: 600; color: rgba(255,255,255,0.8); }

// Main comparison content
.tc-main {
  display: grid; grid-template-columns: 1fr auto 1fr auto auto;
  gap: 16px; align-items: start;
  padding: 16px 20px;
}
.tc-column { display: flex; flex-direction: column; gap: 8px; }
.tc-header {
  position: relative;
  font-size: 11px; font-weight: 700;
  text-transform: uppercase; letter-spacing: 1px;
  color: rgba(255,255,255,0.6);
  margin: 0 0 4px 0;
  padding-bottom: 6px;
  border-bottom: 1px solid rgba(255,255,255,0.08);
}
.tc-row { display: flex; align-items: center; gap: 10px; }
.tc-label { font-size: 11px; font-weight: 500; color: rgba(255,255,255,0.5); min-width: 90px; }
.tc-value { font-family: var(--rc-font-body); font-variant-numeric: tabular-nums; font-size: 16px; font-weight: 700; color: var(--rc-ink); }
.tc-dot {
  width: 12px; height: 12px; border-radius: 50%; flex-shrink: 0;
  &.dot--fast { background: $accent-success; box-shadow: 0 0 6px rgba($accent-success, 0.5); }
  &.dot--ok { background: #22c55e; }
  &.dot--margin { background: $accent-warning; }
  &.dot--far { background: #ef4444; }
  &.dot--neutral { background: rgba(255,255,255,0.2); }
}
.tc-divider {
  width: 1px;
  background: linear-gradient(180deg, transparent, rgba(255,255,255,0.15), transparent);
  margin: 0 4px;
}
.tc-delta-box {
  display: flex; flex-direction: column; align-items: center; justify-content: center;
  padding: 12px 16px;
  background: rgba(0,0,0,0.3);
  border-radius: 8px;
  gap: 4px;
  border: 1px solid rgba(255,255,255,0.05);
}
.tc-delta-label { font-size: 10px; font-weight: 600; color: rgba(255,255,255,0.5); letter-spacing: 1px; }
.tc-delta-value {
  font-family: var(--rc-font-body); font-variant-numeric: tabular-nums; font-size: 18px; font-weight: 700;
  &.faster { color: $accent-success; text-shadow: 0 0 8px rgba($accent-success, 0.4); }
  &.ontarget { color: $accent-success; text-shadow: 0 0 8px rgba($accent-success, 0.4); }
  &.close { color: $accent-warning; }
  &.margin { color: #f97316; }
  &.far { color: #ef4444; }
}
// Inline delta (for column layout)
.tc-delta-inline {
  font-family: var(--rc-font-body); font-variant-numeric: tabular-nums; font-size: 14px; font-weight: 700;
  &.faster { color: $accent-success; }
  &.ontarget { color: $accent-success; }
  &.close { color: $accent-warning; }
  &.margin { color: #f97316; }
  &.far { color: #ef4444; }
  &.neutral { color: rgba(255,255,255,0.4); }
}

// ========================================
// STINT DURATION
// ========================================
.tc-duration {
  display: flex; align-items: center; gap: 10px;
  padding: 10px 20px;
  background: rgba(0,0,0,0.1);
  border-top: 1px solid rgba(255,255,255,0.04);
}
.tc-duration-icon { font-size: 14px; }
.tc-duration-label {
  font-size: 10px; font-weight: 700;
  text-transform: uppercase; letter-spacing: 1px;
  color: rgba(255,255,255,0.4);
}
.tc-duration-value {
  font-family: var(--rc-font-body); font-variant-numeric: tabular-nums;
  font-size: 16px; font-weight: 700;
  color: var(--rc-ink);
}
.tc-duration-unit {
  font-size: 10px;
  color: rgba(255,255,255,0.4);
}

// ========================================
// CONSISTENCY STATS - Simplified
// ========================================
.tc-consistency {
  display: flex; align-items: center; gap: 16px;
  padding: 12px 20px;
  background: rgba(0,0,0,0.15);
  border-top: 1px solid rgba(255,255,255,0.06);
}
.tc-cons-title {
  position: relative;
  font-size: 10px; font-weight: 700;
  text-transform: uppercase; letter-spacing: 1px;
  color: rgba(255,255,255,0.4);
  min-width: 70px;
}
.tc-cons-simple { display: flex; align-items: center; gap: 12px; flex: 1; }
.tc-cons-number {
  font-family: var(--rc-font-body); font-variant-numeric: tabular-nums;
  font-size: 16px; font-weight: 700; color: var(--rc-ink);
}
.tc-cons-desc { font-size: 11px; color: rgba(255,255,255,0.5); }
.tc-cons-count {
  font-family: var(--rc-font-body); font-variant-numeric: tabular-nums;
  font-size: 13px; font-weight: 700; color: var(--rc-ink);
  white-space: nowrap;
}
.tc-cons-bar-wide {
  flex: 1; height: 12px; max-width: 140px;
  background: rgba(255,255,255,0.08);
  border-radius: 6px;
  overflow: hidden;
}
.tc-cons-fill {
  height: 100%; border-radius: 6px;
  transition: width 0.3s ease;
  &--target { background: linear-gradient(90deg, #3b82f6, #60a5fa); }
}
.tc-cons-pct {
  font-family: var(--rc-font-body); font-variant-numeric: tabular-nums;
  font-size: 14px; font-weight: 700; color: #3b82f6;
}
// Target time display
.tc-target-time {
  display: flex; align-items: center; gap: 8px;
  margin-top: 6px;
}
.tc-target-label {
  font-size: 10px; font-weight: 600;
  text-transform: uppercase; letter-spacing: 0.5px;
  color: rgba(255,255,255,0.5);
}
.tc-target-value {
  font-family: var(--rc-font-body); font-variant-numeric: tabular-nums;
  font-size: 13px; font-weight: 600;
  color: #10b981;
}
// Toggle switch for chart visualization
.tc-toggle {
  display: flex; align-items: center; gap: 6px;
  cursor: pointer;
  input { display: none; }
}
.tc-toggle-slider {
  width: 32px; height: 18px;
  background: rgba(255,255,255,0.1);
  border-radius: 9px;
  position: relative;
  transition: background 0.2s ease;
  &::after {
    content: '';
    position: absolute;
    width: 14px; height: 14px;
    background: rgba(255,255,255,0.5);
    border-radius: 50%;
    top: 2px; left: 2px;
    transition: all 0.2s ease;
  }
  input:checked + & {
    background: rgba(16, 185, 129, 0.4);
    &::after {
      left: 16px;
      background: #10b981;
    }
  }
}
.tc-toggle-label { font-size: 10px; color: rgba(255,255,255,0.4); }
.tc-toggles-row { display: flex; gap: 16px; align-items: center; }

// Validity section
.tc-validity {
  display: flex; align-items: center; gap: 16px;
  padding: 10px 20px;
  background: rgba(0,0,0,0.1);
  border-top: 1px solid rgba(255,255,255,0.04);
}
.tc-cons-fill--validity { background: linear-gradient(90deg, #22c55e, #4ade80); }
.tc-cons-pct--warning { color: #ef4444 !important; }
.tc-invalid-badge {
  display: flex; align-items: center; gap: 6px;
  font-size: 11px; color: #ef4444;
  padding: 4px 10px;
  background: rgba(239, 68, 68, 0.1);
  border-radius: 4px;
}
.tc-invalid-dot {
  width: 8px; height: 8px;
  background: #ef4444;
  border-radius: 50%;
}

// CHART - IMPROVED CONTRAST
.chart-section { margin-bottom: 20px; }
.chart-title { font: italic 700 14px 'Racer Display', 'Arial Narrow', sans-serif; color: var(--rc-ink); text-transform: uppercase; letter-spacing: .02em; margin: 0 0 10px 0; }
.chart-wrap { height: 400px; background: rgba(0,0,0,0.25); border-radius: 8px; padding: 12px; }

// LAPS TABLE - IMPROVED CONTRAST
.laps-section { flex: 1; display: flex; flex-direction: column; min-height: 0; }
.laps-header-row { display: flex; justify-content: space-between; align-items: center; margin-bottom: 10px; gap: 12px; }
.laps-title { font: italic 700 14px 'Racer Display', 'Arial Narrow', sans-serif; color: var(--rc-ink); text-transform: uppercase; letter-spacing: .02em; margin: 0; }

// A|B TABS
.laps-tabs { display: flex; gap: 4px; }
// PIP-618: Sessione / Telemetria, selettore .rc-switch del tema (lo stesso di Focus / Completa): qui solo il margine.
.detail-tabs { margin: 0 0 12px; }
// Schede del confronto: interruttori rc-btn--toggle (tema racing), qui solo il colore di ciascuna.
.lap-tab { min-height: 30px; font-size: 12px; }
.lap-tab--compare { --rc-toggle-color: #ffffff; }
.lap-tab--a { --rc-toggle-color: #3b82f6; }
.lap-tab--b { --rc-toggle-color: #8b5cf6; }

.toggle-btn { padding: 5px 10px; background: rgba(255,255,255,0.05); border: 1px solid rgba(255,255,255,0.1); border-radius: 4px; font-size: 10px; color: rgba(255,255,255,0.6); cursor: pointer; &:hover { color: var(--rc-ink); } }
.laps-table-wrap { flex: 1; overflow-y: auto; background: rgba(0,0,0,0.25); border-radius: 8px; }
.laps-table { width: 100%; border-collapse: collapse; font-size: 11px; }
.laps-table th { padding: 10px 12px; background: rgba(255,255,255,0.06); color: rgba(255,255,255,0.7); font-weight: 600; text-transform: uppercase; font-size: 10px; letter-spacing: 0.5px; text-align: left; position: sticky; top: 0; }
.laps-table td { padding: 10px 12px; border-bottom: 1px solid rgba(255,255,255,0.04); color: var(--rc-ink); } // Bright white for active rows
.laps-table .time { font-family: var(--rc-font-body); font-variant-numeric: tabular-nums; color: var(--rc-ink); font-weight: 600; }

// Delta column with colored badge-style backgrounds
.laps-table .delta {
  font-family: var(--rc-font-body); font-variant-numeric: tabular-nums;
  font-weight: 600;
  font-size: 10px;
  margin-top: 8px;

  // Wrapper styling - badge appearance
  span, & {
    display: inline-block;
    padding: 4px 8px;
    border-radius: 4px;
    min-width: 60px;
    text-align: center;
  }

  // Green: faster than target
  &.delta--faster, &.delta--ontarget {
    background: rgba(16, 185, 129, 0.15);
    color: #10b981;
    border: 1px solid rgba(16, 185, 129, 0.25);
  }

  // Yellow: close to target
  &.delta--close {
    background: rgba(234, 179, 8, 0.15);
    color: #eab308;
    border: 1px solid rgba(234, 179, 8, 0.25);
  }

  // Orange: within margin
  &.delta--margin {
    background: rgba(249, 115, 22, 0.15);
    color: #f97316;
    border: 1px solid rgba(249, 115, 22, 0.25);
  }

  // An invalid lap faster than the best: neither slower nor a gain
  &.delta--neutral { color: var(--rc-ink-muted); }

  // Red: far from target
  &.delta--far {
    background: rgba(239, 68, 68, 0.15);
    color: #ef4444;
    border: 1px solid rgba(239, 68, 68, 0.25);
  }
}
.laps-table .sector { font-family: var(--rc-font-body); font-variant-numeric: tabular-nums; font-size: 10px; color: rgba(255,255,255,0.8); }
.laps-table .sector--best { color: #e040fb; font-weight: 700; }
.laps-table tr.lap-best .time { color: #e040fb; font-weight: 700; }
.laps-table .stato { text-align: center; }

// Badge styles for status column
.badge {
  display: inline-block;
  padding: 2px 6px;
  border-radius: 4px;
  font-size: 9px;
  font-weight: 700;
  letter-spacing: 0.5px;
  text-transform: uppercase;

  &--valid {
    background: rgba(16, 185, 129, 0.2);
    color: #10b981;
    border: 1px solid rgba(16, 185, 129, 0.3);
  }

  &--invalid {
    background: rgba(239, 68, 68, 0.2);
    color: #ef4444;
    border: 1px solid rgba(239, 68, 68, 0.3);
  }

  &--pit {
    background: rgba(245, 158, 11, 0.2);
    color: #f59e0b;
    border: 1px solid rgba(245, 158, 11, 0.3);
  }
}

// PIT lap: muted row appearance
.laps-table tr.lap-pit {
  td { color: rgba(255,255,255,0.5); }
  .time { color: rgba(255,255,255,0.5); }
}

// Excluded lap: very dimmed, appears disabled
.laps-table tr.lap-excluded {
  background: rgba(0,0,0,0.3);
  td {
    color: rgba(255,255,255,0.25) !important;
    text-decoration: line-through;
    text-decoration-color: rgba(255,255,255,0.15);
  }
  .time { color: rgba(255,255,255,0.25) !important; }
  .delta { opacity: 0.3; }
}

// GRIP LEGEND
.grip-legend {
  display: flex; align-items: center; gap: 16px;
  margin-top: 12px; padding: 8px 12px;
  background: rgba(0,0,0,0.2);
  border-radius: 6px;
}
.grip-legend-title {
  font-size: 10px; font-weight: 600;
  text-transform: uppercase; letter-spacing: 0.5px;
  color: rgba(255,255,255,0.5);
}
.grip-legend-item { display: flex; align-items: center; gap: 6px; }
.grip-legend-dot {
  width: 10px; height: 10px;
  border-radius: 50%;
}
.grip-legend-label {
  font-size: 11px; font-weight: 500; color: rgba(255,255,255,0.8);
}
.grip-legend-laps {
  font-size: 10px; color: rgba(255,255,255,0.4);
  font-family: var(--rc-font-body); font-variant-numeric: tabular-nums;
}

// RESPONSIVE
@media (max-width: 1000px) {
  .master-detail { grid-template-columns: 1fr; grid-template-rows: auto 1fr; }
  .master { max-height: 220px; }
  .stint-item { grid-template-columns: 32px 32px 1fr auto; }
  .stint-fuel, .stint-laps, .stint-avg { display: none; }
  .stint-header { grid-template-columns: 32px 32px 1fr auto; }
  .sh-fuel, .sh-laps, .sh-avg { display: none; }
}

// ========================================
// CHART TOOLBAR
// ========================================

// === HIERARCHY SPACING: Chart Section ===
// Creates visual separation between KPI (Livello 1) and Chart (Livello 2)
.chart-section {
  margin-top: 32px; // Stacco dal blocco KPI sopra
  padding-top: 24px;
  border-top: 1px solid rgba(255,255,255,0.06);
}

// === HIERARCHY SPACING: Laps Table Section ===
// Creates visual separation between Chart (Livello 2) and Table (Livello 3)
.laps-section {
  margin-top: 40px; // Stacco forte dal grafico
  padding-top: 24px;
  border-top: 1px solid rgba(255,255,255,0.08);
}

.chart-header-row {
  display: flex;
  justify-content: space-between;
  align-items: center;
  margin-bottom: 12px;
}

.chart-toolbar {
  display: flex;
  align-items: center;
  gap: 6px;
  padding: 6px 10px;
  background: rgba(255,255,255,0.06);
  border: 1px solid rgba(255,255,255,0.1);
  border-radius: 8px;
}

.toolbar-btn {
  display: flex;
  align-items: center;
  justify-content: center;
  width: 34px;
  height: 34px;
  background: rgba(255,255,255,0.04);
  border: 1px solid rgba(255,255,255,0.08);
  border-radius: 6px;
  color: rgba(255,255,255,0.5);
  cursor: pointer;
  transition: all 0.15s;

  svg { width: 16px; height: 16px; }

  &:hover {
    background: rgba(255,255,255,0.12);
    border-color: rgba(255,255,255,0.2);
    color: var(--rc-ink);
  }

  &--active {
    background: rgba($racing-red, 0.2);
    border-color: rgba($racing-red, 0.4);
    color: $racing-red;
  }
}

.toolbar-divider {
  width: 1px;
  height: 22px;
  background: rgba(255,255,255,0.15);
  margin: 0 4px;
}

// ========================================
// LAP MANAGER PANEL
// ========================================
.lap-manager {
  padding: 16px;
  margin-bottom: 12px;
  background: rgba(255,255,255,0.02);
  border: 1px solid rgba(255,255,255,0.08);
  border-radius: 10px;
}

.lap-manager-header {
  display: flex;
  justify-content: space-between;
  align-items: center;
  margin-bottom: 12px;
}

// Lap manager sections for A and B
.lap-manager-section {
  &:not(:last-child) {
    margin-bottom: 16px;
    padding-bottom: 16px;
    border-bottom: 1px solid rgba(255,255,255,0.08);
  }

  &--b {
    .lap-manager-title { color: #a78bfa; }
  }
}

.lap-manager-title {
  font-size: 12px;
  font-weight: 600;
  color: rgba(255,255,255,0.7);
  text-transform: uppercase;
  letter-spacing: 0.5px;
}

.lap-manager-reset {
  padding: 4px 10px;
  background: rgba($racing-red, 0.1);
  border: 1px solid rgba($racing-red, 0.3);
  border-radius: 4px;
  color: $racing-red;
  font-size: 11px;
  font-weight: 500;
  cursor: pointer;
  transition: all 0.15s;

  &:hover:not(:disabled) {
    background: rgba($racing-red, 0.2);
  }

  &:disabled {
    opacity: 0.4;
    cursor: not-allowed;
  }
}

.lap-manager-grid {
  display: flex;
  flex-wrap: wrap;
  gap: 6px;
}

.lap-toggle-btn {
  display: flex;
  align-items: center;
  justify-content: center;
  min-width: 36px;
  height: 32px;
  padding: 0 8px;
  background: rgba(59, 130, 246, 0.15);
  border: 1px solid rgba(59, 130, 246, 0.4);
  border-radius: 6px;
  color: #3b82f6;
  font-size: 12px;
  font-weight: 600;
  font-family: var(--rc-font-body); font-variant-numeric: tabular-nums;
  cursor: pointer;
  transition: all 0.15s;

  &:hover {
    background: rgba(59, 130, 246, 0.25);
    transform: scale(1.05);
  }

  // Invalid lap
  &--invalid {
    background: rgba(239, 68, 68, 0.15);
    border-color: rgba(239, 68, 68, 0.4);
    color: #ef4444;
  }

  // Pit lap
  &--pit {
    background: rgba(107, 114, 128, 0.15);
    border-color: rgba(107, 114, 128, 0.4);
    color: #6b7280;
  }

  // Excluded state
  &--excluded {
    background: rgba(255,255,255,0.05);
    border-color: rgba(255,255,255,0.15);
    color: rgba(255,255,255,0.3);
    text-decoration: line-through;

    &:hover {
      background: rgba(255,255,255,0.1);
    }
  }

  // Stint B buttons (purple)
  &--b {
    background: rgba(139, 92, 246, 0.15);
    border-color: rgba(139, 92, 246, 0.4);
    color: #8b5cf6;

    &:hover {
      background: rgba(139, 92, 246, 0.25);
    }
  }
}

.lap-manager-info {
  margin-top: 10px;
  padding-top: 10px;
  border-top: 1px solid rgba(255,255,255,0.08);
  font-size: 11px;
  color: rgba(255,255,255,0.5);
}

// Multi-stint group container
.lap-manager-stint-group {
  margin-bottom: 12px;

  &:last-child {
    margin-bottom: 0;
  }
}

.lap-manager-stint-header {
  font-size: 11px;
  font-weight: 600;
  color: rgba(96, 165, 250, 0.9);
  margin-bottom: 6px;
  padding: 4px 8px;
  background: rgba(59, 130, 246, 0.1);
  border-left: 2px solid rgba(59, 130, 246, 0.5);
  border-radius: 0 4px 4px 0;

  &--b {
    color: rgba(192, 132, 252, 0.9);
    background: rgba(139, 92, 246, 0.1);
    border-left-color: rgba(139, 92, 246, 0.5);
  }
}

// ========================================
// EXCLUDED TABLE ROW
// ========================================
.laps-table tbody tr.excluded {
  opacity: 0.35;

  td {
    background: rgba(255,255,255,0.02) !important;
  }
}

// ========================================
// STINT STATS CARD - Racing Telemetry Style
// ========================================
.stint-stats-card {
  background: linear-gradient(165deg, #12151f 0%, #0d1018 50%, #151821 100%);
  border: 1px solid rgba(255,255,255,0.08);
  border-radius: 4px;
  margin-bottom: 24px;
  overflow: hidden;
  position: relative;
  box-shadow:
    0 4px 20px rgba(0,0,0,0.4),
    inset 0 1px 0 rgba(255,255,255,0.05);

  // Red racing stripe on left
  &::before {
    content: '';
    position: absolute;
    left: 0;
    top: 0;
    bottom: 0;
    width: 4px;
    background: linear-gradient(180deg, #ef4444 0%, #dc2626 50%, #b91c1c 100%);
  }
}

// Header row - Racing HUD style
.ssc-header {
  display: flex;
  justify-content: space-between;
  align-items: center;
  padding: 14px 24px 14px 28px;
  background: linear-gradient(90deg, rgba(239,68,68,0.08) 0%, rgba(0,0,0,0.3) 30%, rgba(0,0,0,0.25) 100%);
  border-bottom: 2px solid rgba(239,68,68,0.3);
}
.ssc-header-left {
  display: flex;
  align-items: center;
  gap: 20px;
}
.ssc-condition-text {
  display: flex;
  align-items: center;
  gap: 6px;
}
.ssc-cond-lbl {
  font-size: 10px;
  font-weight: 600;
  text-transform: uppercase;
  letter-spacing: 0.5px;
  color: rgba(255,255,255,0.4);
}
.ssc-cond-val {
  font-size: 13px;
  font-weight: 600;
  color: rgba(255,255,255,0.8);
}
.ssc-stint-label {
  font-size: 15px;
  font-weight: 700;
  color: var(--rc-ink);
  letter-spacing: 0.5px;
}
.ssc-header-divider {
  color: rgba(255,255,255,0.2);
  font-weight: 300;
  margin: 0 4px;
}
.ssc-duration {
  font-size: 14px;
  font-weight: 500;
  color: rgba(255,255,255,0.5);
}
.ssc-duration-label {
  font-size: 13px;
  font-weight: 500;
  color: rgba(255,255,255,0.6);
}
.ssc-reference-label {
  padding: 4px 8px;
  border: 1px solid rgba(59, 130, 246, 0.28);
  border-radius: 4px;
  background: rgba(59, 130, 246, 0.09);
  color: rgba(191, 219, 254, 0.9);
  font-size: 11px;
  font-weight: 700;
  letter-spacing: 0.2px;
  white-space: nowrap;
}
.ssc-theory-meta {
  display: flex;
  flex-wrap: wrap;
  gap: 8px;
  margin: 10px 0 12px;
}
.ssc-theory-pill {
  display: inline-flex;
  align-items: center;
  min-height: 24px;
  max-width: 100%;
  padding: 4px 8px;
  border: 1px solid rgba(250, 204, 21, 0.24);
  border-radius: 4px;
  background: rgba(250, 204, 21, 0.08);
  color: rgba(254, 240, 138, 0.92);
  font-size: 11px;
  font-weight: 650;
  line-height: 1.35;
}
.ssc-header-right {
  display: flex;
  align-items: center;
  gap: 20px;
}
.ssc-condition {
  display: flex;
  align-items: center;
  gap: 6px;
  font-size: 13px;
  color: rgba(255,255,255,0.7);
}
.ssc-cond-icon {
  width: 16px;
  height: 16px;
  stroke: rgba(255,255,255,0.5);
}
.ssc-best-badge {
  padding: 4px 10px;
  background: linear-gradient(135deg, #a855f7, #7c3aed);
  border-radius: 6px;
  font-size: 12px;
  font-weight: 600;
  color: var(--rc-ink);
}

// Target row
.ssc-target-row {
  display: flex;
  justify-content: space-between;
  align-items: center;
  padding: 14px 24px;
  background: rgba(0,0,0,0.15);
  border-bottom: 1px solid rgba(255,255,255,0.06);
}
.ssc-target-left {
  display: flex;
  align-items: center;
  gap: 12px;
}
.ssc-target-label {
  font-size: 11px;
  font-weight: 600;
  text-transform: uppercase;
  letter-spacing: 1px;
  color: rgba(255,255,255,0.5);
}
.ssc-target-value {
  font-family: var(--rc-font-body); font-variant-numeric: tabular-nums;
  font-size: 18px;
  font-weight: 700;
  color: var(--rc-ink);
}

// Target section below table (separated)
.ssc-target-section {
  padding: 16px 24px;
  background: rgba(0,0,0,0.12);
  border-top: 1px solid rgba(255,255,255,0.08);
}
.ssc-target-row-bottom {
  display: flex;
  align-items: center;
  gap: 14px;
}

// Data table - Racing HUD
.ssc-table {
  padding: 20px 28px;
}
.ssc-table-header {
  display: grid;
  grid-template-columns: 95px 1fr 1fr 100px;
  gap: 12px;
  padding: 0 0 12px 0;
  border-bottom: 2px solid rgba(239,68,68,0.2);
  margin-bottom: 8px;
}
.ssc-th {
  font-size: 12px;
  font-weight: 800;
  text-transform: uppercase;
  letter-spacing: 1px;
  color: rgba(255,255,255,0.85);
}
.ssc-th--theo {
  display: flex;
  align-items: center;
  gap: 6px;
}
.theo-info {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  width: 16px;
  height: 16px;
  font-size: 11px;
  font-weight: 700;
  background: rgba(239,68,68,0.3);
  color: rgba(255,255,255,0.9);
  border-radius: 50%;
  cursor: help;
  transition: all 0.2s ease;

  &:hover {
    background: rgba(239,68,68,0.6);
    transform: scale(1.1);
  }
}
.ssc-table-row {
  display: grid;
  grid-template-columns: 95px 1fr 1fr 100px;
  gap: 12px;
  padding: 10px 0;
  border-bottom: 1px solid rgba(255,255,255,0.04);
  transition: background 0.15s ease;
  align-items: center;

  &:hover {
    background: rgba(239,68,68,0.03);
  }

  &:last-child {
    border-bottom: none;
  }
}
.ssc-td {
  display: flex;
  align-items: center;

  &--label {
    font-size: 11px;
    font-weight: 800;
    color: rgba(255,255,255,0.7);
    text-transform: uppercase;
    letter-spacing: 1px;
  }
  &--value {
    font-family: var(--rc-font-body); font-variant-numeric: tabular-nums;
    font-size: 17px;
    font-weight: 700;
    color: var(--rc-ink);
    text-shadow: 0 0 20px rgba(255,255,255,0.1);
  }
  &--warning {
    font-size: 11px;
    font-weight: 600;
    color: rgba(234, 179, 8, 0.8);
    text-shadow: none;
  }
  &--theo {
    color: rgba(255,255,255,0.5);
    font-size: 15px;
  }
  &--laps {
    font-size: 13px;
    font-weight: 700;
    color: var(--rc-ink);
  }
  &--compact {
    font-family: var(--rc-font-body); font-variant-numeric: tabular-nums;
    font-size: 13px;
    font-weight: 600;
    color: var(--rc-ink);
  }
}
.compact-sep {
  color: rgba(255,255,255,0.3);
  margin: 0 6px;
}
// Stint separator for multi-stint comparison - sim racing style
.ssc-stint-separator {
  display: grid;
  grid-template-columns: 80px 1fr 1fr 80px;
  align-items: center;
  padding: 10px 0 8px;
  margin-top: 16px;
  background: linear-gradient(90deg, rgba(59,130,246,0.15) 0%, rgba(59,130,246,0.05) 50%, transparent 100%);
  border-left: 3px solid rgba(59,130,246,0.8);
  position: relative;

  span {
    font-size: 11px;
    font-weight: 800;
    text-transform: uppercase;
    letter-spacing: 1.5px;
    color: rgba(59,130,246,0.9);
    padding-left: 12px;
  }

  // Show which strategy has this stint
  &::after {
    content: '';
    position: absolute;
    right: 0;
    top: 0;
    bottom: 0;
    width: 50%;
    background: linear-gradient(90deg, transparent 0%, rgba(255,255,255,0.02) 100%);
    pointer-events: none;
  }

  &--total {
    background: linear-gradient(90deg, rgba(245,158,11,0.15) 0%, rgba(245,158,11,0.05) 50%, transparent 100%);
    border-left: 3px solid rgba(245,158,11,0.8);
    margin-top: 20px;

    span {
      color: rgba(245,158,11,0.95);
      font-size: 10px;
    }

    &::after {
      display: none;
    }
  }
}
.ssc-table-row--total {
  .ssc-td--value {
    font-size: 18px;
    color: rgba(245,158,11,0.95);
    font-weight: 800;
  }
}
// Duration unit label (min)
.duration-unit {
  font-size: 10px;
  font-weight: 600;
  color: rgba(255,255,255,0.4);
  margin-left: 4px;
  text-transform: lowercase;
}
// Fixed width for delta boxes
.ssc-delta {
  font-family: var(--rc-font-body); font-variant-numeric: tabular-nums;
  font-size: 14px;
  font-weight: 700;
  padding: 3px 10px;
  border-radius: 4px;
  background: transparent;
  min-width: 70px;
  text-align: center;
  display: inline-block;

  &.faster, &.ontarget {
    color: $accent-success;
    border: 1px solid rgba($accent-success, 0.5);
  }
  &.close {
    color: #eab308;
    border: 1px solid rgba(234, 179, 8, 0.5);
  }
  &.margin {
    color: #f97316;
    border: 1px solid rgba(249, 115, 22, 0.5);
  }
  &.far {
    color: #ef4444;
    border: 1px solid rgba(239, 68, 68, 0.5);
  }
  &--na, &--empty {
    color: rgba(255,255,255,0.3);
    border: 1px solid rgba(255,255,255,0.1);
    min-width: 70px;
  }
}

// Progress section
.ssc-progress-section {
  padding: 12px 24px;
  background: rgba(0,0,0,0.1);
  border-top: 1px solid rgba(255,255,255,0.06);
  display: flex;
  flex-direction: column;
  gap: 10px;
}
.ssc-progress-row {
  display: flex;
  align-items: center;
  gap: 16px;
}
.ssc-progress-label {
  display: flex;
  align-items: center;
  gap: 10px;
  min-width: 160px;
}
.ssc-progress-title {
  font-size: 12px;
  font-weight: 700;
  text-transform: uppercase;
  letter-spacing: 0.5px;
  color: rgba(255,255,255,0.7);
}
.ssc-progress-count {
  font-family: var(--rc-font-body); font-variant-numeric: tabular-nums;
  font-size: 13px;
  font-weight: 600;
  color: var(--rc-ink);
}
.ssc-progress-bar {
  flex: 1;
  height: 6px;
  max-width: 200px;
  background: rgba(255,255,255,0.08);
  border-radius: 3px;
  overflow: hidden;
  display: flex;
}
.ssc-progress-fill {
  height: 100%;
  border-radius: 5px;
  transition: width 0.3s ease;

  &--valid {
    background: #10b981;
  }
}
.ssc-progress-invalid {
  height: 100%;
  background: rgba(239, 68, 68, 0.4);
}
.ssc-progress-pct {
  font-family: var(--rc-font-body); font-variant-numeric: tabular-nums;
  font-size: 14px;
  font-weight: 700;
  min-width: 50px;
  text-align: right;
}
.ssc-invalid-tag {
  display: flex;
  align-items: center;
  gap: 6px;
  font-size: 12px;
  color: #ef4444;
  margin-left: auto;
}
.ssc-invalid-dot {
  width: 8px;
  height: 8px;
  border-radius: 50%;
  background: #ef4444;
}

// Layout Mode Switcher Buttons
.layout-switcher {
  position: absolute;
  top: 8px;
  right: 8px;
  display: flex;
  gap: 4px;
  z-index: 10;
}
.layout-btn {
  width: 24px;
  height: 24px;
  border: 1px solid rgba(255,255,255,0.15);
  background: rgba(0,0,0,0.3);
  color: rgba(255,255,255,0.5);
  font-size: 11px;
  font-weight: 600;
  border-radius: 4px;
  cursor: pointer;
  transition: all 0.15s ease;

  &:hover {
    background: rgba(255,255,255,0.1);
    color: rgba(255,255,255,0.8);
  }
  &.active {
    background: rgba(139, 92, 246, 0.3);
    border-color: rgba(139, 92, 246, 0.6);
    color: #a78bfa;
  }
}

// Racing Theme Switcher
.racing-theme-switcher {
  position: absolute;
  top: 8px;
  right: 8px;
  display: flex;
  gap: 4px;
  z-index: 10;
}
.theme-btn {
  width: 16px;
  height: 16px;
  border: 2px solid rgba(255,255,255,0.2);
  border-radius: 50%;
  cursor: pointer;
  transition: all 0.15s ease;

  &:hover {
    transform: scale(1.2);
    border-color: rgba(255,255,255,0.5);
  }
  &.active {
    border-color: var(--rc-ink);
    box-shadow: 0 0 8px currentColor;
  }

  &--red { background: linear-gradient(135deg, #ef4444, #dc2626); }
  &--gold { background: linear-gradient(135deg, #f59e0b, #d97706); }
  &--lime { background: linear-gradient(135deg, #84cc16, #65a30d); }
  &--cyan { background: linear-gradient(135deg, #06b6d4, #0891b2); }
  &--orange { background: linear-gradient(135deg, #f97316, #ea580c); }
  &--purple { background: linear-gradient(135deg, #a855f7, #9333ea); }
  &--blue { background: linear-gradient(135deg, #3b82f6, #2563eb); }
  &--white { background: linear-gradient(135deg, #f8fafc, #e2e8f0); }
}

// ═══════════════════════════════════════════
// RACING THEME VARIANTS
// ═══════════════════════════════════════════

// RED Theme (Default - Ferrari/F1 style)
.racing-theme--red {
  &::before {
    background: linear-gradient(180deg, #ef4444 0%, #dc2626 50%, #b91c1c 100%);
  }
  .ssc-header {
    background: linear-gradient(90deg, rgba(239,68,68,0.08) 0%, rgba(0,0,0,0.3) 30%, rgba(0,0,0,0.25) 100%);
    border-bottom-color: rgba(239,68,68,0.3);
  }
  .ssc-table-header {
    border-bottom-color: rgba(239,68,68,0.2);
  }
  .ssc-th {
    color: rgba(239,68,68,0.7);
  }
  .ssc-table-row:hover {
    background: rgba(239,68,68,0.03);
  }
}

// GOLD Theme (GT/Lamborghini style)
.racing-theme--gold {
  &::before {
    background: linear-gradient(180deg, #f59e0b 0%, #d97706 50%, #b45309 100%);
  }
  .ssc-header {
    background: linear-gradient(90deg, rgba(245,158,11,0.08) 0%, rgba(0,0,0,0.3) 30%, rgba(0,0,0,0.25) 100%);
    border-bottom-color: rgba(245,158,11,0.35);
  }
  .ssc-table-header {
    border-bottom-color: rgba(245,158,11,0.25);
  }
  .ssc-table-row:hover {
    background: rgba(245,158,11,0.03);
  }
}

// LIME Theme (Monster/Kawasaki style)
.racing-theme--lime {
  &::before {
    background: linear-gradient(180deg, #84cc16 0%, #65a30d 50%, #4d7c0f 100%);
  }
  .ssc-header {
    background: linear-gradient(90deg, rgba(132,204,22,0.06) 0%, rgba(0,0,0,0.3) 30%, rgba(0,0,0,0.25) 100%);
    border-bottom-color: rgba(132,204,22,0.35);
  }
  .ssc-table-header {
    border-bottom-color: rgba(132,204,22,0.25);
  }
  .ssc-th {
    color: rgba(132,204,22,0.75);
  }
  .ssc-table-row:hover {
    background: rgba(132,204,22,0.03);
  }
}

// CYAN Theme (Cyber/Futuristic racing)
.racing-theme--cyan {
  &::before {
    background: linear-gradient(180deg, #06b6d4 0%, #0891b2 50%, #0e7490 100%);
  }
  .ssc-header {
    background: linear-gradient(90deg, rgba(6,182,212,0.06) 0%, rgba(0,0,0,0.3) 30%, rgba(0,0,0,0.25) 100%);
    border-bottom-color: rgba(6,182,212,0.35);
  }
  .ssc-table-header {
    border-bottom-color: rgba(6,182,212,0.25);
  }
  .ssc-th {
    color: rgba(6,182,212,0.75);
  }
  .ssc-table-row:hover {
    background: rgba(6,182,212,0.03);
  }
}

// ORANGE Theme (McLaren/KTM style)
.racing-theme--orange {
  &::before {
    background: linear-gradient(180deg, #f97316 0%, #ea580c 50%, #c2410c 100%);
  }
  .ssc-header {
    background: linear-gradient(90deg, rgba(249,115,22,0.08) 0%, rgba(0,0,0,0.3) 30%, rgba(0,0,0,0.25) 100%);
    border-bottom-color: rgba(249,115,22,0.35);
  }
  .ssc-table-header {
    border-bottom-color: rgba(249,115,22,0.25);
  }
  .ssc-th {
    color: rgba(249,115,22,0.75);
  }
  .ssc-table-row:hover {
    background: rgba(249,115,22,0.03);
  }
}

// PURPLE Theme (Porsche/Infiniti style)
.racing-theme--purple {
  &::before {
    background: linear-gradient(180deg, #a855f7 0%, #9333ea 50%, #7e22ce 100%);
  }
  .ssc-header {
    background: linear-gradient(90deg, rgba(168,85,247,0.06) 0%, rgba(0,0,0,0.3) 30%, rgba(0,0,0,0.25) 100%);
    border-bottom-color: rgba(168,85,247,0.35);
  }
  .ssc-table-header {
    border-bottom-color: rgba(168,85,247,0.25);
  }
  .ssc-th {
    color: rgba(168,85,247,0.75);
  }
  .ssc-table-row:hover {
    background: rgba(168,85,247,0.03);
  }
}

// BLUE Theme (Alpine/Subaru style)
.racing-theme--blue {
  &::before {
    background: linear-gradient(180deg, #3b82f6 0%, #2563eb 50%, #1d4ed8 100%);
  }
  .ssc-header {
    background: linear-gradient(90deg, rgba(59,130,246,0.06) 0%, rgba(0,0,0,0.3) 30%, rgba(0,0,0,0.25) 100%);
    border-bottom-color: rgba(59,130,246,0.35);
  }
  .ssc-table-header {
    border-bottom-color: rgba(59,130,246,0.25);
  }
  .ssc-th {
    color: rgba(59,130,246,0.75);
  }
  .ssc-table-row:hover {
    background: rgba(59,130,246,0.03);
  }
}

// WHITE Theme (Mercedes/Audi style)
.racing-theme--white {
  &::before {
    background: linear-gradient(180deg, #f8fafc 0%, #e2e8f0 50%, #cbd5e1 100%);
  }
  .ssc-header {
    background: linear-gradient(90deg, rgba(248,250,252,0.06) 0%, rgba(0,0,0,0.3) 30%, rgba(0,0,0,0.25) 100%);
    border-bottom-color: rgba(248,250,252,0.25);
  }
  .ssc-table-header {
    border-bottom-color: rgba(248,250,252,0.15);
  }
  .ssc-th {
    color: rgba(248,250,252,0.7);
  }
  .ssc-table-row:hover {
    background: rgba(248,250,252,0.03);
  }
}

// ═══════════════════════════════════════════
// LAYOUT 1: Perfect Layout (Hybrid)
// ═══════════════════════════════════════════
.perfect-layout-body {
  padding: 12px 16px;
  display: flex;
  flex-direction: column;
  gap: 8px;
}
.perfect-compare-row {
  display: flex;
  align-items: center;
  gap: 10px;
  padding: 8px 12px;
  background: rgba(0,0,0,0.2);
  border-radius: 6px;
  border: 1px solid rgba(255,255,255,0.06);
}
.perfect-metric-label {
  font-size: 11px;
  font-weight: 700;
  color: rgba(255,255,255,0.6);
  text-transform: uppercase;
  min-width: 40px;
}
.perfect-metric-value {
  font-family: var(--rc-font-body); font-variant-numeric: tabular-nums;
  font-size: 16px;
  font-weight: 700;
  color: var(--rc-ink);
  min-width: 80px;
}
.perfect-vs-label {
  font-size: 10px;
  font-weight: 500;
  color: rgba(255,255,255,0.4);
  font-style: italic;
}
.perfect-theo-value {
  font-family: var(--rc-font-body); font-variant-numeric: tabular-nums;
  font-size: 14px;
  color: rgba(255,255,255,0.55);
  min-width: 80px;
}
.perfect-arrow {
  font-size: 14px;
  color: rgba(255,255,255,0.35);
  margin: 0 4px;
}
.perfect-delta-label {
  font-size: 12px;
  font-weight: 600;
  color: rgba(255,255,255,0.5);
}
.perfect-target-row {
  display: flex;
  align-items: center;
  gap: 12px;
  padding: 6px 12px;
  border-top: 1px dashed rgba(255,255,255,0.1);
  margin-top: 4px;
}
.perfect-target-value {
  font-family: var(--rc-font-body); font-variant-numeric: tabular-nums;
  font-size: 14px;
  font-weight: 600;
  color: rgba(255,255,255,0.7);
}
.perfect-footer {
  display: flex;
  flex-wrap: wrap;
  gap: 16px;
  padding: 10px 16px;
  background: rgba(0,0,0,0.1);
  border-top: 1px solid rgba(255,255,255,0.06);
}
.perfect-progress-item {
  display: flex;
  align-items: center;
  gap: 8px;
  flex: 1;
  min-width: 200px;
}
.perfect-progress-label {
  font-size: 10px;
  font-weight: 600;
  color: rgba(255,255,255,0.5);
  text-transform: uppercase;
  min-width: 45px;
}
.perfect-progress-count {
  font-family: var(--rc-font-body); font-variant-numeric: tabular-nums;
  font-size: 11px;
  font-weight: 600;
  color: rgba(255,255,255,0.7);
  min-width: 35px;
}
.perfect-progress-pct {
  font-family: var(--rc-font-body); font-variant-numeric: tabular-nums;
  font-size: 13px;
  font-weight: 700;
  min-width: 40px;
  text-align: right;
}

// ═══════════════════════════════════════════
// LAYOUT 2 (Wireframe A): Side-by-Side Comparison
// ═══════════════════════════════════════════
.layout2-compare {
  padding: 12px 16px;
  display: flex;
  flex-direction: column;
  gap: 12px;
}
.layout2-compare-row {
  display: flex;
  align-items: center;
  gap: 12px;
  padding: 10px 14px;
  background: rgba(0,0,0,0.2);
  border-radius: 8px;
  border: 1px solid rgba(255,255,255,0.06);
}
.layout2-compare-left,
.layout2-compare-right {
  display: flex;
  flex-direction: column;
  gap: 2px;
  min-width: 120px;
}
.layout2-compare-label {
  font-size: 10px;
  font-weight: 600;
  color: rgba(255,255,255,0.5);
  text-transform: uppercase;
}
.layout2-compare-value {
  font-family: var(--rc-font-body); font-variant-numeric: tabular-nums;
  font-size: 18px;
  font-weight: 700;
  color: var(--rc-ink);
}
.layout2-compare-value--theo {
  color: rgba(255,255,255,0.6);
}
.layout2-compare-arrow {
  font-size: 18px;
  color: rgba(255,255,255,0.3);
  margin: 0 8px;
}
.layout2-footer {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: 16px;
  padding: 12px 16px;
  background: rgba(0,0,0,0.1);
  border-top: 1px solid rgba(255,255,255,0.06);
}
.layout2-footer-target {
  font-size: 12px;
  font-weight: 600;
  color: rgba(255,255,255,0.7);
}
.layout2-footer-progress {
  display: flex;
  align-items: center;
  gap: 8px;
  font-size: 11px;
  color: rgba(255,255,255,0.6);
}

// ═══════════════════════════════════════════
// LAYOUT 3 (Wireframe B): Card + Arrow Comparison
// ═══════════════════════════════════════════
.layout3-cards {
  display: flex;
  align-items: center;
  justify-content: center;
  gap: 10px;
  padding: 14px 16px;
}
.layout3-cards--secondary {
  padding-top: 0;
}
.layout3-card-box {
  display: flex;
  flex-direction: column;
  align-items: center;
  padding: 12px 16px;
  background: rgba(0,0,0,0.25);
  border: 1px solid rgba(255,255,255,0.1);
  border-radius: 8px;
  min-width: 110px;
}
.layout3-card-box--theo {
  background: rgba(139, 92, 246, 0.1);
  border-color: rgba(139, 92, 246, 0.25);
}
.layout3-card-box--small {
  padding: 8px 12px;
  min-width: 95px;
}
.layout3-card-box--small .layout3-card-title {
  font-size: 9px;
}
.layout3-card-box--small .layout3-card-time {
  font-size: 14px;
}
.layout3-card-title {
  font-size: 10px;
  font-weight: 600;
  color: rgba(255,255,255,0.5);
  text-transform: uppercase;
  margin-bottom: 4px;
}
.layout3-card-time {
  font-family: var(--rc-font-body); font-variant-numeric: tabular-nums;
  font-size: 17px;
  font-weight: 700;
  color: var(--rc-ink);
}
.layout3-arrow {
  font-size: 14px;
  color: rgba(255,255,255,0.35);
  letter-spacing: -2px;
}
.layout3-arrow--small {
  font-size: 11px;
}
.layout3-delta-box {
  display: flex;
  flex-direction: column;
  align-items: center;
  gap: 2px;
  min-width: 70px;
}
.layout3-delta-label {
  font-size: 9px;
  font-weight: 600;
  color: rgba(255,255,255,0.4);
  text-transform: uppercase;
}
.layout3-footer {
  display: flex;
  align-items: center;
  justify-content: center;
  gap: 20px;
  padding: 10px 16px;
  background: rgba(0,0,0,0.1);
  border-top: 1px solid rgba(255,255,255,0.06);
  font-size: 11px;
  color: rgba(255,255,255,0.6);
}

// ═══════════════════════════════════════════
// LAYOUT 4 (Wireframe C): Vertical Two-Column
// ═══════════════════════════════════════════
.layout4-columns {
  display: flex;
  gap: 16px;
  padding: 14px 16px;
  justify-content: center;
}
.layout4-col {
  display: flex;
  flex-direction: column;
  align-items: center;
  padding: 14px 20px;
  background: rgba(0,0,0,0.2);
  border: 1px solid rgba(255,255,255,0.08);
  border-radius: 10px;
  min-width: 150px;
}
.layout4-col-header {
  font-size: 11px;
  font-weight: 700;
  color: rgba(255,255,255,0.6);
  text-transform: uppercase;
  letter-spacing: 1px;
  margin-bottom: 10px;
  padding-bottom: 6px;
  border-bottom: 1px solid rgba(255,255,255,0.1);
  width: 100%;
  text-align: center;
}
.layout4-col-row {
  display: flex;
  justify-content: space-between;
  width: 100%;
  gap: 10px;
  padding: 4px 0;
}
.layout4-col-label {
  font-size: 11px;
  color: rgba(255,255,255,0.5);
}
.layout4-col-value {
  font-family: var(--rc-font-body); font-variant-numeric: tabular-nums;
  font-size: 14px;
  font-weight: 700;
  color: var(--rc-ink);
}
.layout4-col-value--theo {
  color: rgba(255,255,255,0.55);
}
.layout4-col-separator {
  font-size: 16px;
  color: rgba(255,255,255,0.3);
  margin: 4px 0;
}
.layout4-col-delta {
  display: flex;
  align-items: center;
  gap: 8px;
  margin-top: 8px;
  padding-top: 8px;
  border-top: 1px solid rgba(255,255,255,0.08);
  width: 100%;
  justify-content: center;
}
.layout4-col-delta-label {
  font-size: 10px;
  font-weight: 600;
  color: rgba(255,255,255,0.5);
  text-transform: uppercase;
}
.layout4-footer {
  display: flex;
  align-items: center;
  justify-content: center;
  gap: 20px;
  padding: 10px 16px;
  background: rgba(0,0,0,0.1);
  border-top: 1px solid rgba(255,255,255,0.06);
  font-size: 11px;
  color: rgba(255,255,255,0.6);
}
.layout4-footer-progress {
  display: flex;
  align-items: center;
  gap: 6px;
}

// ═══════════════════════════════════════════
// LAYOUT 5 (Wireframe D): Diff Style Comparison
// ═══════════════════════════════════════════
.layout5-diff {
  padding: 12px 16px;
  display: flex;
  flex-direction: column;
  gap: 14px;
}
.layout5-diff-section {
  background: rgba(0,0,0,0.2);
  border: 1px solid rgba(255,255,255,0.08);
  border-radius: 8px;
  padding: 12px;
}
.layout5-diff-title {
  font-size: 10px;
  font-weight: 700;
  color: rgba(255,255,255,0.5);
  text-transform: uppercase;
  letter-spacing: 0.5px;
  margin-bottom: 8px;
  padding-bottom: 6px;
  border-bottom: 1px dashed rgba(255,255,255,0.1);
}
.layout5-diff-line {
  display: flex;
  align-items: center;
  gap: 10px;
  padding: 4px 8px;
  font-family: var(--rc-font-body); font-variant-numeric: tabular-nums;
  font-size: 12px;
  border-radius: 4px;
  margin: 2px 0;
}
.layout5-diff-line--minus {
  background: rgba(239, 68, 68, 0.1);
  border-left: 3px solid rgba(239, 68, 68, 0.5);
}
.layout5-diff-line--plus {
  background: rgba(16, 185, 129, 0.1);
  border-left: 3px solid rgba(16, 185, 129, 0.5);
}
.layout5-diff-prefix {
  font-weight: 700;
  font-size: 14px;
  min-width: 16px;
}
.layout5-diff-line--minus .layout5-diff-prefix {
  color: #ef4444;
}
.layout5-diff-line--plus .layout5-diff-prefix {
  color: #10b981;
}
.layout5-diff-label {
  color: rgba(255,255,255,0.6);
  min-width: 110px;
}
.layout5-diff-value {
  font-weight: 600;
  color: var(--rc-ink);
}
.layout5-diff-result {
  display: flex;
  align-items: center;
  gap: 8px;
  margin-top: 8px;
  padding: 6px 10px;
  background: rgba(255,255,255,0.03);
  border-radius: 4px;
  font-size: 13px;
}
.layout5-diff-status {
  font-size: 11px;
  color: rgba(255,255,255,0.4);
  font-style: italic;
}
.layout5-footer {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: 16px;
  padding: 10px 16px;
  background: rgba(0,0,0,0.1);
  border-top: 1px solid rgba(255,255,255,0.06);
  font-size: 11px;
  color: rgba(255,255,255,0.6);
}
.layout5-footer-bars {
  display: flex;
  align-items: center;
  gap: 10px;
  flex: 1;
}

// Toggle button
.ssc-toggles {
  margin-left: 12px;
}
.ssc-toggle {
  display: inline-flex;
  align-items: center;
  gap: 6px;
  cursor: pointer;

  input {
    display: none;

    &:checked + .ssc-toggle-slider {
      background: $accent-success;

      &::after {
        transform: translateX(14px);
      }
    }
  }
}
.ssc-toggle-slider {
  position: relative;
  width: 32px;
  height: 18px;
  background: rgba(255,255,255,0.2);
  border-radius: 9px;
  transition: background 0.2s;

  &::after {
    content: '';
    position: absolute;
    top: 2px;
    left: 2px;
    width: 14px;
    height: 14px;
    background: var(--rc-ink);
    border-radius: 50%;
    transition: transform 0.2s;
  }
}

// ========================================
// BUILDER PANEL - Sticky header for strategy configuration
// ========================================
.builder-panel {
  position: sticky;
  top: 0;
  z-index: 10;
  background: rgba(25, 25, 35, 0.95);
  border: 1px solid rgba(255,255,255,0.1);
  border-radius: 8px;
  padding: 16px 18px;
  margin-bottom: 32px;
  overflow: hidden;
}

.builder-panel-header {
  display: flex;
  align-items: center;
  justify-content: space-between;
  margin-bottom: 14px;
  // Altezza fissa per combo button
  min-height: 26px;
}

.builder-panel-title {
  font-size: 13px;
  font-weight: 700;
  color: rgba(255,255,255,0.7);
  text-transform: uppercase;
  letter-spacing: 0.1em;
}

// Combo Status/Reset Button - Option 5
.builder-combo-btn {
  background: rgba(239, 68, 68, 0.1);
  border: 1px solid rgba(239, 68, 68, 0.2);
  border-radius: 4px;
  color: #ef4444;
  font-size: 11px;
  padding: 4px 10px;
  cursor: pointer;
  transition: all 0.15s ease;
  display: inline-flex;
  align-items: center;
  gap: 6px;

  &:hover {
    background: rgba(239, 68, 68, 0.2);
    border-color: rgba(239, 68, 68, 0.4);
  }

  // Stato attivo - verde con status
  &--active {
    background: rgba(34, 197, 94, 0.1);
    border-color: rgba(34, 197, 94, 0.3);
    color: #22c55e;

    .combo-status {
      font-weight: 600;
    }

    .combo-divider {
      color: rgba(34, 197, 94, 0.4);
      margin: 0 2px;
    }

    .combo-reset {
      color: rgba(255,255,255,0.5);
      font-size: 13px;

      &:hover {
        color: #ef4444;
      }
    }

    &:hover {
      background: rgba(34, 197, 94, 0.15);
      border-color: rgba(34, 197, 94, 0.5);
    }
  }
}

.builder-slot {
  display: flex;
  align-items: center;
  gap: 14px;
  padding: 10px 0;
  min-height: 45px;

  &:not(:last-child) {
    border-bottom: 1px solid rgba(255,255,255,0.05);
  }
}

.builder-slot-label {
  width: 20px;
  font-weight: 700;
  font-size: 13px;
  text-align: center;
}

.builder-slot--a .builder-slot-label { color: rgba(255, 255, 255, 0.8); }
.builder-slot--b .builder-slot-label { color: rgba(255, 255, 255, 0.6); }

.builder-slot--a{
  padding-top: 0px;
}

.builder-slot--b{
  padding-bottom: 0px;
}

.builder-slot-content {
  display: flex;
  align-items: center;
  gap: 6px;
  flex: 1;
  flex-wrap: wrap;
  // Altezza fissa per evitare shift quando chip sostituisce testo
  min-height: 24px;
}

.builder-slot-empty {
  color: rgba(255,255,255,0.35);
  font-style: italic;
  font-size: 12px;
  // Altezza linea fissa per allinearsi con le chip
  line-height: 24px;
}

.builder-chip {
  display: inline-flex;
  align-items: center;
  gap: 6px;
  padding: 5px 5px 5px 10px;
  border-radius: 4px;
  font-size: 12px;
  font-weight: 600;
  font-family: var(--rc-font-body); font-variant-numeric: tabular-nums;
  // Altezza fissa uguale a placeholder per evitare micro-shift
  height: 24px;
  box-sizing: border-box;
}

// Session-based chip colors (teal for S1, amber for S2)
.builder-chip--s1 {
  background: rgba(20, 184, 166, 0.12);
  color: rgba(94, 234, 212, 0.9);
  border: 1px solid rgba(20, 184, 166, 0.25);
}

.builder-chip--s2 {
  background: rgba(245, 158, 11, 0.12);
  color: rgba(252, 211, 77, 0.9);
  border: 1px solid rgba(245, 158, 11, 0.25);
}

// Legacy chip colors for normal (non-cross-session) mode
.builder-chip--a1, .builder-chip--a2 {
  background: rgba(255, 255, 255, 0.08);
  color: rgba(255, 255, 255, 0.75);
  border: 1px solid rgba(255, 255, 255, 0.15);
}

.builder-chip--b1, .builder-chip--b2 {
  background: rgba(255, 255, 255, 0.08);
  color: rgba(255, 255, 255, 0.75);
  border: 1px solid rgba(255, 255, 255, 0.15);
}

// Session tag inside chips
.chip-session-tag {
  font-size: 9px;
  font-weight: 800;
  text-transform: uppercase;
  letter-spacing: 0.05em;
  opacity: 0.8;
  margin-right: 2px;
}

.chip-remove {
  background: none;
  border: none;
  color: inherit;
  cursor: pointer;
  padding: 0 2px;
  font-size: 14px;
  opacity: 0.6;
  line-height: 1;
  transition: opacity 0.15s;

  &:hover {
    opacity: 1;
  }
}

// ========================================
// CROSS-SESSION HEADERS
// ========================================
.cross-session-section {
  margin-bottom: 24px; // Aumentato per separare Questa Sessione da Altra Sessione
}

.cross-session-header {
  display: flex;
  align-items: center;
  justify-content: space-between;
  padding: 8px 10px;
  border-radius: 6px;
  margin-bottom: 6px;
  font-size: 11px;
  font-weight: 600;
  text-transform: uppercase;
  letter-spacing: 0.05em;

  &--a {
    background: rgba(20, 184, 166, 0.1);
    border: 1px solid rgba(20, 184, 166, 0.25);
    color: #5eead4;
  }

  &--b {
    background: rgba(245, 158, 11, 0.1);
    border: 1px solid rgba(245, 158, 11, 0.25);
    color: #fcd34d;
  }
}

.cross-session-label {
  font-size: 11px;
}

.cross-session-close {
  background: rgba(255,255,255,0.1);
  border: 1px solid rgba(255,255,255,0.15);
  border-radius: 4px;
  color: rgba(255,255,255,0.7);
  font-size: 14px;
  width: 24px;
  height: 24px;
  display: flex;
  align-items: center;
  justify-content: center;
  cursor: pointer;
  transition: all 0.15s ease;

  &:hover {
    background: rgba(239, 68, 68, 0.3);
    border-color: rgba(239, 68, 68, 0.5);
    color: #ef4444;
  }
}

.cross-session-date {
  font-size: 10px;
  font-weight: 400;
  opacity: 0.6;
  text-transform: none;
  letter-spacing: 0;
}

// ========================================
// BUILDER MODE - Stint list with [+] buttons
// ========================================
.stint-list--builder {
  display: flex;
  flex-direction: column;
  gap: 4px;
}

.stint-item--builder {
  display: flex;
  align-items: center;
  gap: 8px;
  padding: 8px 10px;
  background: rgba(255,255,255,0.03);
  border: 1px solid rgba(255,255,255,0.06);
  border-radius: 6px;
  cursor: pointer;
  transition: all 0.15s ease;

  &:hover {
    background: rgba(255,255,255,0.06);
    border-color: rgba(255,255,255,0.1);
  }

  // Selected stint (in builder) — session-based color
  // Default = teal (main session / normal mode)
  &.builder-selected {
    background: rgba(20, 184, 166, 0.08);
    border-color: rgba(20, 184, 166, 0.25);
    border-left: 3px solid #14b8a6;
  }

  // Currently viewing in detail panel (not in builder)
  &.viewing:not(.builder-selected) {
    background: rgba(255,255,255,0.08);
    border-color: rgba(255,255,255,0.15);
  }

  // Session-colored left border (cross-session mode)
  &.stint-item--session-a {
    border-left: 3px solid rgba(20, 184, 166, 0.4);

    &.builder-selected {
      border-left-color: #14b8a6;
    }
  }

  &.stint-item--session-b {
    border-left: 3px solid rgba(245, 158, 11, 0.4);

    // Override: Session B selected = amber
    &.builder-selected {
      background: rgba(245, 158, 11, 0.08);
      border-color: rgba(245, 158, 11, 0.25);
      border-left-color: #f59e0b;
    }
  }
}

.stint-add-btn {
  width: 32px;
  height: 24px;
  border: 1px solid rgba(255,255,255,0.2);
  border-radius: 4px;
  background: rgba(255,255,255,0.05);
  color: rgba(255,255,255,0.7);
  font-size: 11px;
  font-weight: 700;
  cursor: pointer;
  transition: all 0.15s ease;
  flex-shrink: 0;
  display: flex;
  align-items: center;
  justify-content: center;
  line-height: 1;
  font-family: var(--rc-font-body); font-variant-numeric: tabular-nums;

  &--a {
    border-color: rgba(59, 130, 246, 0.3);
    color: #60a5fa;

    &:hover:not(:disabled) {
      background: #3b82f6;
      color: white;
      border-color: #3b82f6;
    }
  }

  &--b {
    border-color: rgba(168, 85, 247, 0.3);
    color: #c084fc;

    &:hover:not(:disabled) {
      background: #a855f7;
      color: white;
      border-color: #a855f7;
    }
  }

  &:disabled {
    opacity: 0.2;
    cursor: not-allowed;

    // Slightly increase visibility on hover so tooltip is easier to see
    &:hover {
      opacity: 0.35;
    }
  }
}

// Icon slot for trophy/warning (fixed width for alignment)
.stint-icon-slot {
  width: 20px;
  text-align: center;
  font-size: 14px;
  flex-shrink: 0;
}

// Laps display - reduced visual weight per UX audit
.stint-laps {
  font-size: 11px;
  color: rgba(255,255,255,0.4); // Più tenue
  white-space: nowrap;
}

// Type badge (Race/Qualifying) - using site colors with border
.stint-type {
  font-size: 11px;
  font-weight: 600;
  padding: 4px 10px;
  border-radius: 4px;
  text-transform: uppercase;
  letter-spacing: 0.5px;

  // PIP-654: race and qualifying in the site-wide session colours.
  &--r { background: color-mix(in srgb, var(--racing-race) 15%, transparent); border: 1px solid color-mix(in srgb, var(--racing-race) 40%, transparent); color: var(--racing-race); }
  &--q { background: color-mix(in srgb, var(--racing-qualify) 15%, transparent); border: 1px solid color-mix(in srgb, var(--racing-qualify) 40%, transparent); color: var(--racing-qualify); }
}

// Stint number - secondary
.stint-num {
  font-size: 11px;
  font-weight: 600;
  color: rgba(255,255,255,0.5);
}

// Best stint emoji 🏆
.stint-best-pill {
  font-size: 14px;
  line-height: 1;
}

// Empty placeholder for non-best stints (keeps alignment)
.stint-best-icon {
  width: 32px; // Same as BEST pill
}

// Delta display (compact, no label)
.stint-delta {
  margin-left: auto;
  font-family: var(--rc-font-body); font-variant-numeric: tabular-nums;
  font-size: 11px;
  font-weight: 600;
  padding: 2px 6px;
  border-radius: 4px;

  // Green: on target (perfect)
  &.delta--ontarget {
    background: rgba(16, 185, 129, 0.15);
    color: #10b981;
  }

  // Yellow/Gold: close to target
  &.delta--close {
    background: rgba(234, 179, 8, 0.15);
    color: #eab308;
  }

  // Orange: margin (mid range)
  &.delta--margin {
    background: rgba(249, 115, 22, 0.15);
    color: #f97316;
  }

  // Red: far from target
  &.delta--far {
    background: rgba(239, 68, 68, 0.15);
    color: #ef4444;
  }
}

// ========================================
// ALTRA SESSIONE BUTTON - aspetto dal bottone comune .rc-btn, qui solo l'ingombro
// ========================================
.altra-sessione-btn { width: 100%; margin-top: 12px; }

// ========================================
// COMPARISON TABLE - Side-by-side A vs B
// ========================================
.laps-table--compare {
  // Column coloring for A (blue) and B (purple)
  .col-a {
    background: rgba(59, 130, 246, 0.06);
    border-left: 1px solid rgba(59, 130, 246, 0.15);
    border-right: 1px solid rgba(59, 130, 246, 0.15);
  }

  .col-b {
    background: rgba(168, 85, 247, 0.06);
    border-left: 1px solid rgba(168, 85, 247, 0.15);
    border-right: 1px solid rgba(168, 85, 247, 0.15);
  }

  .col-index {
    text-align: center;
    width: 36px;
    color: rgba(255, 255, 255, 0.4);
    font-size: 11px;
  }

  .col-delta {
    text-align: center;
    font-weight: 600;
    width: 70px;
    background: rgba(255, 255, 255, 0.02);
  }

  thead {
    tr:first-child {
      th.col-a {
        background: rgba(59, 130, 246, 0.15);
        color: #60a5fa;
        font-weight: 700;
        border-bottom: 2px solid rgba(59, 130, 246, 0.4);
      }

      th.col-b {
        background: rgba(168, 85, 247, 0.15);
        color: #c084fc;
        font-weight: 700;
        border-bottom: 2px solid rgba(168, 85, 247, 0.4);
      }

      th.col-delta {
        background: rgba(255, 255, 255, 0.05);
        color: rgba(255, 255, 255, 0.7);
      }
    }

    .sub-header {
      th {
        font-size: 9px;
        font-weight: 500;
        padding: 4px 6px;
        text-transform: uppercase;
        letter-spacing: 0.5px;
      }
    }
  }

  tbody {
    tr {
      &:hover {
        .col-a { background: rgba(59, 130, 246, 0.12); }
        .col-b { background: rgba(168, 85, 247, 0.12); }
      }
    }

    td {
      font-size: 12px;
      padding: 6px 8px;

      &.time {
        font-family: var(--rc-font-body); font-variant-numeric: tabular-nums;
        font-weight: 600;
      }

      &.sector {
        font-family: var(--rc-font-body); font-variant-numeric: tabular-nums;
        font-size: 11px;
        color: rgba(255, 255, 255, 0.6);
      }
    }
  }
}

// ═══════════════════════════════════════════
// COMPARE STYLE SWITCHER
// ═══════════════════════════════════════════
.compare-layout {
  position: relative;
}
.compare-style-switcher {
  display: flex;
  justify-content: flex-end;
  gap: 4px;
  margin-bottom: 12px;
  z-index: 10;
}
.style-btn {
  width: 24px;
  height: 24px;
  border: 1px solid rgba(255,255,255,0.2);
  border-radius: 4px;
  background: rgba(0,0,0,0.3);
  color: rgba(255,255,255,0.6);
  font-size: 11px;
  font-weight: 700;
  cursor: pointer;
  transition: all 0.15s ease;

  &:hover {
    background: rgba(255,255,255,0.1);
    border-color: rgba(255,255,255,0.4);
    color: var(--rc-ink);
  }
  &.active {
    background: rgba(245,158,11,0.2);
    border-color: rgba(245,158,11,0.6);
    color: #f59e0b;
  }
}

// ═══════════════════════════════════════════
// COMPARE STYLE A: GOLD (Same as single stint)
// ═══════════════════════════════════════════
.compare-style--A {
  position: relative;

  .compare-table-wrap {
    position: relative;
    border-radius: 8px;
    overflow: hidden;
    background: rgba(0,0,0,0.35);

    &::before {
      content: '';
      position: absolute;
      left: 0;
      top: 0;
      bottom: 0;
      width: 4px;
      background: linear-gradient(180deg, #f59e0b 0%, #d97706 50%, #b45309 100%);
    }
  }

  .compare-table {
    background: linear-gradient(90deg, rgba(245,158,11,0.06) 0%, rgba(0,0,0,0.3) 30%, rgba(0,0,0,0.25) 100%);

    th {
      font-size: 13px;
      font-weight: 800;
      text-transform: uppercase;
      letter-spacing: 1.5px;
      color: rgba(255,255,255,0.85);
      border-bottom: 2px solid rgba(245,158,11,0.25);
    }

    td.metric-value {
      font-size: 18px;
      font-weight: 700;
      color: var(--rc-ink);
    }

    tr:hover {
      background: rgba(245,158,11,0.03);
    }
  }
}

// ═══════════════════════════════════════════
// STINT HEADER ROWS (for multi-stint strategies)
// ═══════════════════════════════════════════
.stint-header-row {
  background: rgba(255, 255, 255, 0.02) !important;
  border-top: 2px solid rgba(255, 255, 255, 0.08);

  &:hover {
    background: rgba(255, 255, 255, 0.03) !important;
  }
}

.stint-header-index,
.stint-header-delta {
  background: transparent;
}

.stint-header-cell {
  padding: 10px 12px !important;

  &--a {
    background: linear-gradient(90deg, rgba(255, 255, 255, 0.04) 0%, transparent 100%);
    border-bottom: 2px solid rgba(255, 255, 255, 0.15);
  }

  &--b {
    background: linear-gradient(270deg, rgba(255, 255, 255, 0.04) 0%, transparent 100%);
    border-bottom: 2px solid rgba(255, 255, 255, 0.15);
  }
}

.stint-header-label {
  font-size: 11px;
  font-weight: 700;
  text-transform: uppercase;
  letter-spacing: 1.5px;
  white-space: nowrap;

  .stint-header-cell--a & {
    color: rgba(255, 255, 255, 0.7);
  }

  .stint-header-cell--b & {
    color: rgba(255, 255, 255, 0.5);
  }
}

// ═══════════════════════════════════════════
// STINT NUMBER BADGE (in stint list items)
// ═══════════════════════════════════════════
.stint-number {
  font-size: 11px;
  font-weight: 700;
  color: rgba(255, 255, 255, 0.75);
  min-width: 24px;
  text-align: center;
}


.coach-insight-banner {
  display: flex;
  gap: var(--spacing-md, 16px);
  padding: var(--spacing-lg, 16px);
  margin-bottom: var(--spacing-lg, 16px);
  background: var(--bg-surface, #1e1e1e);
  border-radius: var(--radius-md, 8px);
  border-left: 4px solid var(--text-muted);
}
.coach-insight-banner.positive {
  border-left-color: #10b981;
  background: rgba(16, 185, 129, 0.05);
}
.coach-insight-banner.negative {
  border-left-color: #ef4444;
  background: rgba(239, 68, 68, 0.05);
}
.coach-insight-banner.actionable {
  border-left-color: var(--accent-primary);
  background: rgba(var(--accent-primary-rgb, 255, 215, 0), 0.05);
}

.insight-icon {
  font-size: 24px;
}

.insight-content {
  display: flex;
  flex-direction: column;
  gap: 4px;
}

.insight-title {
  margin: 0;
  font-size: var(--font-size-lg, 18px);
  color: var(--text-primary);
  font-weight: 600;
}

.insight-details {
  margin: 0;
  color: var(--text-secondary);
  font-size: var(--font-size-md, 14px);
}

// Session analysis uses the shared racing language, preserving chart semantics.
.session-detail-page {
  @include racing.tokens;
  height: auto; min-height: 100%;
  .session-header { margin-bottom: 20px; }
  .header-row { gap: 12px; }
  .track-name { font-size: 26px; }
  .header-row .nav-btn { margin-left: auto; }
  .header-row .share-session-btn { margin-left: 0; }
  .master-detail { grid-template-columns: 240px minmax(0, 1fr); gap: 0; border: 1px solid var(--rc-line); background: #00000020; }
  .master-detail--comparing { grid-template-columns: 280px minmax(0, 1fr); }
  .master { background: transparent; border: 0; border-right: 1px solid var(--rc-line); border-image: var(--rc-rule-y-soft) 1; border-radius: 0; padding: 16px 12px; top: 0; overflow-y: auto; max-height: calc(100dvh - 190px); }
  .detail { min-width: 0; background: transparent; border: 0; border-radius: 0; padding: 20px 24px; }
  .stint-list-heading { display: flex; justify-content: space-between; gap: 8px; align-items: baseline; margin-bottom: 12px; }
  .stint-list-heading span { font-size: 10px; color: var(--rc-muted); }
  .master-title { margin: 0; font-size: 12px; }
  .stint-list { gap: 4px; }
  .stint-reference { display: grid; gap: 4px; padding: 0 0 12px; margin-bottom: 8px; border-bottom: 1px solid var(--rc-line); border-image: var(--rc-rule-x-soft) 1; }
  .stint-reference > span { font-size: 11px; color: var(--rc-muted); }
  .stint-reference > strong { font-size: 20px; line-height: 1.2; font-variant-numeric: tabular-nums; color: var(--text-primary); }
  .stint-reference > small { font-size: 10px; line-height: 1.4; color: var(--rc-muted); }
  .stint-item.stint-item--builder { display: flex; gap: 8px; min-height: 44px; padding: 8px; background: transparent; border: 0; border-left: 2px solid transparent; border-bottom: 1px solid #ffffff12; border-radius: 0; }
  .stint-item:hover { background: var(--rc-surface-1); }
  .stint-item.selected, .stint-item.viewing { background: var(--rc-selection); border-left-color: var(--racing-race, #ff0024); }
  .stint-item.builder-selected { background: #ffffff0c; border-left-color: var(--rc-ink-soft); }
  .stint-number { font-size: 12px; min-width: 20px; }
  .stint-laps { display: inline; font-size: 11px; white-space: nowrap; }
  .stint-delta { margin-left: auto; padding: 0; background: none; border: 0; font-size: 11px; font-variant-numeric: tabular-nums; }
  .stint-type { border-radius: 0; padding: 3px 5px; font-size: 10px; }
  .stint-add-btn { width: 28px; height: 28px; border-radius: 0; flex-shrink: 0; }
  .builder-panel { display: grid; grid-template-columns: 1fr 1fr; gap: 12px 24px; padding: 0 0 20px; margin: 0 0 20px; border: 0; border-bottom: 1px solid var(--rc-line); border-image: var(--rc-rule-x-soft) 1; background: transparent; border-radius: 0; }
  .builder-panel-header { grid-column: 1 / -1; margin: 0; }
  .builder-slot { border: 0; margin: 0; padding: 0; min-height: 32px; }
  .builder-chip { border-radius: 0; }
  .builder-slot-empty { font-size: 12px; }
  .share-session-btn, .header-row .nav-btn { @include racing.action; font-size: 12px; margin-top: 12px; }
  .header-row .nav-btn { margin-top: 0; }
  .share-session-btn { margin-top: 0; }
  .cross-session-header { flex-wrap: wrap; gap: 6px; }
  .stint-stats-card, .compare-layout, .compare-condition-card { background: transparent; border: 0; border-radius: 0; box-shadow: none; }
  .stint-stats-card { padding: 0; margin-bottom: 24px; overflow: visible; }
  .ssc-header { flex-wrap: wrap; gap: 8px; padding: 0 0 8px; background: none; border-bottom: 1px solid var(--rc-line); border-image: var(--rc-rule-x-soft) 1; }
  .ssc-header-left { flex-wrap: wrap; gap: 12px; }
  .ssc-header-right { flex-wrap: wrap; }
  .ssc-theory-meta { margin: 0; display: block; background: none; border: 0; padding: 0; font-size: 11px; color: var(--rc-muted); }
  .ssc-theory-meta summary { cursor: pointer; padding: 8px 0; }
  .ssc-theory-pill { display: block; background: none; border: 0; padding: 4px 0; }
  .ssc-table { padding: 0; background: none; border: 0; border-radius: 0; }
  .stint-stats-card::before { display: none; }
  .ssc-table-row { padding: 0; }
  .ssc-table-header { margin: 0; padding: 0; border-bottom: 1px solid var(--rc-line); border-image: var(--rc-rule-x-soft) 1; }
  .ssc-th { font-size: 11px; font-weight: 600; letter-spacing: .4px; }
  .ssc-table-header { background: var(--rc-field-fill); }
  .ssc-td--value { font-size: 21px; font-family: var(--rc-font); font-variant-numeric: tabular-nums; }
  .ssc-td--theo { color: var(--rc-muted); }
  .ssc-td--compact { display: block; line-height: 1.6; font-size: 11px; overflow-wrap: anywhere; }
  .ssc-td--compact .compact-sep { display: block; height: 0; visibility: hidden; }
  .compare-table-wrap { background: transparent; border: 0; border-radius: 0; }
  .compare-table-wrap::before { display: none; }
  .ssc-td, .ssc-th { padding-top: 12px; padding-bottom: 12px; }
  .ssc-progress-section { display: grid; grid-template-columns: 1fr 1fr; gap: 24px; }
  .ssc-progress-row { margin: 0; flex-wrap: wrap; gap: 8px; }
  .ssc-progress-section { padding: 12px 0; }
  .ssc-progress-label { min-width: 0; flex: 1; justify-content: space-between; }
  .ssc-progress-title { font-size: 11px; }
  .ssc-progress-bar { display: none; }
  .ssc-target-section { padding: 10px 0; background: none; }
  .ssc-target-value { font-size: 14px; }
  .chart-section { margin-top: 24px; padding-top: 20px; border-top: 1px solid var(--rc-line); border-image: var(--rc-rule-x-soft) 1; }
  .chart-wrap { height: 300px; border-radius: 0; }
  .chart-container { background: #00000028; border-radius: 0; }
  .chart-toolbar { background: none; border: 0; padding: 0; }
  .toolbar-btn, .table-tab, .lap-pill { border-radius: 0; }
  .laps-table-wrapper, .lap-manager { border-radius: 0; background: #00000020; }
  .compare-conditions { gap: 20px; }
  .compare-condition-card { border-left: 2px solid; padding: 8px 12px; }
  .compare-condition-card--a { border-color: #3b82f6; }
  .compare-condition-card--b { border-color: #a78bfa; }
  .cross-session-header { background: transparent; border: 0; border-bottom: 1px solid var(--rc-line); border-image: var(--rc-rule-x-soft) 1; border-radius: 0; padding: 8px 0; }
  button:focus-visible, summary:focus-visible { outline: 2px solid var(--rc-ink); outline-offset: -2px; }
  @media (max-width: 1000px) {
    .master-detail, .master-detail--comparing { grid-template-columns: 220px minmax(0, 1fr); }
    .detail { padding: 16px; }
    .stint-item.stint-item--builder { flex-wrap: wrap; }
    .ssc-td--value { font-size: 16px; }
  }
  @media (max-width: 720px) {
    .master-detail, .master-detail--comparing { grid-template-columns: minmax(0, 1fr); }
    .master { position: static; max-height: 230px; border-right: 0; border-bottom: 1px solid var(--rc-line); border-image: var(--rc-rule-x-soft) 1; }
    .builder-panel, .ssc-progress-section { grid-template-columns: 1fr; gap: 12px; }
    .ssc-td--value { font-size: 14px; }
  }
}

// PIP-453: controls on the left, results on the right.
.session-detail-page {
  .master-detail, .master-detail--comparing { position: relative; grid-template-columns: 320px minmax(0, 1fr); align-items: start; }
  .master-detail::before { content: ''; position: absolute; left: 320px; top: 20px; bottom: 20px; border-left: 1px solid var(--rc-line); border-image: var(--rc-rule-y-soft) 1; pointer-events: none; }
  .master { display: block; border: 0; padding: 20px 16px; }
  .master-title { margin-bottom: 14px; font-size: 14px; }
  .analysis-mode { display: flex; gap: 0; margin-bottom: 24px; border-bottom: 1px solid var(--rc-line); border-image: var(--rc-rule-x-soft) 1; }
  .analysis-mode button { flex: 1; border: 0; border-bottom: 2px solid transparent; background: none; padding: 10px 6px; color: var(--rc-muted); font-size: 14px; cursor: pointer; }
  .analysis-mode button[aria-pressed='true'] { color: white; border-bottom-color: var(--rc-red); }
  .stint-columns, .stint-item.stint-item--builder { display: grid; grid-template-columns: 30px minmax(70px, 1fr) 34px 72px; gap: 8px; align-items: center; }
  .stint-columns { padding: 0 8px 8px; font-size: 11px; color: var(--rc-muted); }
  .stint-columns span:nth-child(n+3) { text-align: right; }
  .stint-number { grid-column: 1; grid-row: 1; font-size: 13px; }
  .stint-type { grid-column: 2; grid-row: 1; padding: 3px 0; border: 0; background: none; font-size: 13px; text-transform: none; }
  .stint-laps { grid-column: 3; grid-row: 1; text-align: right; font-size: 13px; }
  .stint-delta { grid-column: 4; grid-row: 1; font-size: 13px; }
  .stint-add-btn { grid-column: 4; grid-row: 1; width: 32px; height: 30px; }
  .stint-add-btn--a { justify-self: start; }
  .stint-add-btn--b { justify-self: end; }
  .builder-panel { position: static; display: flex; flex-direction: column; gap: 12px; margin-bottom: 20px; padding-bottom: 20px; }
  .builder-clear { border: 0; background: none; color: var(--rc-muted); cursor: pointer; font-size: 11px; padding: 4px; }
  .builder-clear:hover { color: white; }
  .builder-slot { gap: 10px; }
  .stint-stats-card .ssc-table { max-width: 660px; overflow: visible; }
  .stint-stats-card .ssc-table-header, .stint-stats-card .ssc-table-row { grid-template-columns: 60px minmax(110px, 1fr) minmax(80px, .8fr) minmax(110px, 1fr); }
  .stint-stats-card .ssc-table-header > :nth-child(3), .stint-stats-card .ssc-table-row > :nth-child(3) { grid-column: 4; grid-row: 1; }
  .stint-stats-card .ssc-table-header > :nth-child(4), .stint-stats-card .ssc-table-row > :nth-child(4) { grid-column: 3; grid-row: 1; }
  .ssc-td--value { font-size: 23px; }
  .ssc-delta { background: none !important; border: 0 !important; padding: 0; min-width: 0; font-size: 17px; }
  .ssc-header { flex-wrap: wrap; gap: 8px 20px; }
  .ssc-header .stint-type { font-size: 13px; }
  .ssc-th--theo { display: flex; align-items: center; justify-content: center; gap: 6px; }
  .ssc-theory-meta { position: relative; display: inline-block; margin: 0; padding: 0; border: 0; text-align: left; }
  .ssc-theory-meta summary { list-style: none; font-size: 17px; cursor: pointer; color: var(--rc-muted); line-height: 1; padding: 4px; }
  .ssc-theory-meta summary::-webkit-details-marker { display: none; }
  .reference-popover { position: absolute; right: 0; top: 30px; width: min(320px, 70vw); padding: 16px; background: #121214; border: 1px solid #ffffff35; box-shadow: 0 8px 24px #0008; z-index: 20; font-size: 13px; line-height: 1.6; font-weight: 400; letter-spacing: normal; text-transform: none; }
  .reference-popover > span { display: block; margin: 0 0 10px; padding: 0; border: 0; background: none; color: #d1d1d5; font-size: 13px; line-height: 1.6; font-weight: 400; }
  .stint-item .stint-type { text-align: left; }
  .ssc-td--warning { font-size: 13px; }
  .ssc-progress-section { max-width: 600px; gap: 32px; padding: 20px 0 4px; }
  .ssc-progress-row { display: grid; grid-template-columns: 1fr; gap: 9px; align-content: start; }
  .ssc-progress-label { display: flex; flex-direction: row; justify-content: flex-start; align-items: baseline; gap: 12px; min-width: 0; }
  .ssc-progress-title { font-size: 12px; }
  .ssc-progress-count { font-size: 15px; white-space: nowrap; }
  .ssc-progress-bar { display: block; width: 100%; height: 4px; border-radius: 0; background: #ffffff15; }
  .ssc-progress-fill { height: 100%; border-radius: 0; }
  .metric-note { font-size: 12px; color: var(--rc-muted); }
  .metric-note strong { margin-left: 6px; color: white; font-weight: 500; }
  .laps-table { table-layout: auto; }
  .laps-table th { font-size: 11px; padding: 10px 8px; }
  .laps-table td { font-size: 14px; padding: 12px 8px; font-variant-numeric: tabular-nums; white-space: nowrap; }
  .laps-table .time { font-size: 16px; }
  .laps-table .sector { font-size: 14px; }
  .laps-table .delta { display: table-cell; background: transparent !important; border-radius: 0; box-shadow: none; border-left: 0; border-right: 0; font-size: 14px; }
  .laps-table tr.lap-invalid { background: #ff304b0c; }
  .laps-table tr.lap-pit { background: #ffbe0010; opacity: 1; }
  .laps-table tr.lap-excluded { opacity: 1; }
  .laps-table tr.lap-excluded:not(.lap-invalid) td, .laps-table tr.lap-excluded:not(.lap-invalid) .time { color: #a1a1aa !important; text-decoration: none; }
  .laps-table tr.lap-excluded .delta { opacity: 1; }
  .laps-table td.lap-cell-invalid { background: #ff304b0c; }
  .laps-table td.lap-cell-pit { background: #ffbe0010; }
  .laps-table-wrap { border-radius: 0; }
  .laps-table .delta { border-top-color: transparent; border-bottom-color: #ffffff0a; }

  .lap-state { display: inline-block; margin-left: 5px; font-size: 10px; }
  .lap-state--pit { color: #e9b94e; }
  .lap-state--invalid { color: #ff6376; font-size: 17px; }
  abbr { text-decoration: none; cursor: help; }
  .point-legend { display: flex; flex-wrap: wrap; gap: 8px 18px; margin-top: 10px; font-size: 12px; color: var(--rc-muted); }
  .key-target { color: #10b981; } .key-best { color: #c084fc; }
  @media(max-width: 1050px) {
    .master-detail, .master-detail--comparing { grid-template-columns: 300px minmax(0, 1fr); }
    .master-detail::before { left: 300px; }
    .master { padding: 20px 12px; }
    .stint-columns, .stint-item.stint-item--builder { grid-template-columns: 28px minmax(64px,1fr) 28px 68px; gap: 6px; }
    .ssc-td--value { font-size: 20px; }
    .ssc-header-left { flex-wrap: wrap; }
  }
  @media(max-width: 860px) {
    .master-detail, .master-detail--comparing { grid-template-columns: minmax(0,1fr); }
    .master-detail::before { display: none; }
    .master { position: static; max-height: 360px; border-bottom: 1px solid var(--rc-line); border-image: var(--rc-rule-x-soft) 1; }
    .detail { padding: 20px 16px; }
    .stint-columns, .stint-item.stint-item--builder { grid-template-columns: 40px minmax(70px,1fr) 50px 90px; }
  }
  @media(max-width: 500px) {
    .stint-stats-card .ssc-table-header, .stint-stats-card .ssc-table-row { grid-template-columns: 42px minmax(88px,1fr) 68px minmax(88px,1fr); }
    .ssc-td--value { font-size: 17px; } .ssc-delta { font-size: 14px; }
    .ssc-progress-section { grid-template-columns: 1fr; gap: 20px; }
  }
}


// Single-stint summary: aligned results with context alongside, never detached.
.session-detail-page {
  .stint-stats-card {
    display: grid;
    grid-template-columns: minmax(0, 1fr) 240px;
    column-gap: 28px;
    container-type: inline-size;
  }
  .stint-stats-card .ssc-table { grid-column: 1; grid-row: 1; width: 100%; max-width: none; }
  .stint-stats-card .ssc-progress-section { grid-column: 1; grid-row: 2; max-width: none; margin: 0; padding-top: 22px; gap: 24px; }
  .stint-stats-card .ssc-table-header, .stint-stats-card .ssc-table-row {
    grid-template-columns: 52px minmax(100px, 1fr) 82px minmax(100px, 1fr);
    gap: 12px;
    align-items: center;
  }
  .stint-stats-card .ssc-th, .stint-stats-card .ssc-td { justify-content: flex-start; text-align: left; min-width: 0; }
  .stint-stats-card .ssc-th { letter-spacing: 0; font-size: 11px; }
  .stint-stats-card .ssc-td--value { font-size: 22px; white-space: nowrap; }
  .stint-stats-card .ssc-value--note { font-size: 14px; color: var(--rc-text-muted, #a1a1aa); }
  .stint-context { grid-column: 2; grid-row: 1 / span 2; padding-left: 24px; border-left: 1px solid var(--rc-line); border-image: var(--rc-rule-y-soft) 1; }
  .stint-context-data { display: grid; grid-template-columns: 1fr 1fr; gap: 16px; margin: 0; }
  .stint-context-duration, .stint-context-fuel { grid-column: 1 / -1; }
  .stint-context dt { font-size: 12px; color: #a1a1aa; margin-bottom: 6px; }
  .stint-context dd { font-size: 15px; font-weight: 600; margin: 0; font-variant-numeric: tabular-nums; }
  .stint-context-duration dd { font-size: 19px; }
  .stint-target { display: grid; gap: 6px; margin-top: 20px; padding-top: 16px; border-top: 1px solid var(--rc-line); border-image: var(--rc-rule-x-soft) 1; }
  .stint-target-heading { display: flex; align-items: center; gap: 6px; font-size: 13px; font-weight: 600; }
  .stint-target > strong { font-size: 24px; color: #20d9a0; font-variant-numeric: tabular-nums; }
  .stint-target small { font-size: 12px; color: #a1a1aa; }
  .stint-item .stint-type { padding: 4px 6px; justify-self: start; border: 1px solid currentColor; line-height: 1.2; font-size: 12px; }
  .stint-item .stint-type--r { background: color-mix(in srgb, var(--racing-race) 10%, transparent); color: var(--racing-race); border-color: color-mix(in srgb, var(--racing-race) 35%, transparent); }
  .stint-item .stint-type--q { background: color-mix(in srgb, var(--racing-qualify) 8%, transparent); color: var(--racing-qualify); border-color: color-mix(in srgb, var(--racing-qualify) 35%, transparent); }
  .laps-table tr.lap-invalid { background: #ff304b12; }
  .lap-excluded:not(.lap-invalid):not(.lap-pit) { background: #ffffff03; }
  .lap-state--excluded { color: #a1a1aa; font-size: 10px; font-weight: 500; }
  .lap-number-cell { white-space: nowrap; }
  @media (max-width: 1200px) {
    .stint-stats-card { grid-template-columns: minmax(0, 1fr); }
    .stint-context { grid-column: 1; grid-row: 3; padding: 20px 0 0; margin-top: 20px; border-left: 0; border-top: 1px solid var(--rc-line); border-image: var(--rc-rule-x-soft) 1; display: flex; gap: 28px; align-items: start; }
    .stint-context-data { flex: 1; grid-template-columns: repeat(2, minmax(0, 1fr)); }
    .stint-context-duration, .stint-context-fuel { grid-column: auto; }
    .stint-target { margin: 0; padding: 0; border: 0; }
  }
  @media (max-width: 550px) {
    .stint-context { flex-direction: column; }
    .stint-context-data { width: 100%; }
    .stint-stats-card .ssc-table-header, .stint-stats-card .ssc-table-row { grid-template-columns: 42px minmax(80px, 1fr) 64px minmax(80px, 1fr); gap: 6px; }
    .stint-stats-card .ssc-td--value { font-size: 16px; }
    .stint-stats-card .ssc-value--note { font-size: 12px; }
  }
}


.session-detail-page {
  .stint-stats-card .ssc-table-header, .stint-stats-card .ssc-table-row { grid-template-columns: 52px repeat(3, minmax(0, 1fr)); gap: 12px; }
  .stint-stats-card .ssc-th, .stint-stats-card .ssc-td { justify-content: center; text-align: center; }
  .stint-stats-card .ssc-td--label { justify-content: flex-start; text-align: left; }
  .stint-stats-card .ssc-th { font-size: 13px; }
  .ssc-theory-meta summary { display: flex; align-items: center; justify-content: center; width: 28px; height: 28px; border: 0; border-radius: 0; }
  .ssc-theory-meta summary svg { flex-shrink: 0; }
  .reference-popover { width: min(360px, 75vw); padding: 20px; text-align: left; text-transform: none; letter-spacing: 0; font-weight: 400; }
  .reference-title { font-size: 15px; color: var(--rc-ink); }
  .reference-popover p { font-size: 13px; line-height: 1.5; color: #b8b8c0; margin: 8px 0 16px; }
  .reference-popover h5 { font-size: 13px; margin: 16px 0 10px; color: white; }
  .reference-popover dl { display: grid; grid-template-columns: 1fr auto; gap: 10px 18px; margin: 0; padding-bottom: 14px; border-bottom: 1px solid var(--rc-line); border-image: var(--rc-rule-x-soft) 1; }
  .reference-popover dt { font-size: 12px; color: #aaaab4; }
  .reference-popover dd { margin: 0; font-size: 13px; color: var(--rc-ink); font-variant-numeric: tabular-nums; text-align: right; }
  .target-info summary:focus-visible { outline: 2px solid var(--rc-ink); outline-offset: 2px; }
  @media(max-width: 550px) {
    .target-info .reference-popover { right: auto; left: -90px; width: min(360px, calc(100vw - 64px)); box-sizing: border-box; }
  }
  .stint-columns, .stint-item.stint-item--builder { grid-template-columns: 28px minmax(70px, 1fr) 32px 72px; column-gap: 12px; }
  .stint-columns span:nth-child(3), .stint-laps { text-align: center; }
  .key-valid { color: #10b981; } .key-invalid { color: #ef4444; }
  .chart-zoom-hint { margin-left: auto; color: #a1a1aa; }
  @media(max-width: 550px) {
    .stint-stats-card .ssc-table-header, .stint-stats-card .ssc-table-row { grid-template-columns: 42px repeat(3, minmax(0, 1fr)); gap: 6px; }
    .stint-stats-card .ssc-th { font-size: 11px; }
  }
}


// Both summaries use the same stint-stats-card grid, column order and typography.
.session-detail-page {
  .compare-layout.stint-stats-card { display: grid; align-items: start; }
  .compare-layout .compare-table-wrap { grid-column: 1; grid-row: 1; padding: 0; overflow: visible; }
  .compare-layout .ssc-table { padding: 0; }
  .compare-layout .ssc-th, .compare-layout .ssc-td { border-left: 0; border-right: 0; background: none; }
  .compare-layout .ssc-th--label, .compare-layout .ssc-td--label { font-size: 12px; letter-spacing: 0; white-space: nowrap; overflow-wrap: normal; }
  .compare-layout .ssc-td--warning { font-size: 14px; color: #a1a1aa; }
  .compare-layout .ssc-table-row--compact .ssc-td--compact { display: flex; font-family: var(--rc-font); font-size: 16px; line-height: 1.5; }
  .compare-layout .ssc-stint-separator { display: block; padding: 20px 0 8px; margin: 0; border: 0; background: none; font-size: 13px; font-weight: 600; color: #a1a1aa; text-align: left; }
  .compare-layout .ssc-stint-separator span { padding: 0; font: inherit; letter-spacing: .5px; color: inherit; }
  .compare-layout .ssc-stint-separator::after { display: none; }
  .compare-layout .ssc-table-row--duration { padding-bottom: 12px; border-bottom: 1px solid var(--rc-line); border-image: var(--rc-rule-x-soft) 1; }
  .compare-layout .ssc-stint-separator--total { color: #f0cc76; }
  .compare-layout .ssc-table-row--total { background: #e9b94e12; border-top: 1px solid #e9b94e45; border-bottom: 1px solid #e9b94e45; }
  .compare-layout .ssc-td--duration { font-size: 18px; white-space: nowrap; color: #f1f1f4; }
  .compare-layout .ssc-table-row--total .ssc-td--duration { font-size: 20px; color: #f1f1f4; }
  .comparison-stint-block { margin-top: 0; box-shadow: none; }
  .comparison-stint-block + .comparison-stint-block { margin-top: 24px; }
  .compare-layout .comparison-stint-heading { background: var(--rc-surface-1); border-top: 1px solid #ffffff28; border-bottom: 1px solid #ffffff20; border-image: var(--rc-rule-x-soft) 1; }
  .compare-layout .ssc-table-header + .comparison-stint-block .comparison-stint-heading { border-top: 0; }
  .comparison-stint-heading .ssc-td { font-size: 14px; font-weight: 600; }
  .comparison-no-stint { color: #888892; font-weight: 400; font-size: 12px; }
  .comparison-stint-block .ssc-td--label, .compare-layout .ssc-table-row--total .ssc-td--label { padding-left: 8px; }
  .compare-layout .comparison-stint-block .ssc-table-row--duration { border-bottom: 0; padding-bottom: 4px; }
  .laps-table-wrap { overflow-x: auto; }
  .laps-table th, .laps-table td { text-align: center; vertical-align: middle; }
  .laps-table th:first-child, .laps-table td:first-child { text-align: left; }
  .laps-table:not(.laps-table--compare) th:first-child { width: 11%; min-width: 84px; }
  .laps-table:not(.laps-table--compare) :is(th, td):nth-child(6) { padding-right: 20px; }
  .laps-table:not(.laps-table--compare) :is(th, td):nth-child(7) { padding-left: 20px; }
  .laps-table:not(.laps-table--compare) td:is(:nth-child(5), :nth-child(6)) { position: relative; }
  .laps-table:not(.laps-table--compare) td:is(:nth-child(5), :nth-child(6))::before {
    content: '';
    position: absolute;
    left: 0;
    top: 10px;
    bottom: 10px;
    width: 1px;
    background: rgba(255, 255, 255, 0.14);
    pointer-events: none;
  }
  .laps-table .time { min-width: 112px; }
  .laps-table .delta { min-width: 88px; }
  .laps-table .sector { min-width: 80px; }
  .laps-table:not(.laps-table--compare) th:nth-last-child(-n+3) { width: 8%; min-width: 64px; }
  .laps-table--compare .col-index { min-width: 40px; text-align: left; }
  .laps-table--compare thead tr:nth-child(2) th { text-align: center; }
  .compare-context { grid-row: 1; }
  .compare-context-title { font-size: 13px; margin: 0 0 16px; }
  .compare-fuel { margin-top: 20px; }
  .compare-fuel h4 { font-size: 12px; font-weight: 400; color: #a1a1aa; margin: 0 0 10px; }
  .compare-fuel dl { display: grid; gap: 10px; margin: 0; }
  .compare-fuel dl > div { display: flex; justify-content: space-between; align-items: baseline; gap: 12px; }
  .compare-fuel dt { margin: 0; font-size: 13px; }
  .compare-fuel dd { font-size: 15px; white-space: nowrap; }
  .compare-context-title--a, .summary-side--a { color: #72a8ff; }
  .compare-context-title--b, .summary-side--b { color: #b895ff; }
  .compare-context-side + .compare-context-side { margin-top: 24px; padding-top: 20px; border-top: 1px solid var(--rc-line); border-image: var(--rc-rule-x-soft) 1; }
  @media(max-width: 1200px) {
    .compare-context { grid-row: 2; }
    .compare-context-side { flex: 1; min-width: 0; }
    .compare-context-side + .compare-context-side { margin: 0; padding: 0; border: 0; }
  }
  @media(max-width: 550px) {
    .compare-context { flex-direction: row; }
    .compare-context .stint-context-data { grid-template-columns: 1fr; }
  }
}

</style>

<style lang="scss">
.session-detail-wrapper:has(.view-head),.review.chooser{
  --rc-comparison-a: #45c2ff;
  --rc-comparison-b: #ffbf32;
  --rc-session-ideal: #ba9bff;
  --rc-session-gain: #45e6a3;
  --rc-session-loss: #ff4562;
}
.session-detail-wrapper:has(.view-head){
  --map-width:clamp(280px,25vw,400px);
  --view-gap:clamp(16px,1.8vw,30px);
  .session-detail-page.session-detail-page--wide{padding:12px var(--view-gap) 18px;margin:0 auto;width:100%;max-width:1980px}
  .view-title{display:flex;align-items:center;justify-content:space-between;gap:14px;padding:0 0 14px;position:relative;margin-bottom:16px}
  .view-title::after,.chart::before{content:'';position:absolute;inset:auto 0 0;height:1px;background:var(--rc-rule-x);pointer-events:none}
  .chart{position:relative}
  .chart::before{top:0;bottom:auto;opacity:.65}
  .tracce-delta .chart:first-child::before{display:none}
  .lap-pill__change svg{width:23px;height:23px}
  .tracce-center>details{flex:none;min-width:0}
  .tracce-center>details{interpolate-size:allow-keywords}
  @media(prefers-reduced-motion:no-preference){
    .tracce-center>details::details-content{block-size:0;overflow:hidden;transition:block-size .22s ease,content-visibility .22s allow-discrete}
    .tracce-center>details[open]::details-content{block-size:auto}
  }
  .tracce-center>details[open]>*:not(summary){animation:detail-appear .2s ease-out}
  @media(prefers-reduced-motion:reduce){.tracce-center>details[open]>*:not(summary){animation:none}}
  .view-title span:not(.share-label){font-size:14px;color:var(--rc-ink-check)}
  .view-title h1{margin:0 0 4px;font:italic 700 clamp(24px,2.1vw,34px)/1.15 'Racer Display',sans-serif}
  .view-title button:not(.share-lap){border:0;background:transparent;font:inherit;color:inherit;padding:0;cursor:pointer}
  .view-car{display:flex;align-items:center;gap:12px;font-size:16px}
  .view-car img{width:26px;height:34px;object-fit:contain}
  .view-car span{border-left:1px solid var(--rc-divider-soft); border-image: var(--rc-rule-y-soft) 1;padding-left:12px}
  #session-head-laps{margin:0 0 12px}
  .analysis-bar--head{position:relative;background:none;box-shadow:none;padding:0}
  .compare{display:grid;grid-template-columns:minmax(0,1fr) auto minmax(0,1fr);width:100%;min-width:0}
  .compare-gap{min-width:clamp(98px,8vw,124px);height:auto;padding:0 6px}
  .compare-gap__label{font-size:13px;margin-bottom:5px}
  .lap-pill{height:auto;min-height:74px;padding:0 6px 0 0;display:grid;grid-template-columns:auto auto minmax(0,1fr) auto auto;gap:6px;max-width:none;width:100%;border:1px solid color-mix(in srgb,var(--c) 44%,transparent);background:linear-gradient(95deg,color-mix(in srgb,var(--c) 10%,transparent),var(--rc-data-shade))}
  .lap-pill__side{grid-column:1;grid-row:1;width:clamp(50px,5vw,74px);min-height:72px;color:var(--rc-overlay-card);font-size:14px;padding:0;overflow:hidden}
  .lap-pill__logo{grid-area:1/2;width:30px;height:36px;object-fit:contain}
  .lap-pill__body{grid-area:1/3;display:flex;flex-direction:column;justify-content:center;gap:2px;width:auto;padding:6px 0;min-width:0}
  .lap-pill__main,.lap-pill__car{font-size:13px;line-height:17px;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}
  .lap-pill__driver{max-width:none;min-width:0;overflow:hidden;text-overflow:ellipsis}
  .lap-pill__time{grid-area:1/4;min-width:0;font-size:clamp(16px,1.32vw,20px)}
  .lap-pill__actions{grid-area:1/5}
  .lap-pill__change{border:0;background:none;padding:0;min-width:32px;min-height:40px}
  .lap-pill__tags{flex-wrap:wrap;gap:1px 5px}
  .lap-pill__tags>span{border:none;background:none;padding:0;font:400 12px/16px var(--font-primary)}
  .lap-pill__why{border:0;color:var(--c);font-size:15px}
  .layout-tracce{display:grid;grid-template-columns:var(--map-width) minmax(0,1fr);grid-template-areas:'track charts';gap:var(--view-gap);overflow:visible}
  .tracce-center{display:flex;flex-direction:column;grid-area:track;min-width:0;gap:6px;overflow:auto;align-items:stretch}
  .panel--map{height:clamp(195px,30vh,340px);flex:none;display:grid;place-items:center;max-width:100%}
  .panel--map>*{width:100%;height:100%;min-height:0;max-height:100%}
  &.session-detail-wrapper--telemetry{overflow-y:auto;scrollbar-gutter:stable}
  .chart-title{background:none;padding:0;text-transform:uppercase;font:italic 700 16px/20px 'Racer Display',sans-serif;color:var(--rc-ink-soft)}
  .chart-head{box-sizing:border-box;padding-bottom:3px;height:27px;min-height:27px;flex-wrap:nowrap;gap:8px}
  .chart-values{flex-wrap:nowrap;gap:8px}
  .chart-values .v{gap:4px}
  @media(max-width:600px){
    .chart-head{display:grid;grid-template-columns:1fr auto;grid-template-rows:22px 21px;gap:1px;height:47px}
    .chart-values{grid-column:1/-1;grid-row:2}
    .chart-note{grid-column:2;grid-row:1}
  }
  .chart{padding-top:7px;padding-bottom:4px}
  @media(min-width:981px) and (max-height:820px){
    .chart{padding-top:4px;padding-bottom:2px}
    .chart-head{height:24px;min-height:24px;padding-bottom:1px}
  }
  .view-head{flex:none}
  .tracce-right{min-height:0;padding:0;background:none}
  .corner-row--head{display:none}
  details{border-bottom:1px solid var(--rc-divider-soft); border-image: var(--rc-rule-x-soft) 1;padding:0 0 8px}
  summary{display:flex;align-items:center;justify-content:space-between;min-height:38px;cursor:pointer;font-size:15px;color:var(--rc-ink-soft)}
  .tracce-center summary{list-style:none}
  .tracce-center>details[name="track-insights"]>summary{font:italic 700 15px/1.2 'Racer Display',var(--font-primary);text-transform:uppercase;color:var(--rc-ink)}
  .tracce-center summary::-webkit-details-marker{display:none}
  .tracce-center summary svg{flex:none}
  .tracce-center details[open] summary svg{transform:rotate(180deg)}
  @media(prefers-reduced-motion:no-preference){.tracce-center summary svg{transition:transform .2s ease}}
  .side-box--corners{min-height:0}
  .corner-list{display:grid;gap:2px;max-height:clamp(160px,26vh,330px);overflow:auto}
  .corner-row:not(.corner-row--head){display:grid;grid-template-columns:44px minmax(0,1fr);width:100%;min-height:29px;align-items:center;padding:0 6px;gap:6px}
  .corner-row .corner-bar{display:flex;align-items:center;justify-content:flex-end;position:relative;height:100%;background:none;border:0;text-align:right;max-width:275px;overflow:visible}
  .corner-bar__fill{position:static;height:6px;max-width:100%;background:var(--rc-success)}
  .bar-track{position:absolute;inset:0 84px 0 0;max-width:174px;display:flex;align-items:center}
  .corner-bar__value{font-size:14px;line-height:22px}
  .is-loss .corner-bar__fill{background:var(--rc-red)}
  .is-gain .corner-bar__fill{background:var(--rc-session-gain)}
  .strip-row--sectors{height:34px}
  .strip-row--sectors button{display:flex;justify-content:center;align-items:center;gap:10px;font-size:14px}
  .sg-loss{color:var(--rc-session-loss)}.sg-gain{color:var(--rc-session-gain)}
  @media(min-width:981px){
    &.session-detail-wrapper--telemetry:has(.layout-tracce){
      .session-detail-page.session-detail-page--wide{padding-top:20px;padding-bottom:8px}
      .view-head{display:grid;grid-template-columns:max-content minmax(0,1100px);justify-content:end;align-items:center;margin-bottom:10px}
      #session-head-laps{grid-area:1/2;margin-bottom:0}
      .analysis-bar--head>.compare{max-width:1100px;margin-left:auto;margin-right:0}
      .view-title{display:contents}
      .view-title>div,.view-title::after{display:none}
      .view-title .head-share{grid-area:1/1;display:flex}
      .view-title .head-share:has(.share-lap){margin-right:clamp(16px,1.45vw,20px)}
      .share-lap{width:52px;height:52px;min-width:52px;min-height:52px;padding:0;gap:0;justify-content:center;align-items:center}
      .share-lap svg{width:22px;height:22px}
      .share-label{position:absolute;width:1px;height:1px;overflow:hidden;clip-path:inset(50%);white-space:nowrap}
      @media(max-width:1189px){.compare-gap{min-width:88px;padding-inline:2px}}
      .lap-pill{height:52px;min-height:52px;grid-template-columns:50px 32px minmax(0,1fr) auto 28px;grid-template-rows:26px 24px;gap:0 5px;padding-right:3px}
      .lap-pill__lap{font:inherit}
      .lap-pill__side{grid-row:1/3;min-height:50px;width:50px}
      .lap-pill__body{display:contents}
      .lap-pill__main{grid-area:1/3/2/5;padding-right:94px;align-self:end;font-size:14px;line-height:20px}
      .lap-pill__logo{grid-area:1/2/3/3;width:32px;height:40px;align-self:center}
      .lap-pill__car{grid-area:2/3;align-self:start}
      .lap-pill__tags{grid-area:2/4;align-self:start;flex-wrap:nowrap;justify-content:flex-end;gap:6px}
      .lap-pill__time{grid-area:1/4;justify-self:end;pointer-events:none;align-self:end;line-height:21px}
      .lap-pill__actions{grid-area:1/5/3/6;justify-content:center}.lap-pill__change{min-width:0;width:100%}
      .compare-gap__label{margin-bottom:2px}
      @media(max-width:1100px){
        .lap-pill{grid-template-columns:50px 28px minmax(0,1fr) auto 28px;gap:0 4px}
        .lap-pill__logo{width:28px}
        .lap-pill__tags{gap:3px}
      }
      @media(min-width:1390px) and (max-width:1499px){
        .compare-gap{min-width:92px}
        .lap-pill{grid-template-columns:50px 28px minmax(0,1fr) auto 24px;gap:0 4px;padding-right:1px}
        .lap-pill__logo{width:28px}
        .lap-pill__car{letter-spacing:-.2px}
        .lap-pill__tags{gap:3px}
      }
      @media(min-width:1390px){
        --map-width:min(clamp(350px,26.4vw,432px),calc(100vw - 1040px));
        .view-head{margin-left:calc(var(--map-width) + var(--view-gap))}
        .analysis:not(:has(.analysis-note)) .layout-tracce{--track-top:-62px}
        .analysis:not(:has(.analysis-note)) .tracce-center{margin-top:var(--track-top)}
      }
      .trace-strip{padding-block:2px}
      .strip-row--sectors{height:28px}
      .strip-row--corners{height:26px;margin-top:0}
      .chart{padding-block:5px 2px}
      .chart-head{height:25px;min-height:25px;padding-bottom:1px}
      @media(pointer:coarse){.strip-row{height:34px}}
      .analysis:has(>.trace-skeleton){flex:1 1 0;min-height:0}
      &:has(.trace-skeleton) .lap-pill__body::before{
        content:'';grid-area:1/2/3/5;align-self:center;height:32px;
        background:linear-gradient(var(--rc-surface-3) 0 0) left center/9% 100%,
          linear-gradient(var(--rc-surface-3) 0 0) 15% top/32% 11px,
          linear-gradient(var(--rc-surface-3) 0 0) 30% bottom/65% 10px,
          linear-gradient(var(--rc-surface-3) 0 0) right top/23% 14px;
        background-repeat:no-repeat;
      }
      .layout-tracce.trace-skeleton{height:auto!important;contain:size}
      .layout-tracce{position:relative;grid-template-rows:minmax(0,1fr)}
      .layout-tracce::before{
        content:'';position:absolute;pointer-events:none;
        top:var(--track-top,0px);bottom:0;width:1px;
        left:calc(var(--map-width) + var(--view-gap) / 2);
        background:var(--rc-rule-y);
      }
      .panel--map{height:var(--map-width);max-height:50%;grid-template-rows:minmax(0,1fr)}
      .panel--map .map-wrap{display:grid;align-content:center}
      .tracce-center>details{
        border:0;padding:6px 0;
        background:var(--rc-rule-x) top/100% 1px no-repeat;
      }
      .tracce-center{overflow:visible;align-items:stretch}
      .tracce-center .under-map__page{min-height:0;max-height:100%}
      .tracce-center:has(.sector-rows){overflow:auto;overscroll-behavior:contain}
      .tracce-scroll{overscroll-behavior:contain}
      .tracce-center>details[open]{display:flex;flex-direction:column;min-height:0;flex:0 1 auto}
      .tracce-center>details[open]::details-content{min-height:0;display:flex;flex-direction:column;overflow:clip}
      .tracce-center summary{flex:none}
      .corner-list{max-height:none;overflow:auto;overscroll-behavior:contain}
      .tracce-center .under-map__page{overscroll-behavior:contain}
      .tracce-center .side-box--corners{min-height:0}
      .tracce-center .panel--map{align-self:center;width:100%}
      .strip-row--sectors button{line-height:20px;gap:8px;font-variant-numeric:tabular-nums}
      .strip-row--sectors button span{line-height:inherit}
      @container (min-width:156px){
        .strip-row--sectors .strip-long:has(~ .sg-loss,~ .sg-gain){margin-left:14px;margin-right:auto}
        .strip-row--sectors :is(.sg-loss,.sg-gain){margin-right:16px}
      }
      @container (max-width:155px){
        .strip-row--sectors .strip-long{display:none}
        .strip-row--sectors .strip-short{display:inline}
      }
      @container (max-width:97px){
        .strip-row--sectors :is(.sg-loss,.sg-gain){display:none}
      }
    }
  }
  @media(max-width:1199px){
    --map-width:265px;
    .lap-pill__side{width:52px}
  }
  @media(min-width:981px) and (max-width:1100px){
    --map-width:240px;
    .layout-tracce{height:var(--trace-height)!important}
    .tracce-scroll{overflow:auto}
    .tracce-right,.tracce-center{display:flex}
    .lap-pill{gap:4px}
    .lap-pill__side{width:42px}
    .lap-pill__logo{width:20px}
    .compare-gap{min-width:88px}
  }
  @media(max-width:980px){
    .layout-tracce{height:auto!important;grid-template-columns:minmax(0,1fr);grid-template-areas:'charts' 'track'}
    .tracce-center{display:grid;grid-template-columns:1fr 1fr;overflow:visible}
    .panel--map{grid-row:span 2;height:auto;align-self:start;overflow:clip}
    .panel--map>.map-wrap{height:auto;max-height:none}
    .tracce-right,.tracce-scroll{display:block;overflow:visible}
    .lap-pill__logo{width:21px}
    .lap-pill{gap:4px}
    .lap-pill__body{grid-area:1/3}.lap-pill__side{grid-area:1/1}
  }
  @media(max-width:790px){
    .compare{grid-template-columns:minmax(0,1fr);gap:4px}
    .compare-gap{display:flex;align-items:center;justify-content:center;gap:8px;min-height:22px}
    .compare-gap__label{margin:0}
    .view-title{flex-wrap:wrap;gap:6px}
    .view-car{font-size:14px}.view-car img{height:23px}
    .tracce-center{display:flex}
    .strip-row--sectors button{font-size:12px;gap:4px}
    @media(max-width:360px){
      .strip-row--sectors{height:40px}
      .strip-row--sectors button{flex-direction:column;gap:1px;line-height:1.15}
    }
    .strip-row--sectors .strip-long{display:none}.strip-row--sectors .strip-short{display:inline}
    .lap-pill__side{height:100%;width:44px;min-height:64px;font-size:12px}
    .lap-pill{min-height:66px}
  }
}

.view-tabs.detail-tabs{position:relative;display:grid;grid-template-columns:repeat(2,minmax(0,1fr));width:min(100%,304px);margin:0 auto;min-height:50px}
.view-tabs.detail-tabs button{position:relative;cursor:pointer;padding:0 20px;font:italic 700 16px 'Racer Display',sans-serif;color:var(--rc-ink-muted);text-transform:uppercase;background:none;border:0}
.view-tabs.detail-tabs button.active{color:var(--rc-ink)}
.view-tabs.detail-tabs .tabsbar__indicator{width:50%;transform:translateX(0)}
.view-tabs.detail-tabs .tabsbar__indicator.on-telemetry{transform:translateX(100%)}
.view-head>.view-tabs.detail-tabs{margin-bottom:14px}
@keyframes detail-appear{from{opacity:0;transform:translateY(4px)}to{opacity:1;transform:none}}

</style>
<style scoped lang="scss">
.session-detail-page {
  .session-header--compact { margin: 0 0 14px; }
  .master-detail { background: transparent; border: 0; }
  .master-detail::before { top: 0; bottom: 0; }
  .master { padding: 0 20px 12px 0; }
  .swipe-hint { display: none; }
  .single-kind { float: right; line-height: 40px; font-size: 13px; color: var(--rc-ink-muted); }
  .analysis-mode { margin: 0 0 14px; }
  .stint-reference { grid-template-columns: 1fr auto; align-items: baseline; gap: 6px; }
  .stint-reference > strong { font-size: 15px; }
  .stint-reference > span, .stint-reference > small, .stint-columns { font-size: 12px; }
  .stint-reference > small { grid-column: 1 / -1; }
  .detail { padding: 4px 0 0 24px; }
  .stint-stats-card:not(.compare-layout) {
    margin-bottom: 16px;
    .ssc-progress-section { padding: 12px 0 0; gap: 12px; }
    .ssc-progress-row { gap: 6px; }
    .ssc-progress-bar { height: 3px; }
    .ssc-td, .ssc-th { padding-block: 8px; }
    .ssc-table-header { background: transparent; }
    .ssc-td--label { font-size: 12px; }
    .stint-context-data { gap: 12px 16px; }
    .stint-context dt { margin-bottom: 3px; }
    .stint-context dd { font-size: 15px; }
  }
  .stint-stats-card .ssc-table--solo {
    display: grid;
    grid-template-columns: 1fr 1fr auto;
    align-items: center;
    gap: 12px;
    .ssc-table-header { grid-column: 3; grid-row: 1; display: flex; border: 0; }
    .ssc-th:not(.ssc-th--theo), .ssc-table-row > :nth-child(n+3) { display: none; }
    .ssc-th--theo { display: flex; gap: 6px; font-size: 12px; font-weight: 400; text-transform: none; }
    .ssc-table-row { display: grid; grid-template-columns: minmax(0, 1fr); gap: 4px; border: 0; }
    .ssc-td { padding: 0; text-align: left; justify-content: start; }
  }
  .chart-section { padding-top: 16px; }
  .chart-header-row { margin-bottom: 8px; }
  .chart-wrap { height: clamp(210px, 28vh, 320px); background: transparent; }
  .laps-section { margin-top: 20px; }
  @media (max-width: 1200px) {
    .stint-stats-card:not(.compare-layout) .stint-context {
      margin-top: 14px; padding-top: 12px; gap: 14px; flex-wrap: wrap;
      .stint-context-data { grid-template-columns: repeat(auto-fit,minmax(106px,1fr)); flex-basis: 100%; }
    }
  }
  @media (max-width: 860px) {
    .master { padding: 0 0 12px; }
    .detail { padding: 14px 0 0; }
    .analysis-mode { margin-bottom: 10px; }
    .session-header--compact { gap: 8px; }
    .session-header--compact .header-id { gap: 7px 10px; }
    .stint-stats-card .ssc-table--solo {
      grid-template-columns: 1fr 1fr;
      .ssc-table-header { grid-column: 1 / -1; grid-row: 2; justify-content: start; }
      .ssc-th--theo { padding: 0; }
    }
  }
  @media (max-width: 700px) {
    &.session-detail-page--wide { padding-inline: 16px; }
    .track-name { font-size: 22px; }
    .session-header--compact .header-actions { width: 100%; justify-content: space-between; }
    .session-header--compact .meta-when { font-size: 13px; }
    .stint-stats-card:not(.compare-layout) .stint-context .stint-context-data { grid-template-columns: repeat(3,minmax(0,1fr)); }
    .stint-context-duration { grid-column: span 2; }
    .stint-context dd { overflow-wrap: anywhere; }
    .chart-zoom-hint { display: none; }
    .chart-wrap { height: 205px; }
    .stint-columns, .stint-item.stint-item--builder { column-gap: 6px; }
  }
}

.session-detail-page {
  .master-detail--single {
    grid-template-columns: minmax(0, 1fr);
    &::before { display: none; }
    .master { position: static; padding: 0; border: 0; overflow: visible; }
    .analysis-mode { max-width: 310px; margin: 0; }
    .detail { padding: 12px 0 0; }
    .stint-reference, .stint-list, .stint-columns { display: none; }
    .stint-stats-card:not(.compare-layout) {
      grid-template-columns: minmax(0,1fr);
      .stint-context { grid-column: 1; grid-row: 3; border: 0; padding: 0; margin: 14px 0 0; }
      .stint-context-data { grid-template-columns: repeat(5,minmax(0,1fr)); }
      .stint-context-duration, .stint-context-fuel { grid-column: auto; }
      .stint-target { display: flex; flex-wrap: wrap; align-items: center; gap: 8px 14px; padding-top: 12px; margin-top: 12px; }
      .stint-target > strong { font-size: 18px; }
      .ssc-progress-section { display: flex; flex-wrap: wrap; gap: 12px 32px; }
    }
    .stint-stats-card--summary {
      .ssc-table--solo { display: flex; align-items: center; }
      .ssc-th--theo { padding: 0; }
      .ssc-table-row { display: none; }
      .ssc-progress-section { padding-top: 4px; }
    }
    @media (min-width: 990px) {
      .stint-stats-card--summary:not(.compare-layout) {
        grid-template-columns: 260px minmax(0,1fr);
        .stint-context { grid-column: 2; grid-row: 1 / span 2; margin: 0; align-self: center; }
      }
    }
    @media (max-width: 700px) {
      .analysis-mode { max-width: none; }
      .single-kind { margin-left: 12px; }
      .stint-stats-card:not(.compare-layout) .stint-context .stint-context-data { grid-template-columns: repeat(3,minmax(0,1fr)); }
      .stint-stats-card:not(.compare-layout) .stint-context-duration { grid-column: span 2; }
    }
  }
  .ssc-table--solo .ssc-theory-meta .reference-popover { left: auto; right: 0; }
  @media (max-width: 860px) {
    .ssc-table--solo .ssc-theory-meta .reference-popover { right: auto; left: -175px; width: min(340px, calc(100vw - 56px)); }
  }
  @media (max-width: 550px) {
    .stint-stats-card:not(.compare-layout) .ssc-table:not(.ssc-table--solo) {
      .ssc-table-header, .ssc-table-row { grid-template-columns: 42px minmax(0,1fr) 56px minmax(0,1.25fr); gap: 3px; }
      .ssc-th--theo { flex-wrap: wrap; gap: 0; }
      .ssc-th { font-size: 10px; }
      .ssc-td--value { font-size: clamp(13px, 4vw, 17px); }
      .ssc-delta { font-size: 13px; }
    }
  }
}

.session-detail-page {
  .stint-stats-card:not(.compare-layout) .ssc-td--value { font-family: var(--rc-font-body); font-variant-numeric: tabular-nums; }
  .stint-stats-card--summary .ssc-table--solo .ssc-th--theo { position: relative; }
  .stint-stats-card--summary .ssc-table--solo .ssc-theory-meta { position: static; }
  .stint-stats-card--summary .ssc-table--solo .ssc-theory-meta .reference-popover { left: 0; right: auto; top: 100%; }
  .master-detail--single .stint-stats-card:not(.compare-layout) .ssc-progress-row { width: auto; }
  @media (min-width: 1001px) {
    .master-detail--single .stint-stats-card:not(.compare-layout,.stint-stats-card--summary) {
      grid-template-columns: minmax(0, 1fr) minmax(330px, 32%);
      gap: 12px 32px;
      .stint-context { display: block; grid-column: 2; grid-row: 1 / span 2; border-left: 1px solid var(--rc-line); border-image: var(--rc-rule-y-soft) 1; padding-left: 24px; margin: 0; }
      .stint-context-data { grid-template-columns: 1.25fr 1fr 1fr; }
      .stint-context-duration { grid-column: span 2; }
      .stint-context-fuel { grid-column: auto; }
      .stint-target small { flex-basis: 100%; }
      .ssc-progress-section { padding-top: 0; flex-direction: row; }
    }
  }
  @media (max-width: 700px) {
    .swipe-hint { display: inline; margin-left: 6px; color: var(--rc-ink-muted); font: 16px var(--rc-font-body); }
    // At rest show the three timing columns. Swiping reveals sectors and conditions.
    .laps-table-wrap { container-type: inline-size; border-radius: 0; }
    .laps-table:not(.laps-table--compare) {
      th:first-child { width: auto; min-width: 25cqi; }
      .time { min-width: 41cqi; }
      .delta { min-width: 34cqi; }
      .lap-number-cell { max-width: 25cqi; white-space: normal; }
      .lap-state { margin: 0 2px; overflow-wrap: anywhere; }
      th, td { box-sizing: border-box; }
    }
    .stint-stats-card .ssc-table--solo .ssc-th--theo { flex-wrap: wrap; }
  }
}
</style>

<!-- Global styles for the teleported "Confronto attivato" toast (it lives in AppNotifications' column). -->
<style lang="scss">
@use '@/assets/scss/phone' as phone;
@use '~/assets/scss/racing-toast' as toast;

// PIP-653: the site's racing toast (see-through, cut corner, colour bar), no rounded card.
.autoselect-notification {
  @include toast.toast;
  --toast-tone: #22c55e;
}
.autoselect-notification-text { flex: 1 1 auto; }
.autoselect-notification-action {
  padding: 4px 10px; border: 1px solid var(--rc-divider); border-radius: 0; background: transparent; color: var(--rc-ink);
  font: 600 12px var(--font-primary); white-space: nowrap; cursor: pointer; transition: background-color 140ms ease, border-color 140ms ease;
  &:hover { background: var(--rc-surface-2); border-color: #ffffffa6; }
  &:focus-visible { outline: 2px solid var(--rc-ink); outline-offset: 2px; }
}
.autoselect-notification-close {
  padding: 2px 4px; border: 0; background: none; color: #ffffff80; font-size: 14px; cursor: pointer; transition: color 140ms ease;
  &:hover { color: var(--rc-ink); }
  &:focus-visible { outline: 2px solid var(--rc-ink); outline-offset: 2px; }
}
@include toast.toast-motion(autoselect-toast);

.coach-insight-banner {
  display: flex;
  gap: var(--spacing-md, 16px);
  padding: var(--spacing-lg, 16px);
  margin-bottom: var(--spacing-lg, 16px);
  background: var(--bg-surface, #1e1e1e);
  border-radius: var(--radius-md, 8px);
  border-left: 4px solid var(--text-muted);
}
.coach-insight-banner.positive {
  border-left-color: #10b981;
  background: rgba(16, 185, 129, 0.05);
}
.coach-insight-banner.negative {
  border-left-color: #ef4444;
  background: rgba(239, 68, 68, 0.05);
}
.coach-insight-banner.actionable {
  border-left-color: var(--accent-primary);
  background: rgba(var(--accent-primary-rgb, 255, 215, 0), 0.05);
}

.insight-icon {
  font-size: 24px;
}

.insight-content {
  display: flex;
  flex-direction: column;
  gap: 4px;
}

.insight-title {
  margin: 0;
  font-size: var(--font-size-lg, 18px);
  color: var(--text-primary);
  font-weight: 600;
}

.insight-details {
  margin: 0;
  color: var(--text-secondary);
  font-size: var(--font-size-md, 14px);
}
// PIP-823: under a finger there is no Ctrl nor wheel.
@media (pointer: coarse) { .chart-zoom-hint { display: none; } }
// On a tablet the navigation takes a strip on the left: the two laps go under the tabs, not over them.
@include phone.touch-wide {
  .session-detail-page .session-header.session-header--compact.session-header--laps { flex-wrap: wrap; > .header-laps { flex: 1 1 100%; order: 2; } > .header-actions { order: 1; } }
}
</style>

