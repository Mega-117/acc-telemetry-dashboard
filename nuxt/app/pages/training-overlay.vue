<script setup lang="ts">
import OverlayPlacementLock from '~/components/overlay/OverlayPlacementLock.vue'
import { trainingAvailability } from '~/services/telemetry/trainingAvailability'
import { availabilityLabel } from '~/services/telemetry/featureAvailability'
import { gameUiSupport } from '~/services/telemetry/gameCatalog'
import { commonContextKey } from '~/services/telemetry/commonLive'
import { completedLapHoldSample } from '~/utils/completedLapHoldSample'
import { usePresentationInterval, usePresentationVisibility } from '~/composables/usePresentationVisibility'
const presentationVisible = usePresentationVisibility()
import { useOverlayRegionApi } from '~/composables/useOverlayRegionApi'
import { withRecoveryDeadline } from '~/services/overlay/telemetryRecovery'
import { computed, shallowRef, nextTick, onBeforeUnmount, onMounted, ref, watch } from 'vue'
import {
  resolveTrainingOverlayModeId,
  resolveTrainingOverlayTrainingId,
  trainingOverlayStepTypeLabels,
  trainingOverlayTrainingList,
  type TrainingOverlayDurationModeId,
  type TrainingOverlayStep,
  type TrainingOverlayTraining,
  type TrainingOverlayId
} from '~/config/trainingOverlayCatalog'
import {
  type QualifyingVoiceScenario
} from '~/config/qualifyingVoiceNotifications'
import { useLiveStatePoller } from '~/composables/useLiveStatePoller'
import { useSimulatorPresence } from '~/composables/useSimulatorPresence'
import { useFastStatePoller } from '~/composables/useFastStatePoller'
import { useTrackingRecord } from '~/composables/useTrackingRecord'
import { useStopHold } from '~/composables/useStopHold'
import { useQualifyingVoice } from '~/composables/useQualifyingVoice'
import { useOverlaySize } from '~/composables/useOverlaySize'
import { useOverlayInteractionContract } from '~/composables/useOverlayInteractionContract'
import { useTrainingSelection, type PlanPreviewChip } from '~/composables/useTrainingSelection'
import { useSessionOrchestrator } from '~/composables/useSessionOrchestrator'
import {
  useOverlaySettings, resolveOverlayOriginCorner, resolveOverlayOriginMode,
  resolveAutoAdvanceSeconds,
  type OverlayOriginCorner, type OverlayOriginMode,
} from '~/composables/useOverlaySettings'
import { ArrowLeft, Bell, ChevronLeft, ChevronRight, CircleCheck, CircleMinus, Timer, Power, Check, LoaderCircle, Target, Flag, Info, Sparkles, Toolbox, X, Volume2, Wrench } from '@lucide/vue'
import ControlKViewHeader from '~/components/overlay/ControlKViewHeader.vue'
import SpotterSettingsPanel from '~/components/overlay/SpotterSettingsPanel.vue'
import { useViewFade } from '~/composables/useViewFade'
import { demoMoving, demoStationary, voiceDemo, resetDemo } from '~/services/spotter/voiceDemo'
import ControlKNews from '~/components/overlay/ControlKNews.vue'
import { useAppNewsButton } from '~/composables/useAppNews'
import ControlKEngineerPanel from '~/components/overlay/ControlKEngineerPanel.vue'
import { stopPopupAsk } from '~/services/overlay/stopPopup'
import { createGridPopup } from '~/services/overlay/gridPopup'
import { isAccGt3Car } from '~/services/overlay/accGt3Cars'
import QuickCountdown from '~/components/overlay/QuickCountdown.vue'
import { useQuickCountdown } from '~/composables/useQuickCountdown'
import QuickPanelVoiceControls from '~/components/overlay/QuickPanelVoiceControls.vue'
import PressureTestPanel from '~/components/overlay/PressureTestPanel.vue'
import { isSpotterFeatureAllowed, resolveSpotterSessionMode, toggleCurrentSessionMode, voiceSessionType, type SpotterSessionMode } from '~/services/spotter/spotterSessionPolicy'
import { quickPanelActionHint } from '~/services/overlay/quickPanelActionHint'
import OverlaySelectSetup from '~/components/overlay/OverlaySelectSetup.vue'
import OverlayHud from '~/components/overlay/OverlayHud.vue'
import SetupFuelPanel from '~/components/overlay/SetupFuelPanel.vue'
import InfoTargetSetup from '~/components/overlay/InfoTargetSetup.vue'
import SectorReferenceSetup from '~/components/overlay/SectorReferenceSetup.vue'
import TestModeBadge from '~/components/overlay/TestModeBadge.vue'
import OverlaySoftwareCursor from '~/components/overlay/OverlaySoftwareCursor.vue'
import PitwallOverlayButton from '~/components/pitwall/PitwallOverlayButton.vue'
import ControlKFriendRequests from '~/components/overlay/ControlKFriendRequests.vue'
import { resolveOverlayKeyboardCommand, type OverlayInputCommand } from '~/services/overlay/overlayInputModel'
import { resetsOverlayMenuOnHide } from '~/services/overlay/overlayActionNavigation'
import { useOverlayActionSelection } from '~/composables/useOverlayActionSelection'
import {
  normalizeQaBotSnapshot,
  qaBotPresentation,
  type QaBotSnapshot,
} from '~/services/overlay/qaBotPresentation'
import { pressureActionPresentation, pressureOriginLine, pressureOutcomeMessage, pressureProgressBadge } from '~/services/overlay/pressureActionPresentation'
import { CONTROL_K_SETTLE_MS, createControlKContextTracker, type ControlKContext } from '~/services/overlay/controlKContext'
import { reportHudTrace } from '~/services/overlay/hudTrace'
import { notificationItemFromElement as readNotificationItem, notificationRank, expireOutcomeCards, pickControlKStatus,
  type ControlKNotificationItem, type ControlKNotificationKind, type ControlKStatusMessage } from '~/services/overlay/controlKStatus'
import { useTrackVoiceReferenceAvailability } from '~/composables/useTrackVoiceReferenceAvailability'
import { formatInfoLapTime } from '~/utils/infoPresentation'
import { commonBoolean } from '~/services/telemetry/commonLive'
import { usePublicPath } from '~/composables/usePublicPath'
import { useDevTestMode } from '~/composables/useDevTestMode'
import { useFirebaseAuth } from '~/composables/useFirebaseAuth'
import { resolveLocalRuntimeCapability } from '~/services/auth/localIdentityBridge'
import { useSpotterVoiceSettings } from '~/composables/useSpotterVoiceSettings'
import { useI18n, type TranslationKey } from '~/i18n'

definePageMeta({ layout: false })

const { getPublicPath } = usePublicPath()
const { t } = useI18n()
useHead({
  htmlAttrs: { class: 'training-overlay-document' },
  bodyAttrs: { class: 'training-overlay-runtime' },
})

// ─── Types ───────────────────────────────────────────────────────────────────
type OverlayPhase = 'loading' | 'launcher' | 'select' | 'running' | 'paused' | 'expired' | 'completed'
type OverlayCommand = Exclude<OverlayInputCommand, 'toggle'>
type OverlaySizePreset = 'launcher' | 'placement' | 'select' | 'session' | 'expired' | 'completed'
type OverlaySize = { width: number; height: number }
type PrimaryOverlayAction = 'open-selection' | 'start' | 'pause' | 'resume' | 'complete-step' | 'next' | 'reset' | 'none'

interface TrainingOverlaySettings {
  quickPanelLayout?: 'vertical' | 'horizontal'
  hasConfiguredPosition?: boolean; lastTrainingId?: string
  lastDurationId?: TrainingOverlayDurationModeId; soundEnabled?: boolean
  spotterEnabled?: boolean
  autoDimDuringRun?: boolean; autoAdvanceStep?: boolean; autoAdvanceSeconds?: number
  originMode?: OverlayOriginMode
  originCorner?: OverlayOriginCorner
  enableVoicePointRecorder?: boolean
}
interface InfoTargetSettings {
  active: boolean
  targetTimeMs: number | null
  toleranceMs: number
  keepBetweenSessions: boolean
}


// ─── Constants ───────────────────────────────────────────────────────────────
const OVERLAY_WORK_AREA_SIZE: OverlaySize = { width: 472, height: 768 }
const AUTO_DIM_DELAY_MS = 10_000
const AUTO_DIM_RESTORE_MS = 10_000
const AUTO_DIM_OPACITY = 0.6
const PRIMARY_ACTION_DEBOUNCE_MS = 450
// Le dimensioni delle card vivono solo nello SCSS (fonte unica, PIP-92);
// la finestra Electron si adatta alla superficie misurata via useOverlaySize.
const overlayShortcuts = computed(() => [
  { label: t('controlK.shortcuts.overlay'), value: 'Ctrl+K' },
  { label: t('controlK.shortcuts.action'), value: 'Ctrl+N' },
  { label: t('controlK.shortcuts.mute'), value: 'Ctrl+M' },
  { label: t('controlK.shortcuts.stop'), value: 'Ctrl+Alt+S' },
  { label: t('controlK.shortcuts.back'), value: 'Ctrl+B' },
])

// ─── Core State ──────────────────────────────────────────────────────────────
// PIP-705 (decisione utente 02/11): Preparazione e Allenamento tolti. Nessun pulsante, Ctrl+N
// o ripresa automatica avvia piu' un allenamento; il motore resta finche' la tappa 4
// dell'iniziativa Affidabilita' (Ctrl+K) non lo cancella con una revisione dedicata.
const TRAINING_REMOVED = true
const selectedTrainingId = ref<TrainingOverlayId>('tracktitan_input')
const selectedModeId = ref<TrainingOverlayDurationModeId>('short30')
const activeStepIndex = ref(0)
const phase = ref<OverlayPhase>('loading')
// Restored from the existing local Electron preferences before showing the launcher.
// PIP-705: always vertical outside ACC (the switch is gone); the dev preview still flips it.
const quickPanelLayout = ref<'vertical' | 'horizontal'>('vertical')
const isAccQuickPanel = computed(() => simulatorPresence.gameId.value === 'acc')
// Only the local development build exposes QA tools, never the installer build.
// Declared before any watcher reads the layout (the preview is part of it).
const showQuickPanelDevTools = import.meta.dev
const previewAllQuickPanelButtons = ref(false)
const isFullQuickPanelPreview = computed(() => showQuickPanelDevTools && previewAllQuickPanelButtons.value)
// PIP-556: ACC has its own single layout (Guida/Pausa), neither vertical nor horizontal.
// The development preview shows the same full ACC set.
// PIP-817 (rule R3): "Novità" opens with the game closed too, in the look of the ACC panel
const isNewsOpen = ref(false)
const usesAccLayout = computed(() => isAccQuickPanel.value || isFullQuickPanelPreview.value || isNewsOpen.value)
const isHorizontalQuickPanel = computed(() => phase.value === 'launcher' && !usesAccLayout.value
  && !isTargetSetupOpen.value && !isSectorReferenceSetupOpen.value && !isFuelSetupOpen.value && !isQuickTimerOpen.value && !isEngineerOpen.value && !isStopPopup.value
  && quickPanelLayout.value === 'horizontal')
const remainingMs = ref(0)
const isElectronRuntime = ref(false)
const {
  selectedVoice: spotterVoice,
  referencesEnabled: trackVoiceReferencesEnabled,
  coachEnabled: spotterEnabled,
  load: loadSpotterVoiceSettings,
  setReferencesEnabled,
  setCoachEnabled,
  targetLapVoiceEnabled,
  setTargetLapVoiceEnabled,
  pressureWarningsEnabled,
  setPressureWarningsEnabled,
  referenceSessionModes,
  lapTimeSessionModes,
  pressureWarningSessionModes,
  targetLapSessionModes,
  setReferenceSessionModes,
  setLapTimeSessionModes,
  setPressureWarningSessionModes,
  setTargetLapSessionModes,
  spotterRadioEnabled,
  boxProposalsEnabled,
  setSpotterRadioEnabled,
} = useSpotterVoiceSettings()
const { canEnterApp, isSecondaryLocalRuntime, isLocalRuntimeAttested } = useFirebaseAuth()
const canUseSpotterControls = computed(() => resolveLocalRuntimeCapability({
  isSecondaryLocalRuntime: isSecondaryLocalRuntime.value,
  isLocalRuntimeAttested: isLocalRuntimeAttested.value,
  canEnterApp: canEnterApp.value,
}))
// La selezione volante usa ID semantici e ricalcola il DOM a ogni comando.
const overlayRoot = ref<HTMLElement | null>(null)
const actionSelection = useOverlayActionSelection(overlayRoot, () =>
  phase.value !== 'loading',
  // PIP-518: both layouts reorder sections with CSS, so the wheel follows the screen.
  () => !!overlayRoot.value?.querySelector('.overlay-content--launcher .launcher-tools'),
)
const { selectedId: selectedWheelActionId, first: selectFirstWheelAction,
  next: selectNextWheelAction, activate: activateSelectedWheelAction } = actionSelection
const hoveredQuickPanelAction = ref<string | null>(null)
// PIP-522: one context line. A selected Pressioni that cannot run says why
// instead of what it does; every other action keeps its description.
const quickPanelHint = computed(() => {
  const actionId = hoveredQuickPanelAction.value ?? selectedWheelActionId.value
  if (actionId === 'pressure' && quickPanelPressureState.value.state !== 'ready') return t('controlK.pressureHint', { guidance: dryPressurePresentation.value.guidance })
  // Owner 12/12 (PIP-792): with a car that is no GT3 the two stay in their place, off
  if ((actionId === 'engineer' || actionId === 'pressure-test') && !boxForCar.value) return t('controlK.gt3Only')
  return quickPanelActionHint(actionId)
})
function updateQuickPanelHint(event: Event) {
  const button = event.target instanceof Element ? event.target.closest<HTMLButtonElement>('button') : null
  hoveredQuickPanelAction.value = button?.dataset.overlayWheelAction ?? button?.dataset.quickPanelHint ?? null
}
watch(selectedWheelActionId, () => { hoveredQuickPanelAction.value = null })
const preparingReopen = ref(false)
const isPointerOnOverlaySurface = ref(false)
const isFuelSetupOpen = ref(false)
const isQuickTimerOpen = ref(false)
// PIP-532: errors, pressure plan, friend requests and fuel status live in one
// "Notifiche" view instead of stretching the panel under the buttons. The
// components stay mounted (running automations keep their state); only the
// view decides what is shown.
const isNotificationsOpen = ref(false)
// PIP-800 (owner 14/12): Imposta spotter takes the whole panel, like Notifiche; opened from the Avvisi view, its ←
// goes back there with the gear selected.
const isSpotterSettingsOpen = ref(false)
// PIP-801 (owner 14/12): the first time the spotter is switched on, its settings open with the voice questions' intro
function toggleSpotterRadio() {
  const on = !spotterRadioEnabled.value
  setSpotterRadioEnabled(on)
  if (on && typeof window !== 'undefined' && window.localStorage.getItem('acc.spotter.voiceIntroSeen') !== '1') openSpotterSettings()
}
function openSpotterSettings() {
  isNotificationsOpen.value = false
  isToolsViewOpen.value = false
  isVoiceViewOpen.value = false
  isSpotterSettingsOpen.value = true
  void nextTick(() => {
    if (!isSpotterSettingsOpen.value) return
    if (overlayRoot.value?.querySelector('[data-overlay-wheel-action="spotter-voice-intro-ok"]'))
      actionSelection.preferWhenAvailable(['spotter-voice-test'], 'spotter-voice-intro-ok')
    else actionSelection.select('spotter-group-side')
  })
}
function closeSpotterSettings() {
  if (voiceDemo.active) { resetDemo(); return }
  actionSelection.cancelPreference()
  if (!isSpotterSettingsOpen.value) return
  isSpotterSettingsOpen.value = false
  isVoiceViewOpen.value = true
  void nextTick(() => { if (isVoiceViewOpen.value) actionSelection.select('spotter-settings') })
}
// PIP-817 (owner 23/12, rules N1-N3): "Novità", the last button of Ctrl+K, until "Nascondi"; never while racing or qualifying.
const appNews = useAppNewsButton()
const newsPanel = ref<InstanceType<typeof ControlKNews> | null>(null)
const newsPoint = ref<'talk' | 'strategy' | 'references' | null>(null)
function openNews() {
  isNotificationsOpen.value = isToolsViewOpen.value = isVoiceViewOpen.value = isSpotterSettingsOpen.value = false
  newsPoint.value = null
  isNewsOpen.value = true
  appNews.markSeen()
}
function closeNews() {
  if (!isNewsOpen.value) return
  isNewsOpen.value = false
  void nextTick(() => actionSelection.select(newsShown.value ? 'news' : 'pitwall'))
}
function hideNews() { appNews.hide(); closeNews() }
const notificationsBody = ref<HTMLElement | null>(null)
const notificationCount = ref(0)
let notificationErrorCount = 0
let notificationObserver: MutationObserver | null = null
const NOTIFICATION_ITEMS = '.fuel-status, .pressure-plan, .control-k-request, .quick-panel-pressure-status, .pressure-test__result, .pressure-test__error'
const NOTIFICATION_ERRORS = '.fuel-status--error, .quick-panel-pressure-status--error, .control-k-request__error, .pressure-test__error'
// PIP-556: Notifiche never opens by itself. A new error is announced at once in
// the status line with its category and turns the bell red; opening the view
// marks the errors as read. Cards leave by themselves when the problem is gone.
// The bell counts only what is new; read outcomes leave when Notifiche closes,
// "Svuota" clears everything that does not wait for a decision.
const unreadNotificationErrors = ref<ControlKNotificationItem[]>([])
const notificationUnread = ref(0)
const notificationErrors = computed(() => unreadNotificationErrors.value.length)
const seenNotifications = new Set<string>()
const clearedNotifications = new Set<string>()
let visibleNotifications: ControlKNotificationItem[] = []
// One short pulse of the bell for a new error, never a continuous blink.
const notificationPulse = ref(false)
let notificationPulseTimer: ReturnType<typeof setTimeout> | null = null
function countNotifications() {
  const body = notificationsBody.value
  const items = body ? [...body.querySelectorAll<HTMLElement>(NOTIFICATION_ITEMS)]
    .filter(element => !element.parentElement?.closest(NOTIFICATION_ITEMS))
    .map(element => ({ element, item: readNotificationItem(element) })) : []
  // PIP-697: a card that left the page is forgotten, so the same text later (a new estimate with
  // the same values, the same error again) is shown again instead of staying hidden for good.
  const present = new Set(items.map(({ item }) => item.key))
  for (const key of [...clearedNotifications]) if (!present.has(key)) clearedNotifications.delete(key)
  for (const { element, item } of items) element.hidden = clearedNotifications.has(item.key)
  const visible = items.filter(({ item }) => !clearedNotifications.has(item.key))
  // ACC shows one whole card at a time: friend request, errors, decisions, outcomes (PIP-697).
  visible.sort((a, b) => notificationRank(a.item) - notificationRank(b.item))
  if (expireOutcomes(visible.map(({ item }) => item))) { countNotifications(); return }
  notificationPages.value = visible.length
  notificationPage.value = Math.min(notificationPage.value, Math.max(0, visible.length - 1))
  visible.forEach(({ element }, index) => element.toggleAttribute('data-ck-offpage', usesAccLayout.value && index !== notificationPage.value))
  visibleNotifications = visible.map(({ item }) => item)
  notificationCount.value = visibleNotifications.length
  if (isNotificationsOpen.value) visibleNotifications.forEach(item => seenNotifications.add(item.key))
  const unread = visibleNotifications.filter(item => !seenNotifications.has(item.key))
  notificationUnread.value = unread.length
  const unreadErrors = unread.filter(item => item.kind === 'error' && item.announce)
  if (unreadErrors.length > unreadNotificationErrors.value.length && usesAccLayout.value) pulseNotifications()
  unreadNotificationErrors.value = unreadErrors
  notificationErrorCount = unreadErrors.length
  if (!visibleNotifications.length && isNotificationsOpen.value) closeNotifications()
}
// PIP-697: an outcome ("pressioni applicate", fuel set, estimate result) leaves by itself
// after OUTCOME_VISIBLE_MS, unless the driver is reading Notifiche (closing it clears them anyway).
const outcomeSeenAt = new Map<string, number>()
let outcomeExpiryTimer: ReturnType<typeof setTimeout> | null = null
/** Returns true when it cleared expired cards now (the caller recounts). */
function expireOutcomes(visible: ControlKNotificationItem[]): boolean {
  if (outcomeExpiryTimer) { clearTimeout(outcomeExpiryTimer); outcomeExpiryTimer = null }
  const { expired, nextInMs } = expireOutcomeCards(visible, outcomeSeenAt, Date.now())
  if (isNotificationsOpen.value) return false
  // A DOM update can arrive after the due time but before the timer: clear those cards now.
  if (expired.length) { expired.forEach(key => clearedNotifications.add(key)); return true }
  if (nextInMs !== null) outcomeExpiryTimer = setTimeout(() => { outcomeExpiryTimer = null; countNotifications() }, nextInMs)
  return false
}
onBeforeUnmount(() => { if (outcomeExpiryTimer) clearTimeout(outcomeExpiryTimer) })
function pulseNotifications() {
  if (notificationPulseTimer) clearTimeout(notificationPulseTimer)
  notificationPulse.value = true
  notificationPulseTimer = setTimeout(() => { notificationPulse.value = false; notificationPulseTimer = null }, 700)
}
onBeforeUnmount(() => { if (notificationPulseTimer) clearTimeout(notificationPulseTimer) })
function clearNotifications(kinds: ControlKNotificationKind[]) {
  visibleNotifications.filter(item => kinds.includes(item.kind)).forEach(item => clearedNotifications.add(item.key))
  countNotifications()
}
const notificationPage = ref(0)
const notificationPages = ref(0)
function showNotificationPage(step: 1 | -1) {
  if (notificationPages.value < 2) return
  notificationPage.value = (notificationPage.value + step + notificationPages.value) % notificationPages.value
  countNotifications()
}
function openNotifications() {
  isNewsOpen.value = false
  isSpotterSettingsOpen.value = false
  isVoiceViewOpen.value = false
  isToolsViewOpen.value = false
  notificationPage.value = 0
  isNotificationsOpen.value = true
  countNotifications()
  void nextTick(() => actionSelection.select('notifications-close'))
}
function closeNotifications() {
  if (!isNotificationsOpen.value) return
  isNotificationsOpen.value = false
  // Outcomes already read leave; errors stay until solved or cleared; decisions stay.
  if (usesAccLayout.value) clearNotifications(['info'])
  void nextTick(() => actionSelection.select(usesAccLayout.value ? 'notifications' : 'pitwall'))
}
// PIP-556: in Pausa the four voice alerts live behind one "Avvisi" button.
const isVoiceViewOpen = ref(false)
function openVoiceView() {
  isSpotterSettingsOpen.value = false
  isNotificationsOpen.value = false
  isToolsViewOpen.value = false
  isVoiceViewOpen.value = true
  void nextTick(() => actionSelection.select('coach'))
}
function closeVoiceView() {
  if (!isVoiceViewOpen.value) return
  isVoiceViewOpen.value = false
  void nextTick(() => actionSelection.select('voice-alerts'))
}
// PIP-784 (owner 09/12): in Pausa target lap, target sectors and the timer live behind one "Strumenti" button,
// like the voice alerts behind "Avvisi"; the second row is Box, Strumenti, Avvisi, Notifiche.
const isToolsViewOpen = ref(false)
function openToolsView() {
  isSpotterSettingsOpen.value = false
  isNotificationsOpen.value = false
  isVoiceViewOpen.value = false
  isToolsViewOpen.value = true
  void nextTick(() => actionSelection.select('target'))
}
function closeToolsView() {
  if (!isToolsViewOpen.value) return
  isToolsViewOpen.value = false
  void nextTick(() => actionSelection.select('tools'))
}
function closeOpenView() {
  if (isToolsViewOpen.value) closeToolsView()
  else closeVoiceView()
}
watch(notificationsBody, (body) => {
  notificationObserver?.disconnect()
  notificationObserver = null
  if (!body || typeof MutationObserver === 'undefined') { countNotifications(); return }
  notificationObserver = new MutationObserver(countNotifications)
  notificationObserver.observe(body, { childList: true, subtree: true, attributes: true, attributeFilter: ['class'] })
  countNotifications()
}, { flush: 'post' })
onBeforeUnmount(() => notificationObserver?.disconnect())
const fuelStintMinutes = ref(10)
function closeFuelSetup() { isFuelSetupOpen.value = false; void nextTick(() => actionSelection.select('fuel')) }
// PIP-777: the engineer's proposal view, opened like the fuel editor.
const isEngineerOpen = ref(false)
// Owner 11/12: ACC in a session (driving, pause, grid/pit menu, Setup) - the Box screen waits for its proposal with a spinner
const boxGameLive = computed(() => fastState.value.isFresh && ['cockpit', 'paused', 'menu', 'setup-menu'].includes(fastState.value.cockpit ?? ''))
// Owner 12/12 (PIP-792): a stop proposed by Box opens with its Conferma selected - one press confirms it.
function openEngineer() {
  isEngineerOpen.value = true
  void nextTick(() => {
    if (isEngineerOpen.value && !isStopPopup.value) {
      actionSelection.preferWhenAvailable(['engineer-stop-confirm', 'engineer-grid-apply'], 'engineer-close', 'engineer-stop-now')
      traceNavigation('open')
    }
  })
}
function closeEngineer() { actionSelection.cancelPreference(); isEngineerOpen.value = false; void nextTick(() => actionSelection.select('engineer')) }
// User 01/12 evening: Sara's stop proposal shows the Box screen as a pop-up with priority over whatever is open
// (a hidden Ctrl+K stays hidden: the pop-up is there when it opens). Conferma / No / Chiudi = back to the screen and
// the selection that were there. The other editors keep their state underneath.
const stopPopupHandled = ref(new Set<string>())
// The pop-up stays open while the stop is being written (Astra 12/12); decision 10 (17/12): a press while Box calculates
// does nothing, so nothing waits in the panel any more.
const stopPopupHold = ref<string | null>(null)
const stopPopupId = computed(() => isFullQuickPanelPreview.value ? null
  : stopPopupAsk(fastState.value.spotterEpisodes, fastState.value.spotterWithdrawn, !!fastState.value.tyreEngineer?.stop,
    stopPopupHandled.value, Date.now() / 1000, fastState.value.tyreEngineer?.declinedAtMs ?? null,
    spotterRadioEnabled.value && boxProposalsEnabled.value,   // PIP-800
    fastState.value.isInPitLane === true,                     // SARA-SOSTA-12
    fastState.value.tyreEngineer?.stop ?? null)
    // (Sol P1.9) a press still being written keeps it - never into the pit lane
    ?? (stopPopupHold.value && fastState.value.tyreEngineer?.stop && fastState.value.isInPitLane !== true ? stopPopupHold.value : null))
function onStopPopupPending(on: boolean) { stopPopupHold.value = on ? stopPopupId.value : null }
const isStopPopup = computed(() => stopPopupId.value !== null)
let selectionBeforeStopPopup: string | null = null
// (its watch sits after `fastState` is declared: a watch evaluates at once - Codex review 01/12 evening)
function endStopPopup() {
  const id = stopPopupId.value
  stopPopupHold.value = null
  if (id) stopPopupHandled.value = new Set([...stopPopupHandled.value, id])
  const back = selectionBeforeStopPopup
  selectionBeforeStopPopup = null
  void nextTick(() => { if (back) actionSelection.select(back) })
}
// PIP-526: the minutes editor opens on "+", never on "Torna al pannello".
function openFuelSetup() { isFuelSetupOpen.value = true; void nextTick(() => actionSelection.select(usesAccLayout.value ? 'fuel-minutes' : 'fuel-plus')) }
const isTargetSetupOpen = ref(false)
const targetSetup = ref<InstanceType<typeof InfoTargetSetup> | null>(null)
const isSectorReferenceSetupOpen = ref(false)
const customSectorsActive = ref(false)
const referenceBusy = ref(false)
async function refreshSectorReferenceState() {
  const settings = await getOverlayApi()?.hudOverlayGetSettings?.('sectors')
  customSectorsActive.value = settings?.deltaReference === 'custom'
}
async function disableReference(kind: 'target' | 'sectors') {
  if (referenceBusy.value) return
  referenceBusy.value = true
  try {
    if (kind === 'target') {
      const saved = await getOverlayApi()?.infoTargetSaveSettings?.({ targetTimeMs: null })
      if (!saved || saved.active) throw new Error('Target non disattivato')
      applyInfoTargetSettings(saved)
    } else {
      const current = await getOverlayApi()?.hudOverlayGetSettings?.('sectors')
      if (current?.deltaReference === 'custom' && !current.normalDeltaReference) {
        isSectorReferenceSetupOpen.value = true
        showVoicePointNotice(t('controlK.notices.pickSectorReference'), 'ok')
        return
      }
      const saved = await getOverlayApi()?.hudOverlaySaveSettings?.('sectors', { restoreNormalReference: true })
      if (!saved || saved.deltaReference === 'custom') throw new Error('Riferimenti non disattivati')
      customSectorsActive.value = false
    }
  } catch { showVoicePointNotice(t('controlK.notices.failed'), 'error') }
  finally { referenceBusy.value = false }
}
const sectorReferenceSetup = ref<InstanceType<typeof SectorReferenceSetup> | null>(null)
// PIP-556: editors with number fields take the wheel commands while a field is being edited.
const quickCountdownView = ref<InstanceType<typeof QuickCountdown> | null>(null)
const fuelEditor = ref<InstanceType<typeof SetupFuelPanel> | null>(null)
function closeSectorReferenceSetup() {
  if (!isSectorReferenceSetupOpen.value) return
  isSectorReferenceSetupOpen.value = false
  void nextTick(() => actionSelection.select('sector-references'))
}
async function saveSectorReferenceSetup() {
  await refreshSectorReferenceState()
  closeSectorReferenceSetup()
  // PIP-556: ACC keeps Control K open on the grid and confirms in the status line.
  if (usesAccLayout.value) {
    showVoicePointNotice(customSectorsActive.value ? t('controlK.notices.sectorTargetsOn') : t('controlK.notices.sectorBest'), 'ok')
    return
  }
  await getOverlayApi()?.trainingOverlayClose?.()
}
const infoTargetActive = ref(false)
const infoTargetTimeMs = ref(90_000)
const infoTargetToleranceMs = ref(500)
const infoTargetKeepBetweenSessions = ref(false)
const runtimeVoicePointRecorderAllowed = ref(false)
const showDevControls = computed(() => {
  if (import.meta.dev || runtimeVoicePointRecorderAllowed.value) return true
  if (typeof window === 'undefined') return false
  return ['localhost', '127.0.0.1', '::1', ''].includes(window.location.hostname)
})
let savedInfoTargetSettings: InfoTargetSettings | null = null
const isSaving = ref(false)
const voicePointRecorderEnabled = ref(false)

const voicePointNotice = ref<{ text: string; tone: 'ok' | 'error' } | null>(null)
let voicePointNoticeTimer: ReturnType<typeof setTimeout> | null = null

// Test-mode dev (PIP-106): comprime il budget del cronometro senza falsare
// l'identità degli step. Sorgente unica usata da timer, barra e auto-dim.
const { isTestMode, toggle: toggleTestMode, stepBudgetMs, init: initTestMode } = useDevTestMode()

// ─── API bridge ──────────────────────────────────────────────────────────────
const getOverlayApi = useOverlayRegionApi()

// The logger owns recommendation facts; Electron owns Setup input; this page
// only presents the versioned plan and never computes pressure corrections.
const dryPressureState = ref<any>({ state: 'unavailable', reason: 'telemetry_not_fresh' })
const dryPressurePresentation = computed(() => pressureActionPresentation(quickPanelPressureState.value))
const pressureBadge = computed(() => pressureProgressBadge(quickPanelPressureState.value))
// PIP-527: the target is the same for every tyre: shown once in the box header.
// PIP-552: origin of the correction (session, stint, lap, air temperature).
const pressureOrigin = computed(() => pressureOriginLine(quickPanelPressureState.value.origin))
const pressurePlanTargetPsi = computed<number | null>(() => {
  const value = (quickPanelPressureState.value.preview || []).find((row: any) => Number.isFinite(row?.targetPsi))?.targetPsi
  return Number.isFinite(value) ? value : null
})
// PIP-522: a success message leaves after 5 s; errors stay until the next action.
const PRESSURE_SUCCESS_VISIBLE_MS = 5000
const dismissedPressureOutcome = ref<string | null>(null)
const pressureOutcome = computed(() => {
  const outcome = pressureOutcomeMessage(quickPanelPressureState.value)
  return outcome && outcome.text !== dismissedPressureOutcome.value ? outcome : null
})

const isDryPressurePreviewOpen = ref(false)
const isDryPressureApplying = ref(false)
const dryPressureBridgeStatus = ref('Nessuna raccomandazione TEST attiva.')
const dryPressureActivity = usePresentationInterval(() => { void refreshDryPressureState() }, 500)
const qaBotState = ref<QaBotSnapshot>(normalizeQaBotSnapshot({
  state: 'OFF',
  reason: 'bot_off',
}))
const qaBotView = computed(() => qaBotPresentation(qaBotState.value))
const qaBotActivity = usePresentationInterval(() => { void refreshQaBotState() }, 250)
async function refreshQaBotState() {
  const api = getOverlayApi()
  if (!api?.trainingOverlayGetQaBotState) {
    qaBotState.value = normalizeQaBotSnapshot({
      state: 'BLOCKED',
      reason: 'qa_bot_runtime_missing',
    })
    return
  }
  try {
    qaBotState.value = normalizeQaBotSnapshot(await api.trainingOverlayGetQaBotState())
  } catch (_) {
    qaBotState.value = normalizeQaBotSnapshot({
      state: 'FAULT',
      reason: 'qa_bot_state_unavailable',
    })
  }
}
async function toggleQaBot() {
  const api = getOverlayApi()
  const action = qaBotView.value.action
  if (!api || action === 'none') return
  qaBotState.value = normalizeQaBotSnapshot({
    ...qaBotState.value,
    state: action === 'start' ? 'CHECKING' : 'STOPPING',
    reason: action === 'start' ? 'checking_preconditions' : 'user_stop',
  })
  try {
    const result = action === 'start'
      ? await api.trainingOverlayStartQaBot?.()
      : await api.trainingOverlayStopQaBot?.()
    qaBotState.value = normalizeQaBotSnapshot(result)
  } catch (_) {
    qaBotState.value = normalizeQaBotSnapshot({
      state: 'FAULT',
      reason: 'qa_bot_command_failed',
    })
  }
  await refreshQaBotState()
}
async function refreshDryPressureState() {
  const next = await getOverlayApi()?.trainingOverlayGetSetupPressureState?.()
  if (next) {
    dryPressureState.value = next
    scheduleOverlaySizeSync()
  }
}
async function applyDryPressure() {
  if (isDryPressureApplying.value) return
  // PIP-556: in ACC a press on an unavailable correction says why, at once.
  if (quickPanelPressureState.value.state !== 'ready') {
    showVoicePointNotice(t('controlK.notices.fixPressures', { guidance: dryPressurePresentation.value.guidance }), 'error')
    return
  }
  isDryPressureApplying.value = true
  dismissedPressureOutcome.value = null
  isDryPressurePreviewOpen.value = true
  await nextTick()
  try {
    const response = await getOverlayApi()?.trainingOverlayApplySetupPressure?.()
    if (!response?.accepted) {
      dryPressureState.value = {
        ...dryPressureState.value,
        state: response?.retryable ? 'ready' : 'blocked',
        reason: response?.reason || 'command_not_accepted',
        actionReasonCode: response?.reasonCode || null,
      }
    }
  } catch (_) { dryPressureState.value = { state: 'blocked', reason: 'command_not_accepted' } }
  finally { isDryPressureApplying.value = false }
  await refreshDryPressureState()
}
async function testDryPressure() {
  isDryPressurePreviewOpen.value = true
  dryPressureBridgeStatus.value = 'Creo una raccomandazione sintetica monouso…'
  try {
    const result = await getOverlayApi()?.trainingOverlayGeneratePressureQa?.()
    if (!result?.accepted) {
      dryPressureState.value = { ...dryPressureState.value, state: 'blocked', reason: result?.reason || 'Test non avviato: prerequisito tecnico non verificato. Nessun input inviato.' }
      dryPressureBridgeStatus.value = `Bloccato: ${result?.reason || 'controller senza esito verificato.'}`
    } else {
      dryPressureBridgeStatus.value = `Raccomandazione TEST pronta (${result.planId || 'id non disponibile'}). Usa il normale pulsante Regola pressioni.`
    }
  } catch (_) {
    dryPressureState.value = { ...dryPressureState.value, state: 'blocked', reason: 'Bridge Electron/controller interrotto. Nessun retry cieco.' }
    dryPressureBridgeStatus.value = 'Errore bridge: il controller non ha restituito un esito.'
  }
  await refreshDryPressureState()
}
async function restoreTestDryPressure() {
  dryPressureBridgeStatus.value = 'Rimuovo la raccomandazione TEST senza inviare input ACC…'
  try {
    const result = await getOverlayApi()?.trainingOverlayClearPressureQa?.()
    dryPressureBridgeStatus.value = result?.accepted ? 'Raccomandazione TEST rimossa.' : `Rimozione bloccata: ${result?.reason || 'fixture non disponibile.'}`
  } catch (_) {
    dryPressureState.value = { ...dryPressureState.value, state: 'blocked', reason: 'Ripristino non avviato: bridge/controller non disponibile. Nessun input inviato.' }
    dryPressureBridgeStatus.value = 'Errore bridge durante il ripristino.'
  }
  await refreshDryPressureState()
}

// ─── Composables ─────────────────────────────────────────────────────────────
const { liveLap, startLiveStatePolling, stopLiveStatePolling, resetLiveLap } =
  useLiveStatePoller(getOverlayApi, true)
const { fastState, startFastStatePolling, stopFastStatePolling } =
  useFastStatePoller(getOverlayApi, true)
// (Sol 07/12: a stop gone while a press waited ends the hold - the next proposal opens only with its own question)
watch(() => !!fastState.value.tyreEngineer?.stop, (has) => { if (!has) stopPopupHold.value = null })
// Decision 10 (owner 17/12) and rule P3 (22/12): Box's grid proposal opens the Box panel by itself (gridPopup.ts). Main
// shows a hidden Ctrl+K for it and hides it again after, like the stop pop-up (stopPopupAutoShow: only one it opened).
const gridPopupOpen = ref<string | null>(null)
const gridPopup = createGridPopup({
  show: async (key) => {
    gridPopupOpen.value = key
    try { return (await getOverlayApi()?.trainingOverlayStopPopup?.({ open: true, askId: key }))?.ok !== false } catch { return false }
  },
  over: (key, reason) => { gridPopupOpen.value = null; void getOverlayApi()?.trainingOverlayStopPopup?.({ open: false, askId: key, reason })?.catch?.(() => {}) },
  openBox: openEngineer,
  closeBox: closeEngineer,
})
let boxClosedByItself = false
watch([() => fastState.value, () => isStopPopup.value || isQuickTimerOpen.value || isTargetSetupOpen.value
  || isSectorReferenceSetupOpen.value || isFuelSetupOpen.value, boxProposalsEnabled], ([frame, editor]) => {
  if (isFullQuickPanelPreview.value) return
  gridPopup.update({ engineer: frame.tyreEngineer, sessionType: frame.sessionType, speedKmh: frame.speedKmh, fuelL: frame.fuelL },
    { proposalsOn: boxProposalsEnabled.value, editor, boxOpen: isEngineerOpen.value })
})
watch(isEngineerOpen, (open) => {
  if (!open) gridPopup.boxClosed(!boxClosedByItself)
  boxClosedByItself = false
}, { flush: 'sync' })
// Sara's stop pop-up (user 01/12 evening): on Conferma first, the previous selection kept for the way back.
watch(stopPopupId, (id, before) => {
  // Owner 05/12 night (decision 10b): with Ctrl+K hidden the pop-up shows by itself and hides again after the
  // answer; main does it only for a panel it opened (one it did not open, or the driver toggled, stays his).
  if (id && id !== before) void getOverlayApi()?.trainingOverlayStopPopup?.({ open: true, askId: id })?.catch?.(() => {})
  else if (!id && before) void getOverlayApi()?.trainingOverlayStopPopup?.({ open: false, askId: before, reason: 'over' })?.catch?.(() => {})
  if (id && !before) {
    actionSelection.cancelPreference()
    selectionBeforeStopPopup = selectedWheelActionId.value
    void nextTick(() => actionSelection.select('engineer-stop-confirm'))
  } else if (!id && before && selectionBeforeStopPopup) {
    // Opus review: gone by itself ("sosta pronta" after the wheel's OK, expired, withdrawn): back to the old selection.
    const back = selectionBeforeStopPopup
    selectionBeforeStopPopup = null
    void nextTick(() => actionSelection.select(back))
  }
})
// PIP-533: Ctrl+K shows and changes each alert for the session being driven;
// the webapp keeps the same per-session choices (one source: the settings store).
const voiceSessionMode = computed<SpotterSessionMode | null>(() => resolveSpotterSessionMode(voiceSessionType(fastState.value)))
const voiceSessionLabel = computed(() => voiceSessionMode.value ? t(`controlK.session.${voiceSessionMode.value}`) : null)
const voiceOnForSession = (enabled: boolean, modes: SpotterSessionMode[]) => isSpotterFeatureAllowed(enabled, modes, voiceSessionType(fastState.value))
const coachVoiceOn = computed(() => voiceOnForSession(spotterEnabled.value, lapTimeSessionModes.value))
const referencesVoiceOn = computed(() => voiceOnForSession(trackVoiceReferencesEnabled.value, referenceSessionModes.value))
const pressureVoiceOn = computed(() => voiceOnForSession(pressureWarningsEnabled.value, pressureWarningSessionModes.value))
const targetVoiceOn = computed(() => voiceOnForSession(targetLapVoiceEnabled.value, targetLapSessionModes.value))

// ─── PIP-556: ACC single layout ─────────────────────────────────────────────
// Guida (compact row) while the driver is in the cockpit, even stopped in the
// box; Pausa (full grid) in the menus: ESC pause, setup screen, no live data.
// Weak evidence (force feedback while standing still) must settle for 1,5 s: no flicker.
// PIP-704: every committed switch goes to the diary with the evidence that decided it.
const controlKContextTracker = createControlKContextTracker('pause', CONTROL_K_SETTLE_MS, (change) => {
  const fast = fastState.value
  reportHudTrace('ctrlk.context', {
    ...change,
    speedKmh: typeof fast.speedKmh === 'number' && Number.isFinite(fast.speedKmh) ? Math.round(fast.speedKmh) : null,
    engine: fast.isEngineRunning === true,
  })
})
const controlKContext = ref<ControlKContext>('pause')
function updateControlKContext() {
  const fast = fastState.value
  controlKContext.value = controlKContextTracker.update({
    isLive: fast.isFresh && fast.isLive, speedKmh: fast.speedKmh, isSetupMenuVisible: fast.isSetupMenuVisible,
    isEngineRunning: fast.isEngineRunning, finalFf: fast.finalFf,
    hudDriving: fast.commonLive ? commonBoolean(fast.commonLive, 'hud_driving') : null,
    cockpit: fast.cockpit ?? null,
  }, Date.now())
}
watch(fastState, updateControlKContext, { immediate: true })
// A pending change also settles when the source is quiet between frames.
const controlKContextSettle = usePresentationInterval(updateControlKContext, 500)
onMounted(() => controlKContextSettle.start())
const effectiveControlKContext = computed<ControlKContext>(() => isFullQuickPanelPreview.value ? 'pause' : controlKContext.value)
const racingNow = computed(() => effectiveControlKContext.value === 'drive' && ['race', 'qualify'].includes(voiceSessionMode.value ?? ''))
const newsShown = computed(() => (usesAccLayout.value || waitingForSimulator.value) && appNews.shown.value && !racingNow.value)
watch(racingNow, async (racing) => {
  if (!racing || !isNewsOpen.value) return
  isNewsOpen.value = false
  await nextTick()
  if (!isStopPopup.value && !isEngineerOpen.value) actionSelection.refresh()
})
function traceNavigation(command: 'open' | 'back' | 'selection' | 'resume') {
  const view = isStopPopup.value ? 'popup' : isEngineerOpen.value ? 'box'
    : isNewsOpen.value ? 'news' : isSpotterSettingsOpen.value ? 'spotter' : isVoiceViewOpen.value ? 'voice'
      : isToolsViewOpen.value ? 'tools' : isNotificationsOpen.value ? 'notifications' : 'main'
  const selection = selectedWheelActionId.value || 'none'
  const ok = actionSelection.available().some(b => b.dataset.overlayWheelAction === selection)
  reportHudTrace('ctrlk.navigation', { context: effectiveControlKContext.value, command, view, selection, ok })
}
watch(selectedWheelActionId, id => {
  if (id?.startsWith('engineer-') && (isEngineerOpen.value || isStopPopup.value)) traceNavigation('selection')
}, { flush: 'post' })
// On resume, discard both levels of the voice menu. A direct visit from
// the compact driving row still has its own working Back stack.
watch(effectiveControlKContext, async context => {
  if (context !== 'drive') return
  const voice = isVoiceViewOpen.value || isSpotterSettingsOpen.value
  const tools = isToolsViewOpen.value
  isSpotterSettingsOpen.value = isVoiceViewOpen.value = isToolsViewOpen.value = false
  if (!voice && !tools) return
  await nextTick()
  if (isStopPopup.value || isEngineerOpen.value) return
  if (voice) actionSelection.select('voice-alerts')
  actionSelection.refresh()
  traceNavigation('resume')
})
const pressureTestStatus = ref<ControlKStatusMessage | null>(null)
// Progress stays while it lasts; the outcome of a run started now is a timed
// notice, then the card in Notifiche (and the unread reminder for errors) carries it.
function onPressureTestStatus(message: ControlKStatusMessage | null) {
  pressureTestStatus.value = message?.tone === 'progress' ? message : null
}
function onPressureTestOutcome(message: ControlKStatusMessage | null) {
  if (!message || message.tone === 'progress') return
  showVoicePointNotice(message.text, message.tone === 'error' ? 'error' : 'ok')
  // The driver just asked for it: show the result card at once (the only
  // automatic opening of Notifiche), unless an editor is open.
  if (usesAccLayout.value && !isTargetSetupOpen.value && !isSectorReferenceSetupOpen.value && !isFuelSetupOpen.value && !isQuickTimerOpen.value && !isEngineerOpen.value && !isStopPopup.value) {
    // After the teleported card is rendered and counted.
    setTimeout(() => { if (notificationCount.value > 0 && !isNotificationsOpen.value) openNotifications() }, 200)
  }
}
// One status line of fixed height: error > in progress > outcome > hint.
// While driving only real messages are shown, never the button hints.
const controlKStatus = computed<ControlKStatusMessage | null>(() => pickControlKStatus([
  voicePointNotice.value && { tone: voicePointNotice.value.tone === 'error' ? 'error' : 'ok', text: voicePointNotice.value.text },
  pressureTestStatus.value,
  pressureOutcome.value && { tone: pressureOutcome.value.tone, text: pressureOutcome.value.text },
  // The newest unread error, with its category; more of them are counted.
  !isNotificationsOpen.value && unreadNotificationErrors.value.length > 0 && {
    tone: 'error',
    text: `${unreadNotificationErrors.value.at(-1)!.label}${unreadNotificationErrors.value.length > 1 ? t('controlK.notices.moreInNotifications', { count: unreadNotificationErrors.value.length - 1 }) : ''}`,
  },
  // PIP-612: no pop-up in the driver's flow; when the pressure plan can be applied the
  // menu itself says so, where the driver is already looking.
  usesAccLayout.value && quickPanelPressureState.value.state === 'ready' && !isDryPressureApplying.value
    && { tone: 'ok', text: t('controlK.notices.pressuresReady') },
  effectiveControlKContext.value === 'pause' && { tone: 'hint', text: quickPanelHint.value },
]))
const accLayoutClasses = computed(() => usesAccLayout.value ? [
  'ck', `ck--${effectiveControlKContext.value}`,
  {
    'ck--view': isNewsOpen.value || isNotificationsOpen.value || isSpotterSettingsOpen.value || isVoiceViewOpen.value || isToolsViewOpen.value,
    'ck--voice-view': isVoiceViewOpen.value,
    'ck--tools-view': isToolsViewOpen.value,
    'ck--no-track-references': !isFullQuickPanelPreview.value && trackVoiceReferences.available.value === false,
    'ck--no-target': !isFullQuickPanelPreview.value && !infoTargetActive.value,
    'ck--no-notifications': notificationCount.value === 0,
  },
] : [])
// PIP-510: the game is known from the menus on (not only when driving) and the
// layout never flickers on a silent source; see useSimulatorPresence.
const simulatorPresence = useSimulatorPresence(computed(() => fastState.value.commonLive))
// Riferimenti is offered only on tracks with audio references (today Spa); unknown keeps it visible.
const trackVoiceReferences = useTrackVoiceReferenceAvailability(getOverlayApi, computed(() => ({
  gameId: simulatorPresence.gameId.value,
  track: fastState.value.context?.track ?? null,
  variant: fastState.value.commonLive?.identity?.variant ?? null,
})))
const support = computed(() => gameUiSupport(simulatorPresence.gameId.value))
watch(() => support.value.quickAutomations, allowed => { if (!allowed) isFuelSetupOpen.value = false }, { flush: 'sync' })
watch(() => support.value.quickSectorReferences, allowed => { if (!allowed) isSectorReferenceSetupOpen.value = false }, { flush: 'sync' })

const { trackingStart, trackingComplete, trackingAbandon, recoverySnapshot, restoreCheckpoint } = useTrackingRecord(
  getOverlayApi,
  () => liveLap.value,
  () => selectedTrainingId.value,
  () => selectedModeId.value,
  () => totalSteps.value,
)

function setDebugEvent(msg: string) {
  if (import.meta.dev) console.debug('[overlay]', msg)
}

const {
  stopHoldProgress, isShortcutStopConfirmOpen,
  startStopHold, cancelStopHold,
  closeShortcutStopConfirm,
  handleGlobalStop, executeStop,
} = useStopHold(
  () => canUseStopControl.value,
  () => {
    isSaving.value = true
    try { stopSession() } finally { isSaving.value = false }
  },
  setDebugEvent,
)

const voice = useQualifyingVoice(
  getPublicPath,
  () => spotterVoice.value,
  () => true,
  () => selectedTrainingId.value,
)
const { soundEnabled, primeStepAudio, playStepDoneSound, playCountdownBeep, enqueue: enqueueVoice, enqueueStepStart, stopVoice } = voice
const quickTimer = useQuickCountdown(
  () => { void getOverlayApi()?.trainingOverlayOpen?.().catch(() => {}) },
  () => { playStepDoneSound(1, true) },
)
function startQuickTimer(seconds: number) {
  void primeStepAudio(true)
  quickTimer.start(seconds)
}
function closeQuickTimer() {
  quickTimer.cancel()
  isQuickTimerOpen.value = false
  void nextTick(() => actionSelection.select('timer'))
}
// PIP-526: opening a sub-panel puts the wheel on its value, never on Back.
function openQuickTimer() {
  isQuickTimerOpen.value = true
  void nextTick(() => actionSelection.select(quickTimer.status.value === 'idle' ? 'timer-start' : 'timer-end'))
}
// PIP-556: a running timer is cancelled from the wheel with two presses: the first
// reveals "Annulla timer" (hidden selection until then), the second OK cancels it.
const timerCancelArmed = ref(false)
watch([isQuickTimerOpen, () => quickTimer.status.value], () => { timerCancelArmed.value = false })
function armTimerCancel(command: string | undefined): boolean {
  if (!isQuickTimerOpen.value || quickTimer.status.value !== 'running' || timerCancelArmed.value) return false
  if (!['next-action', 'previous-action', 'activate-action', 'primary'].includes(command || '')) return false
  timerCancelArmed.value = true
  actionSelection.select('timer-end')
  return true
}
function leaveQuickTimer() {
  // A running timer hides Ctrl+K as before and brings it back at the end.
  if (quickTimer.status.value !== 'idle') { closeOverlay(); return }
  isQuickTimerOpen.value = false
  void nextTick(() => actionSelection.select('timer'))
}

const overlaySizeComp = useOverlaySize(getOverlayApi, () => overlaySizePreset.value, overlayRoot,
  // User 01/12 evening: the Box screen is wider than the vertical work area (race line, stop rows) - not clipped at 472.
  () => isHorizontalQuickPanel.value || isEngineerOpen.value || isStopPopup.value ? Number.POSITIVE_INFINITY : OVERLAY_WORK_AREA_SIZE.width)
const { cardSize, scheduleOverlaySizeSync, connectResizeObserver, disconnectResizeObserver, cleanup: cleanupSize } = overlaySizeComp
watch(isHorizontalQuickPanel, () => { scheduleOverlaySizeSync(); nextTick(() => actionSelection.refresh()) })


// ─── Computed ────────────────────────────────────────────────────────────────
const activeStep = computed<TrainingOverlayStep>(() =>
  selectedMode.value.steps[activeStepIndex.value] || selectedMode.value.steps[0]!
)
const totalSteps = computed(() => selectedMode.value.steps.length)
const isActiveSession = computed(() => ['running', 'paused', 'expired'].includes(phase.value))
const canManuallyAdvanceStep = computed(() => activeStep.value.durationMinutes <= 5)
const canUseStopControl = computed(() => ['running', 'paused', 'expired'].includes(phase.value))
const placementActive = ref(false)
const canUseVoicePointRecorder = computed(() => {
  if (!canUseSpotterControls.value || !showDevControls.value || typeof window === 'undefined') return false
  if (runtimeVoicePointRecorderAllowed.value) return true
  return ['localhost', '127.0.0.1', ''].includes(window.location.hostname)
})
const primaryAction = computed<PrimaryOverlayAction>(() => {
  if (isShortcutStopConfirmOpen.value) return 'none'
  if (phase.value === 'launcher') return 'open-selection'
  if (phase.value === 'select') return 'start'
  if (phase.value === 'running') return canManuallyAdvanceStep.value ? 'complete-step' : 'pause'
  if (phase.value === 'paused') return 'resume'
  if (phase.value === 'expired') return 'next'
  if (phase.value === 'completed') return 'reset'
  return 'none'
})
const PRIMARY_ACTION_LABELS: Record<PrimaryOverlayAction, TranslationKey> = {
  'open-selection': 'controlK.actions.openSelection',
  start: 'controlK.actions.start', pause: 'controlK.actions.pause', resume: 'controlK.actions.resume', 'complete-step': 'controlK.actions.completeStep',
  next: 'controlK.actions.next', reset: 'controlK.actions.reset', none: 'controlK.actions.none',
}
const primaryActionLabel = computed(() => t(PRIMARY_ACTION_LABELS[primaryAction.value]))
const stopHoldProgressPercent = computed(() => `${Math.round(stopHoldProgress.value * 100)}%`)
const progressPercent = computed(() => {
  // Stesso budget del cronometro (PIP-106): in test-mode la barra resta coerente.
  const totalMs = stepBudgetMs(activeStep.value)
  if (!totalMs) return 0
  return Math.max(0, Math.min(100, 100 - (remainingMs.value / totalMs) * 100))
})
const formattedTime = computed(() => {
  const s = Math.max(0, Math.ceil(remainingMs.value / 1000))
  return `${Math.floor(s / 60).toString().padStart(2, '0')}:${(s % 60).toString().padStart(2, '0')}`
})
const activeTask = computed(() => {
  if (phase.value === 'select') return ''
  if (phase.value === 'launcher') return t('controlK.task.launcher')
  if (phase.value === 'paused') return t('controlK.task.paused', { hud: activeStep.value.hud })
  if (phase.value === 'expired') return t('controlK.task.expired')
  if (phase.value === 'completed') return t('controlK.task.completed')
  return activeStep.value.hud
})
const accMenuStateLogMessage = ref('')
const isCheckingPauseMenu = ref(false)
async function checkPauseMenu() {
  if (isCheckingPauseMenu.value) return
  isCheckingPauseMenu.value = true
  try {
    await getOverlayApi()?.trainingOverlayCheckPauseMenu?.()
  } catch (_) {
    console.error('[PRESSIONI] Comando verifica menu Pausa non disponibile.')
  } finally {
    isCheckingPauseMenu.value = false
    scheduleOverlaySizeSync()
  }
}
async function logAccMenuState() {
  try {
    const response = await getOverlayApi()?.trainingOverlayLogAccMenuState?.()
    accMenuStateLogMessage.value = response?.reason || 'Comando disponibile nel programma desktop.'
  } catch (_) {
    accMenuStateLogMessage.value = 'Impossibile scrivere gli stati ACC nel log.'
  }
  scheduleOverlaySizeSync()
}
// PIP-567: diagnostica forzata (pacchetti, anomalia, blocco, invio, coda) per provare il
// percorso app → coda → Worker → admin senza aspettare un guasto vero. Solo in sviluppo.
const DIAGNOSTICS_DEV_ACTIONS = [
  { action: 'anomaly', label: 'Diagnostica: forza anomalia' },
  { action: 'daily', label: 'Diagnostica: forza giornaliero' },
  { action: 'uncaught', label: 'Diagnostica: eccezione simulata' },
  { action: 'stall', label: 'Diagnostica: blocca main 3 s' },
  { action: 'upload-now', label: 'Diagnostica: invia ora' },
  { action: 'queue-state', label: 'Diagnostica: stato coda' },
] as const
const diagnosticsDevMessage = ref('')
const diagnosticsDevBusy = ref('')
async function runDiagnosticsDev(action: string) {
  if (diagnosticsDevBusy.value) return
  diagnosticsDevBusy.value = action
  try {
    const response = await getOverlayApi()?.trainingOverlayDiagnosticsDev?.(action)
    diagnosticsDevMessage.value = response?.reason || 'Comando disponibile nel programma desktop.'
  } catch (_) {
    diagnosticsDevMessage.value = 'Comando diagnostica non disponibile.'
  } finally {
    diagnosticsDevBusy.value = ''
    scheduleOverlaySizeSync()
  }
}
let layoutBeforePreview: 'vertical' | 'horizontal' = 'vertical'
const quickPanelPreview = shallowRef<ReturnType<typeof import('~/services/overlay/quickPanelPreview').createQuickPanelPreview> | null>(null)
const quickPanelPressureState = computed(() => isFullQuickPanelPreview.value ? quickPanelPreview.value!.pressure : dryPressureState.value)
// PIP-556: the plan is a notification only while it can still be applied (or is
// being applied); once applied or blocked the outcome message takes over and the
// plan leaves Notifiche, instead of staying until the next flying lap.
const showQuickPanelPressurePreview = computed(() => !quickPanelPressureState.value.consumed
  && !!quickPanelPressureState.value.recommendation?.wheels
  && !['completed', 'blocked'].includes(quickPanelPressureState.value.state)
  && (isFullQuickPanelPreview.value || isCarStoppedWithEngineOff.value
    || (usesAccLayout.value && effectiveControlKContext.value === 'pause')))
let pressureOutcomeTimer: ReturnType<typeof setTimeout> | null = null
// PIP-697: watch the message itself, not the state object: the state is polled every 500 ms and
// a deep watch restarted the 5 s timer on every poll, so "pressioni applicate" never left.
watch(() => {
  const outcome = pressureOutcomeMessage(quickPanelPressureState.value)
  return outcome ? `${outcome.tone}|${outcome.text}` : ''
}, (key) => {
  if (pressureOutcomeTimer) clearTimeout(pressureOutcomeTimer)
  pressureOutcomeTimer = null
  const [tone, ...rest] = key.split('|')
  const text = rest.join('|')
  if (tone !== 'ok' || text === dismissedPressureOutcome.value) return
  pressureOutcomeTimer = setTimeout(() => {
    dismissedPressureOutcome.value = text
    pressureOutcomeTimer = null
    scheduleOverlaySizeSync()
  }, PRESSURE_SUCCESS_VISIBLE_MS)
})
const quickPanelSupport = computed(() => isFullQuickPanelPreview.value ? gameUiSupport('acc') : support.value)
let blockPreviewAction: ((event: Event, preview: boolean) => void) | undefined
async function toggleQuickPanelPreview() {
  if (!import.meta.dev) return
  if (!quickPanelPreview.value) {
    const module = await import('~/services/overlay/quickPanelPreview')
    quickPanelPreview.value = module.createQuickPanelPreview()
    blockPreviewAction = module.blockQuickPanelPreviewAction
  }
  if (!previewAllQuickPanelButtons.value) layoutBeforePreview = quickPanelLayout.value
  else quickPanelLayout.value = layoutBeforePreview
  previewAllQuickPanelButtons.value = !previewAllQuickPanelButtons.value
  scheduleOverlaySizeSync()
  await nextTick()
  actionSelection.refresh()
}
function guardQuickPanelPreview(event: Event) {
  blockPreviewAction?.(event, isFullQuickPanelPreview.value)
}
function guardQuickPanelDevTools(event: Event) {
  if ((event.target as HTMLElement)?.closest('[data-quick-panel-preview], summary')) return
  guardQuickPanelPreview(event)
}

const isCarStoppedWithEngineOff = computed(() => !fastState.value.isEngineRunning
  && fastState.value.speedKmh !== null && Math.abs(fastState.value.speedKmh) <= 0.5)
const showAllQuickPanelButtons = computed(() => isCarStoppedWithEngineOff.value
  || (showQuickPanelDevTools && previewAllQuickPanelButtons.value))
// PIP-509: no supported simulator detected -> waiting placeholder (dev synthetic source excluded).
// Owner 12/12 (PIP-792): Box and Stima pressioni work only with a GT3 car - otherwise off in their place (the preview shows them on).
const boxForCar = computed(() => isFullQuickPanelPreview.value || isAccGt3Car(fastState.value.context?.car))
const waitingForSimulator = computed(() => !isFullQuickPanelPreview.value && !isNewsOpen.value
  && simulatorPresence.gameId.value !== 'synthetic'
  && !quickPanelSupport.value.quickVoiceControls && !quickPanelSupport.value.quickAutomations)
// Owner 12/12 (PIP-792): the game closed (or the car is no GT3) - Box closes and the waiting card is seen again.
watch(() => waitingForSimulator.value || !boxForCar.value, (gone) => { if (gone && isEngineerOpen.value) { boxClosedByItself = true; closeEngineer() } })
const hideStintWhileDriving = computed(() => !showAllQuickPanelButtons.value
  && (fastState.value.isEngineRunning
    || (fastState.value.speedKmh !== null && Math.abs(fastState.value.speedKmh) > 0.5)))
const sessionOverlayOpacity = computed(() => {
  if (isQuickTimerOpen.value) return quickTimer.status.value === 'running'
    && quickTimer.remainingMs.value > 5000 && !isPointerOnOverlaySurface.value ? AUTO_DIM_OPACITY : 1
  if (!autoDimDuringRun.value || phase.value !== 'running') return 1
  if (isPointerOnOverlaySurface.value) return 1
  const totalMs = stepBudgetMs(activeStep.value)
  if (!totalMs) return 1
  const elapsedMs = Math.max(0, totalMs - remainingMs.value)
  return elapsedMs >= AUTO_DIM_DELAY_MS && remainingMs.value > AUTO_DIM_RESTORE_MS ? AUTO_DIM_OPACITY : 1
})
const hudTransitionKey = computed(() => `${phase.value}-${activeStepIndex.value}-${activeStep.value.id}`)
// Le fasi di sessione condividono il contenuto: il cross-fade del contenitore
// scatta solo tra macro-schermate; dentro la sessione anima OverlayHud.
// PIP-611: every Control K editor is its own content, so opening or leaving it
// plays the same swap as the timer instead of switching at once.
const contentKey = computed(() => {
  if (isQuickTimerOpen.value) return 'quick-timer'
  // User 01/12 evening: the Box screen swaps in like every view, and the Racer Core mark glides to its column.
  if (isStopPopup.value) return 'stop-popup'
  if (phase.value === 'launcher' && isEngineerOpen.value) return 'launcher-engineer'
  if (phase.value === 'launcher' && isTargetSetupOpen.value) return 'launcher-target'
  if (phase.value === 'launcher' && isSectorReferenceSetupOpen.value) return 'launcher-sectors'
  if (phase.value === 'launcher' && isFuelSetupOpen.value) return 'launcher-fuel'
  return ['running', 'paused', 'expired'].includes(phase.value) ? 'session' : phase.value
})
// PIP-611: the Racer Core mark of the ACC panel lives outside the swap: it stays
// on screen and glides to the place of the mark in the new view (grid, editor or
// Guida row), whose own mark is only a placeholder.
const overlayCard = ref<HTMLElement | null>(null)
const ckLogoBox = ref<{ left: number, width: number, height: number } | null>(null)
function syncCkLogo() {
  const card = overlayCard.value
  if (!card || !usesAccLayout.value || phase.value !== 'launcher') { ckLogoBox.value = null; return }
  const placeholder = card.querySelector<HTMLElement>('.overlay-content .quick-panel-logo')
  // Between the old view leaving and the new one entering there is no placeholder: keep the mark where it is.
  if (!placeholder || !placeholder.getClientRects().length) return
  // Layout offsets, not the on-screen box: the swap moves and scales the leaving
  // and entering views for a moment, and the mark must not follow that motion.
  // Only the column: the height is always the middle of the panel, which it follows while it grows (rule R8, 23/12).
  let left = 0
  for (let node: HTMLElement | null = placeholder; node && node !== card; node = node.offsetParent as HTMLElement | null) {
    left += node.offsetLeft
    if (node.offsetParent && node.offsetParent !== card) left += (node.offsetParent as HTMLElement).clientLeft
  }
  const next = { left, width: placeholder.offsetWidth, height: placeholder.offsetHeight }
  const box = ckLogoBox.value
  if (!box || Object.entries(next).some(([key, value]) => Math.abs(value - box[key as keyof typeof box]) > 0.5)) ckLogoBox.value = next
}
watch([contentKey, phase, usesAccLayout, accLayoutClasses], () => { void nextTick(syncCkLogo) }, { deep: true })
let ckLogoResize: ResizeObserver | undefined
watch(overlayCard, card => {
  ckLogoResize?.disconnect()
  if (card && typeof ResizeObserver !== 'undefined') { ckLogoResize = new ResizeObserver(() => syncCkLogo()); ckLogoResize.observe(card) }
})
onBeforeUnmount(() => ckLogoResize?.disconnect())
useViewFade(overlayCard, () => !usesAccLayout.value || phase.value !== 'launcher' ? '' : [effectiveControlKContext.value, isNewsOpen.value ? `news-${newsPoint.value ?? 'list'}` : isSpotterSettingsOpen.value ? 'spotter'
  : isVoiceViewOpen.value ? 'voice' : isToolsViewOpen.value ? 'tools' : isNotificationsOpen.value ? 'notifications' : 'main'].join('/'), () => `${contentKey.value}/${waitingForSimulator.value}`)
const ckLogoStyle = computed(() => ckLogoBox.value && {
  left: `${ckLogoBox.value.left}px`, width: `${ckLogoBox.value.width}px`, height: `${ckLogoBox.value.height}px`,
})
const overlaySizePreset = computed<OverlaySizePreset>(() => {
  if (phase.value === 'launcher') return 'launcher'
  if (phase.value === 'select') return 'select'
  if (phase.value === 'expired') return 'expired'
  if (phase.value === 'completed') return 'completed'
  return 'session'
})
const liveHudResizeKey = computed(() => [
  liveLap.value.currentLap ?? 'lap-none',
  liveLap.value.lapValid === false ? 'lap-invalid' : 'lap-valid',
].join(';'))
const overlayThemeStyle = computed(() => ({
  '--overlay-accent': phase.value === 'launcher' ? '#e5e5e5' : selectedTraining.value.accent,
  '--overlay-accent-end': phase.value === 'launcher' ? '#a3a3a3' : selectedTraining.value.accentEnd,
  '--overlay-accent-rgb': phase.value === 'launcher' ? '229, 229, 229' : selectedTraining.value.accentRgb,
  '--overlay-accent-contrast': phase.value === 'launcher' ? '#101010' : selectedTraining.value.accentContrast,
  '--overlay-transform-origin': originCorner.value.replace('-', ' '),
  '--overlay-work-area-width': isHorizontalQuickPanel.value ? '100vw' : `${OVERLAY_WORK_AREA_SIZE.width}px`,
  '--overlay-work-area-height': `${OVERLAY_WORK_AREA_SIZE.height}px`,
  '--overlay-session-opacity': `${sessionOverlayOpacity.value}`,
  // Resize a due fasi (PIP-94): la card transiziona verso la dimensione target
  // via CSS mentre la finestra (gia' espansa) aspetta il commit.
  ...(cardSize.value && isElectronRuntime.value
    ? {
        '--overlay-card-width': `${cardSize.value.width}px`,
        '--overlay-card-height': `${cardSize.value.height}px`,
      }
    : {}),
}))

// ─── Helpers ─────────────────────────────────────────────────────────────────
function trainingOptionStyle(training: TrainingOverlayTraining) {
  return {
    '--training-accent': training.accent, '--training-accent-end': training.accentEnd,
    '--training-accent-rgb': training.accentRgb, '--training-accent-contrast': training.accentContrast,
  }
}

// ─── Settings composable ─────────────────────────────────────────────────────
const {
  autoDimDuringRun, autoAdvanceStep, autoAdvanceSeconds, originMode, originCorner,
  isTrainingPickerOpen, isSettingsOpen, savePreferences,
  toggleTrainingPicker, toggleSettingsPanel, toggleAutoDimDuringRun, toggleAutoAdvanceStep,
  selectAutoAdvanceSeconds, toggleSound,
} = useOverlaySettings(
  getOverlayApi, soundEnabled, spotterEnabled, stopVoice, primeStepAudio,
  scheduleOverlaySizeSync, isActiveSession, closeShortcutStopConfirm,
  selectedTrainingId, selectedModeId,
)


// ─── Training selection composable ───────────────────────────────────────────
const {
  selectedTraining, selectedMode, selectedModeList, selectedPlanChips,
  selectTraining, selectMode,
} = useTrainingSelection(
  selectedTrainingId, selectedModeId,
  isActiveSession, closeShortcutStopConfirm, isTrainingPickerOpen,
  activeStepIndex, remainingMs, savePreferences, scheduleOverlaySizeSync,
)


// ─── Session orchestrator ───────────────────────────────────────────────────
let lastPrimaryActionAt = 0

const {
  clearTimer,
  startStep, startSession, openTrainingSelection,
  pauseSession, resumeSession, completeCurrentStep, skipPausedStep,
  goNextStep, stopSession, resetCompleted,
  autoAdvanceRemainingSec, cancelAutoAdvance, restorePausedCheckpoint,
} = useSessionOrchestrator(
  phase, activeStepIndex, remainingMs, selectedTrainingId, selectedModeId, isSettingsOpen,
  selectedMode, canManuallyAdvanceStep, autoAdvanceStep, autoAdvanceSeconds, closeShortcutStopConfirm, cancelStopHold,
  enqueueVoice, enqueueStepStart, () => {}, primeStepAudio, stopVoice, playStepDoneSound, playCountdownBeep,
  liveLap, startLiveStatePolling, stopLiveStatePolling, resetLiveLap,
  trackingStart, trackingComplete, trackingAbandon, savePreferences,
  stepBudgetMs,
  () => coachVoiceOn.value,
)

let trainingSourceKey: string | null = null
function trainingSourceReady(): boolean {
  if (!fastState.value.isFresh || !fastState.value.isLive) return false
  const live = fastState.value.commonLive
  if (trainingSourceKey && commonContextKey(live) !== trainingSourceKey) {
    showVoicePointNotice(t('controlK.notices.sessionChanged'), 'error')
    return false
  }
  if (!live || live.gameId === 'acc') return true
  const availability = trainingAvailability(live, selectedTrainingId.value)
  if (!availability.available || live.lifecycle !== 'live') {
    showVoicePointNotice(availability.available ? t('controlK.notices.resumeDriving') : availabilityLabel(availability.reason), 'error')
    return false
  }
  return true
}
// PIP-591 (X-A05-27): "Skippa step" passa dallo stesso controllo di Avanti e Riprendi:
// dopo un cambio di gioco o sessione l'allenamento non avanza da solo.
function skipPausedStepIfSourceReady() {
  if (trainingSourceReady()) skipPausedStep()
}
watch(fastState, () => {
  if (!['running', 'expired'].includes(phase.value) || !trainingSourceKey) return
  const live = fastState.value.commonLive
  const changed = commonContextKey(live) !== trainingSourceKey
  const unavailable = live?.gameId !== 'acc' && (!live || !trainingAvailability(live, selectedTrainingId.value).available || live.lifecycle !== 'live')
  if (changed || unavailable) {
    cancelAutoAdvance()
    pauseSession()
    stopVoice()
  }
})

async function closeOverlay() { await getOverlayApi()?.trainingOverlayClose?.() }
function applyInfoTargetSettings(settings: InfoTargetSettings | null | undefined) {
  if (!settings) return
  savedInfoTargetSettings = { ...settings }
  infoTargetActive.value = settings.active === true
  if (typeof settings.targetTimeMs === 'number' && settings.targetTimeMs >= 1_000) {
    infoTargetTimeMs.value = settings.targetTimeMs
  }
  infoTargetToleranceMs.value = Math.min(Math.max(Math.round(settings.toleranceMs || 500), 100), 1000)
  infoTargetKeepBetweenSessions.value = settings.keepBetweenSessions === true
}

function openInfoTargetSetup() {
  if (!infoTargetActive.value) {
    const contextual = fastState.value.info?.bestLapTimeMs
      || fastState.value.info?.lastLapTimeMs
      || fastState.value.info?.currentLapTimeMs
    if (contextual && contextual >= 1_000) {
      infoTargetTimeMs.value = Math.round(contextual / 100) * 100
    }
  }
  isTargetSetupOpen.value = true
  // PIP-611: the lap time field is selected; OK engages its seconds first.
  selectedWheelActionId.value = 'target-time'
  scheduleOverlaySizeSync()
}

function closeInfoTargetSetup() {
  if (!isTargetSetupOpen.value) return
  isTargetSetupOpen.value = false
  void nextTick(() => actionSelection.select('target'))
}

function cancelInfoTargetSetup() {
  applyInfoTargetSettings(savedInfoTargetSettings)
  closeInfoTargetSetup()
  scheduleOverlaySizeSync()
}

// A draft belongs to the source/session in which the driver opened it.
// The same identity already governs completed laps and their target feedback.
watch(() => completedLapHoldSample(fastState.value).contextKey, (next, previous) => {
  if (next === previous) return
  if (isTargetSetupOpen.value) cancelInfoTargetSetup()
  if (isSectorReferenceSetupOpen.value) closeSectorReferenceSetup()
  if (isFuelSetupOpen.value) closeFuelSetup()
}, { flush: 'sync' })

async function confirmInfoTarget() {
  const saved = await getOverlayApi()?.infoTargetSaveSettings?.({
    targetTimeMs: infoTargetTimeMs.value,
    toleranceMs: infoTargetToleranceMs.value,
    // PIP-556: in ACC Control K the target lap lasts for the session only.
    keepBetweenSessions: usesAccLayout.value ? false : infoTargetKeepBetweenSessions.value,
  }) as InfoTargetSettings | undefined
  applyInfoTargetSettings(saved)
  closeInfoTargetSetup()
  // PIP-556: ACC keeps Control K open on the grid and confirms in the status line.
  if (usesAccLayout.value) {
    showVoicePointNotice(saved?.active ? t('controlK.notices.targetLapOn', { time: formatInfoLapTime(infoTargetTimeMs.value) }) : t('controlK.notices.targetLapNotSaved'), saved?.active ? 'ok' : 'error')
    return
  }
  await getOverlayApi()?.trainingOverlayClose?.()
}


/** Adds or removes the current session from one alert; null when the session is unknown. */
function toggleVoiceForSession(on: boolean, enabled: boolean, setEnabled: (value: boolean) => void,
  modes: SpotterSessionMode[], setModes: (value: SpotterSessionMode[]) => void): boolean | null {
  const next = toggleCurrentSessionMode(modes, voiceSessionType(fastState.value), on)
  if (!next) return null
  if (next.on && !enabled) setEnabled(true)
  setModes(next.modes)
  return next.on
}

function togglePressureAudio() {
  if (!canUseSpotterControls.value) return
  toggleVoiceForSession(pressureVoiceOn.value, pressureWarningsEnabled.value, setPressureWarningsEnabled,
    pressureWarningSessionModes.value, setPressureWarningSessionModes)
}

function toggleTargetVoice() {
  toggleVoiceForSession(targetVoiceOn.value, targetLapVoiceEnabled.value, setTargetLapVoiceEnabled,
    targetLapSessionModes.value, setTargetLapSessionModes)
}

function toggleCoachAudio() {
  if (!canUseSpotterControls.value) {
    stopVoice()
    showVoicePointNotice(t('controlK.notices.loginVoice'), 'error')
    return
  }
  const enabled = toggleVoiceForSession(coachVoiceOn.value, spotterEnabled.value, setCoachEnabled,
    lapTimeSessionModes.value, setLapTimeSessionModes)
  if (enabled === null) return
  if (!enabled) stopVoice()
  void savePreferences()
  setDebugEvent(enabled ? 'avvisi giro attivati' : 'avvisi giro disattivati')
}

function returnToMainMenu() {
  if (isEngineerOpen.value) { closeEngineer(); return }
  if (isFuelSetupOpen.value) { closeFuelSetup(); return }
  if (phase.value !== 'select') return
  closeShortcutStopConfirm()
  isTrainingPickerOpen.value = false
  isSettingsOpen.value = false
  phase.value = 'launcher'
  void nextTick(() => { selectFirstWheelAction(); scheduleOverlaySizeSync() })
}

async function prepareOverlayReopen(revision?: number) {
  const rememberedAction = isTargetSetupOpen.value ? 'target'
    : isSectorReferenceSetupOpen.value ? 'sector-references'
      : isFuelSetupOpen.value ? 'fuel' : selectedWheelActionId.value
  await refreshSectorReferenceState().catch(() => {})
  preparingReopen.value = true
  await nextTick()
  actionSelection.resetPointer()
  if (resetsOverlayMenuOnHide(phase.value)) {
    isFuelSetupOpen.value = false
    isNewsOpen.value = false
    isVoiceViewOpen.value = false
    isToolsViewOpen.value = false
    isSpotterSettingsOpen.value = false   // PIP-800: reopening Ctrl+K never lands on Imposta spotter
    cancelInfoTargetSetup()
    closeSectorReferenceSetup()
    isTrainingPickerOpen.value = false
    isSettingsOpen.value = false
    closeShortcutStopConfirm()
    phase.value = 'launcher'
  }
  await nextTick()
  // A previous out-in leave may still be pending when hide arrives mid-transition.
  // Never acknowledge an empty/old content node, even with CSS animations disabled.
  const deadline = Date.now() + 1000
  while (!overlayRoot.value?.querySelector(`.overlay-content--${overlaySizePreset.value}`)
    && !placementActive.value) {
    if (Date.now() >= deadline) { preparingReopen.value = false; return }
    await new Promise(resolve => setTimeout(resolve, 16))
  }
  // (user 01/12 evening: Sara's stop pop-up opens on Conferma)
  actionSelection.select(isStopPopup.value ? 'engineer-stop-confirm' : rememberedAction)
  actionSelection.refresh()
  await overlaySizeComp.applyOverlaySize(overlaySizePreset.value, true)
  await nextTick()
  // Settle the hidden card without its normal morph animation before acknowledging.
  void overlayRoot.value?.offsetHeight
  preparingReopen.value = false
  await nextTick()
  await interactionContract.refreshNow()
  await getOverlayApi()?.trainingOverlayPrepared?.(revision)
}

// Review 01/12 late (Codex + Opus): Back follows the screen on top - Sara's stop pop-up first (Back = Rifiuta, as the
// pop-up has no arrow), then the Box screen (its own arrow: back to the commands, never closing the whole panel),
// and never while Box is writing in the game (the arrow is disabled then: the result must be seen).
function runBoxBack(): boolean {
  // PIP-786 (Astra 06/12): an answer in the veil ("Torna indietro") is closed first - Back never declines the stop
  // or leaves Box while the driver is only dismissing an error
  const veilBack = overlayRoot.value?.querySelector<HTMLButtonElement>('[data-overlay-wheel-action="engineer-outcome-back"]')
  if (veilBack) { veilBack.click(); return true }
  if (isStopPopup.value) {
    overlayRoot.value?.querySelector<HTMLButtonElement>('[data-overlay-wheel-action="engineer-stop-decline"]:not(:disabled)')?.click()
    return true
  }
  if (!isEngineerOpen.value) return false
  if (!overlayRoot.value?.querySelector<HTMLButtonElement>('[data-overlay-wheel-action="engineer-close"]')?.disabled) closeEngineer()
  return true
}

function runBackAction() {
  traceNavigation('back')
  if (runBoxBack()) return
  if (isNewsOpen.value) { newsPanel.value?.back(); return }
  if (isSpotterSettingsOpen.value) { closeSpotterSettings(); return }   // PIP-800: Back goes back to Avvisi
  if (isNotificationsOpen.value) { closeNotifications(); return }
  if (isVoiceViewOpen.value) { closeVoiceView(); return }
  if (isQuickTimerOpen.value) { leaveQuickTimer(); return }
  if (isFuelSetupOpen.value) { closeFuelSetup(); return }
  if (isSectorReferenceSetupOpen.value) { closeSectorReferenceSetup(); return }
  if (isTargetSetupOpen.value) { cancelInfoTargetSetup(); return }
  // PIP-784: the Strumenti view after its editors (an editor opened from it goes back to it first)
  if (isToolsViewOpen.value) { closeToolsView(); return }
  if (isShortcutStopConfirmOpen.value) { closeShortcutStopConfirm(); return }
  if (phase.value === 'launcher') { closeOverlay(); return }
  if (phase.value === 'select') {
    if (isTrainingPickerOpen.value || isSettingsOpen.value) {
      isTrainingPickerOpen.value = false; isSettingsOpen.value = false; scheduleOverlaySizeSync(); return
    }
    returnToMainMenu(); return
  }
  if (phase.value === 'completed') { resetCompleted(); return }
}

function runMuteAction() {
  toggleSound()
  if (!soundEnabled.value) stopVoice()
  setDebugEvent(soundEnabled.value ? 'audio attivo' : 'audio muto')
}

function executePrimaryAction() {
  if (isQuickTimerOpen.value) return
  if (isFuelSetupOpen.value) { activateSelectedWheelAction(); return }
  const now = Date.now()
  if (now - lastPrimaryActionAt < PRIMARY_ACTION_DEBOUNCE_MS) { setDebugEvent(`debounce ${primaryAction.value}`); return }
  lastPrimaryActionAt = now; setDebugEvent(`azione: ${primaryAction.value}`)
  if (isSectorReferenceSetupOpen.value) { void sectorReferenceSetup.value?.submit(); return }
  if (isTargetSetupOpen.value) { void confirmInfoTarget(); return }
  if (isShortcutStopConfirmOpen.value) { executeStop(); return }
  // PIP-705 (decisione utente 02/11): Allenamento tolto. Ctrl+N non apre ne' avvia piu' un
  // allenamento; resta per confermare Giro obiettivo e Settori obiettivo (sopra).
  if (TRAINING_REMOVED && (primaryAction.value === 'open-selection' || primaryAction.value === 'start')) return
  const actions: Record<PrimaryOverlayAction, () => void> = {
    'open-selection': openTrainingSelection,
    start: () => {
      trainingSourceKey = null
      if (!trainingSourceReady()) return
      trainingSourceKey = commonContextKey(fastState.value.commonLive)
      isSaving.value = true
      try { startSession() } finally { isSaving.value = false }
    },
    pause: pauseSession, resume: () => { if (trainingSourceReady()) resumeSession() },
    'complete-step': completeCurrentStep,
    next: () => {
      if (!trainingSourceReady()) return
      isSaving.value = true
      try { goNextStep() } finally { isSaving.value = false }
    },
    reset: resetCompleted, none: () => {},
  }
  actions[primaryAction.value]?.()
}

// ─── Contratto interazione overlay (solo Electron) ────────────────────────────
const OVERLAY_SURFACE_SELECTOR = '.overlay-card, .launcher-tools, .overlay-placement-lock, .overlay-dev-toggle, .voice-point-notice'
const OVERLAY_CONTROL_SELECTOR = 'button, input, select, textarea, summary, .overlay-content--launcher, [data-overlay-interactive]'
const interactionContract = useOverlayInteractionContract({
  getApi: getOverlayApi,
  isForcedCapture: () => placementActive.value,
})
const { pointerState } = interactionContract
watch(() => [pointerState.movementRevision, pointerState.surfaceHovered, pointerState.x, pointerState.y], () => { actionSelection.syntheticPointer(pointerState) }, { flush: 'post' })
watch(() => pointerState.surfaceHovered, (hovered) => {
  isPointerOnOverlaySurface.value = hovered
})

// ─── Input handling ───────────────────────────────────────────────────────────
// PIP-556: also the ACC status line notice; errors stay readable a little longer.
function showVoicePointNotice(text: string, tone: 'ok' | 'error' = 'ok') {
  voicePointNotice.value = { text, tone }
  if (voicePointNoticeTimer) clearTimeout(voicePointNoticeTimer)
  voicePointNoticeTimer = setTimeout(() => {
    voicePointNotice.value = null
    voicePointNoticeTimer = null
    scheduleOverlaySizeSync()
  }, tone === 'error' ? 6000 : 3500)
  scheduleOverlaySizeSync()
}

function toggleTrackVoiceReferences() {
  if (!canUseSpotterControls.value) {
    showVoicePointNotice(t('controlK.notices.loginReferences'), 'error')
    return
  }
  const enabled = toggleVoiceForSession(referencesVoiceOn.value, trackVoiceReferencesEnabled.value, setReferencesEnabled,
    referenceSessionModes.value, setReferenceSessionModes)
  if (enabled === null) return
  showVoicePointNotice(enabled ? t('controlK.notices.referencesOn') : t('controlK.notices.referencesOff'), 'ok')
}

function toggleVoicePointRecorder() {
  if (!canUseSpotterControls.value) {
    showVoicePointNotice('Login richiesto per registrare riferimenti.', 'error')
    return
  }
  if (!canUseVoicePointRecorder.value) return
  voicePointRecorderEnabled.value = !voicePointRecorderEnabled.value
  showVoicePointNotice(
    voicePointRecorderEnabled.value ? 'Modalita riferimenti attiva. Premi Spazio per salvare.' : 'Modalita riferimenti disattiva.',
    'ok',
  )
}

async function recordVoicePointFromCurrentPosition() {
  if (!voicePointRecorderEnabled.value || !canUseVoicePointRecorder.value) return
  const position = fastState.value.normalizedCarPosition
  if (position === null) {
    showVoicePointNotice('Posizione non disponibile: avvia il logger e torna in pista.', 'error')
    return
  }
  const api = getOverlayApi()
  if (!api?.recordVoicePoint) {
    showVoicePointNotice('Recorder non disponibile in questo runtime.', 'error')
    return
  }
  const track = liveLap.value.track
  const car = liveLap.value.car
  if (!track) {
    showVoicePointNotice('Pista non disponibile: aspetta live_state prima di salvare.', 'error')
    return
  }
  try {
    const result = await api.recordVoicePoint({
      gameId: fastState.value.commonLive?.gameId ?? 'acc',
      trackVariant: fastState.value.commonLive?.identity?.variant ?? null,
      track,
      car,
      type: 'braking_reference',
      normalizedCarPosition: position,
    })
    if (!result?.ok) {
      showVoicePointNotice(result?.error || 'Riferimento non salvato.', 'error')
      return
    }
    showVoicePointNotice(`Riferimento salvato: ${track}${car ? ` - ${car}` : ''} - ${position.toFixed(3)}`, 'ok')
  } catch (error: any) {
    showVoicePointNotice(error?.message || 'Riferimento non salvato.', 'error')
  }
}
function handleOverlayCommand(payload: OverlayCommand | { command?: OverlayCommand | 'origin-corner'; revision?: number; originCorner?: string }) {
  const command = typeof payload === 'string' ? payload : payload?.command
  if (command === 'origin-corner' && typeof payload !== 'string') {
    originCorner.value = resolveOverlayOriginCorner(payload.originCorner)
    return
  }
  if (placementActive.value) return
  setDebugEvent(`comando overlay: ${command || 'vuoto'}`)
  if (command === 'prepare-reopen') { void prepareOverlayReopen(typeof payload === 'string' ? undefined : payload.revision); return }
  if (isFullQuickPanelPreview.value) return
  if (isQuickTimerOpen.value && !['back', 'next-action', 'previous-action', 'activate-action'].includes(command || '')) return
  if (armTimerCancel(command)) return
  if (command === 'main-menu') { returnToMainMenu(); return }
  // PIP-526: a value being edited takes Next/Previous/OK/Back first.
  if (isTargetSetupOpen.value && targetSetup.value?.handleWheelCommand(command)) return
  if (isSectorReferenceSetupOpen.value && sectorReferenceSetup.value?.handleWheelCommand?.(command)) return
  if (isQuickTimerOpen.value && quickCountdownView.value?.handleWheelCommand?.(command)) return
  if (isFuelSetupOpen.value && fuelEditor.value?.handleWheelCommand?.(command)) return
  if (command === 'primary') executePrimaryAction()
  if (command === 'next-action') selectNextWheelAction()
  if (command === 'previous-action') actionSelection.previous()
  if (command === 'activate-action') activateSelectedWheelAction()
  if (command === 'reset-action-selection') actionSelection.refresh()
  if (command === 'back') runBackAction()
  if (command === 'mute') runMuteAction()
  if (command === 'stop') handleGlobalStop()
}

function handleLocalShortcut(event: KeyboardEvent) {
  if (placementActive.value) return
  if (isFullQuickPanelPreview.value) {
    if (resolveOverlayKeyboardCommand(event) || event.code === 'Space') event.preventDefault()
    return
  }
  if (voicePointRecorderEnabled.value && event.code === 'Space' && !event.ctrlKey && !event.altKey && !event.metaKey && !event.shiftKey) {
    event.preventDefault()
    if (!event.repeat) void recordVoicePointFromCurrentPosition()
    return
  }
  if (event.key === 'Escape' && isShortcutStopConfirmOpen.value) {
    event.preventDefault(); closeShortcutStopConfirm(); return
  }
  const command = resolveOverlayKeyboardCommand(event)
  if (!command) return
  event.preventDefault()
  if (event.repeat) return
  if (command === 'toggle') return
  if (command === 'primary') { executePrimaryAction(); return }
  if (command === 'back') { runBackAction(); return }
  if (command === 'mute') { runMuteAction(); return }
  if (command === 'stop') { handleGlobalStop() }
}

// ─── Lifecycle ───────────────────────────────────────────────────────────────
let removeCommandListener: (() => void) | undefined
let removeInfoTargetListener: (() => void) | undefined
let removePlacementListener: (() => void) | undefined
let checkpointReady = false
let checkpointTimer: ReturnType<typeof setInterval> | null = null
let checkpointPending = false
function saveRecoveryCheckpoint() {
  if (!checkpointReady || checkpointPending) return
  const active = ['running', 'paused', 'expired'].includes(phase.value)
  const key = trainingSourceKey || commonContextKey(fastState.value.commonLive)
  checkpointPending = true
  void withRecoveryDeadline(() => Promise.resolve(getOverlayApi()?.trainingCheckpointSave?.(active && key ? {
    version: 1, trainingId: selectedTrainingId.value, modeId: selectedModeId.value,
    step: activeStepIndex.value, remainingMs: remainingMs.value, sourceKey: key, tracking: recoverySnapshot(),
  } : null)), false).finally(() => { checkpointPending = false })
}
watch([phase, activeStepIndex], saveRecoveryCheckpoint, { flush: 'post' })
onBeforeUnmount(() => { if (checkpointTimer) clearInterval(checkpointTimer); checkpointReady = false })

onMounted(async () => {
  document.body.classList.add('training-overlay-runtime')
  initTestMode()
  const api = getOverlayApi()
  isElectronRuntime.value = !!api
  const settings = await api?.trainingOverlayGetSettings?.() as TrainingOverlaySettings | undefined
  // PIP-705: the vertical/horizontal switch is gone; an old saved 'horizontal' is ignored.
  quickPanelLayout.value = 'vertical'
  await refreshSectorReferenceState().catch(() => {})
  const targetSettings = await api?.infoTargetGetSettings?.() as InfoTargetSettings | undefined
  applyInfoTargetSettings(targetSettings)
  selectedTrainingId.value = resolveTrainingOverlayTrainingId(settings?.lastTrainingId)
  selectedModeId.value = resolveTrainingOverlayModeId(settings?.lastDurationId)
  soundEnabled.value = settings?.soundEnabled !== false
  runtimeVoicePointRecorderAllowed.value = settings?.enableVoicePointRecorder === true
  autoDimDuringRun.value = settings?.autoDimDuringRun !== false
  autoAdvanceStep.value = settings?.autoAdvanceStep !== false
  autoAdvanceSeconds.value = resolveAutoAdvanceSeconds(settings?.autoAdvanceSeconds)
  originMode.value = resolveOverlayOriginMode(settings?.originMode)
  originCorner.value = resolveOverlayOriginCorner(settings?.originCorner)
  remainingMs.value = selectedMode.value.steps[0]!.durationMinutes * 60_000
  phase.value = 'launcher'
  await nextTick()
  // PIP-526: the first open starts on Pitwall (falls back to the first button).
  actionSelection.select('pitwall'); actionSelection.refresh()
  loadSpotterVoiceSettings()
  startLiveStatePolling()
  startFastStatePolling()
  // PIP-705: Allenamento tolto: un allenamento salvato da una versione vecchia non riparte.
  const checkpoint = TRAINING_REMOVED ? null : await withRecoveryDeadline(() => Promise.resolve(api?.trainingCheckpointGet?.()), null)
  if (checkpoint?.version === 1 && resolveTrainingOverlayTrainingId(checkpoint.trainingId) === checkpoint.trainingId
    && resolveTrainingOverlayModeId(checkpoint.modeId) === checkpoint.modeId) {
    selectedTrainingId.value = checkpoint.trainingId; selectedModeId.value = checkpoint.modeId
    if (Number.isInteger(checkpoint.step) && selectedMode.value.steps[checkpoint.step]) {
      activeStepIndex.value = checkpoint.step; remainingMs.value = checkpoint.remainingMs
      trainingSourceKey = checkpoint.sourceKey; restoreCheckpoint(checkpoint.tracking)
      restorePausedCheckpoint()
    }
  }
  checkpointReady = true
  checkpointTimer = setInterval(saveRecoveryCheckpoint, 1000)
  await refreshDryPressureState()
  dryPressureActivity.start()
  await refreshQaBotState()
  qaBotActivity.start()
  removeCommandListener = api?.onTrainingOverlayCommand?.(handleOverlayCommand)
  let receivedPlacement = false
  removePlacementListener = api?.onHudOverlayPlacement?.((active: boolean) => {
    receivedPlacement = true
    placementActive.value = active === true
  })
  const initialPlacement = (await api?.hudOverlayGetPlacement?.('training')) === true
  if (!receivedPlacement) placementActive.value = initialPlacement
  removeInfoTargetListener = api?.onInfoTargetSettings?.((next: InfoTargetSettings) => {
    if (!isTargetSetupOpen.value) applyInfoTargetSettings(next)
  })
  window.addEventListener('keydown', handleLocalShortcut, true)
  if (api?.overlayInteractionUpdateContract) {
    interactionContract.start({
      surfaceSelector: OVERLAY_SURFACE_SELECTOR,
      controlSelector: OVERLAY_CONTROL_SELECTOR,
    })
  }
  connectResizeObserver(); scheduleOverlaySizeSync()
  await api?.overlayRegionReady?.()
})
watch(() => spotterEnabled.value, () => {
  void savePreferences()
})

watch(canUseSpotterControls, (canUse) => {
  if (canUse) return
  voicePointRecorderEnabled.value = false
  stopVoice()
})


watch(isShortcutStopConfirmOpen, (open) => {
  if (open) actionSelection.select('confirm-stop', true)
  else actionSelection.refresh()
}, { flush: 'post' })

watch(
  [() => fastState.value.commonLive?.gameId, phase, placementActive, selectedTrainingId, selectedModeId, soundEnabled, originMode, originCorner,
    spotterEnabled, trackVoiceReferencesEnabled, isTrainingPickerOpen, isSettingsOpen, isTargetSetupOpen, isSectorReferenceSetupOpen, isFuelSetupOpen, isQuickTimerOpen, isNotificationsOpen, notificationCount, quickTimer.status, liveHudResizeKey,
    isVoiceViewOpen, isSpotterSettingsOpen, isNewsOpen, newsShown, isToolsViewOpen, effectiveControlKContext, () => trackVoiceReferences.available.value, infoTargetActive],
  () => { scheduleOverlaySizeSync(); actionSelection.refresh() },
  { flush: 'post' }
)

watch(
  phase,
  () => {
    const api = getOverlayApi()
    if (!api?.overlayInteractionUpdateContract) return
    interactionContract.refresh()
  },
  { flush: 'post' }
)

watch(presentationVisible, async (visible) => {
  if (!visible) return
  await nextTick()
  connectResizeObserver()
  scheduleOverlaySizeSync()
  interactionContract.refresh()
}, { flush: 'post' })

onBeforeUnmount(() => {
  dryPressureActivity.stop()
  qaBotActivity.stop()
  // PIP-591 (X-A05-28): anche il countdown di avanzamento automatico, o la vecchia istanza avanza dopo lo smontaggio.
  clearTimer(); cancelAutoAdvance(); cancelStopHold(); stopLiveStatePolling(); stopFastStatePolling(); stopVoice(); cleanupSize()
  if (voicePointNoticeTimer) clearTimeout(voicePointNoticeTimer)
  removeCommandListener?.()
  removePlacementListener?.()
  removeInfoTargetListener?.()
  if (typeof window !== 'undefined') {
    window.removeEventListener('keydown', handleLocalShortcut, true)
    interactionContract.stop()
  }
  document.body.classList.remove('training-overlay-runtime')
})
</script>

<template>
  <main
    v-if="presentationVisible || preparingReopen"
    ref="overlayRoot"
    @pointermove="actionSelection.pointerMove"
    @focusin="actionSelection.focus($event.target)"
    class="training-overlay"
    :style="overlayThemeStyle"
    :class="[
      `training-overlay--${phase}`,
      `training-overlay--tone-${selectedTraining.tone}`,
      `training-overlay--origin-${originCorner}`,
      {
        'training-overlay--drag': placementActive,
        'training-overlay--preparing': preparingReopen,
        'training-overlay--web': !isElectronRuntime,
        'training-overlay--voice-points': voicePointRecorderEnabled,
        'training-overlay--acc': usesAccLayout && phase === 'launcher',
      }
    ]"
  >
    <OverlaySoftwareCursor :state="pointerState" />
    <!-- Controlli dev (PIP-106): solo in sviluppo. Il badge appare quando ON. -->
    <button
      v-if="showDevControls && phase !== 'launcher'"
      type="button"
      class="overlay-dev-toggle"
      :aria-pressed="isTestMode"
      title="Test-mode: comprime il cronometro degli step (solo sviluppo)"
      @click="toggleTestMode"
    >
      {{ isTestMode ? 'TEST ON' : 'TEST OFF' }}
    </button>

    <button
      v-if="canUseVoicePointRecorder && phase !== 'launcher'"
      type="button"
      class="overlay-dev-toggle overlay-dev-toggle--voice-points"
      :aria-pressed="voicePointRecorderEnabled"
      title="Voice Points: salva un riferimento con Spazio (solo localhost/dev)"
      @click="toggleVoicePointRecorder"
    >
      {{ voicePointRecorderEnabled ? 'REF ON' : 'REF OFF' }}
    </button>
    <TestModeBadge v-if="phase !== 'launcher'" class="overlay-test-badge" />
    <Transition name="chip-pop">
      <div
        v-if="voicePointNotice"
        class="voice-point-notice"
        :class="`voice-point-notice--${voicePointNotice.tone}`"
        role="status"
      >
        {{ voicePointNotice.text }}
      </div>
    </Transition>

    <div class="overlay-work-area">
      <Transition name="overlay-surface" mode="out-in">
        <!-- Contenitore unico persistente (PIP-93): il morphing e' l'animazione
             di resize della finestra; dentro, il contenuto si avvicenda in cross-fade. -->
        <section v-if="phase !== 'loading'" key="card" class="overlay-card" ref="overlayCard" :class="{ 'ck-logo-anchored': !!ckLogoStyle }">
          <OverlayPlacementLock overlay-id="training" />
          <img v-if="ckLogoStyle" class="ck-logo-anchor" src="/branding/auth/racercore-rc.svg" alt="" aria-hidden="true" :style="ckLogoStyle">
          <Transition name="content-swap" :css="!preparingReopen" :mode="preparingReopen ? undefined : 'out-in'" @after-enter="actionSelection.refresh(); syncCkLogo()">
            <div
              :key="contentKey"
              :class="[
                'overlay-content',
                `overlay-content--${overlaySizePreset}`,
                { 'overlay-content--target': isTargetSetupOpen || isSectorReferenceSetupOpen || isFuelSetupOpen || isQuickTimerOpen || isEngineerOpen || isStopPopup,
                  'overlay-content--target-lap': isTargetSetupOpen,
                  // User 01/12 evening: the Box screen is wider (timeline of the race, rows readable at a glance).
                  'overlay-content--box': isEngineerOpen || isStopPopup,
                  'overlay-content--horizontal': isHorizontalQuickPanel,
                  'overlay-content--acc': usesAccLayout && phase === 'launcher',
                  'overlay-content--preview': isFullQuickPanelPreview },
              ]"
            >

              <template v-if="phase === 'launcher'">
                <div v-if="!isTargetSetupOpen && !isSectorReferenceSetupOpen && !isFuelSetupOpen && !isQuickTimerOpen && !isEngineerOpen && !isStopPopup" class="launcher-tools" :class="accLayoutClasses" :aria-label="t('controlK.toolsAria')"
                  @pointerover="updateQuickPanelHint" @pointerleave="hoveredQuickPanelAction = null"
                  @focusin="updateQuickPanelHint" @focusout="hoveredQuickPanelAction = null">
                  <header class="launcher-tools__header">
                    <img class="quick-panel-logo" src="/branding/auth/racercore-rc.svg" alt="Racer Core" width="56" height="28">
                    <!-- PIP-532: the Notifiche view owns the corner (its X); the switch steps aside. -->
                    <!-- PIP-657: no game yet -> the waiting note takes the switch's place, right of the logo. -->
                    <p v-if="waitingForSimulator" class="quick-panel-waiting quick-panel-waiting--header" role="status">{{ simulatorPresence.choiceRequired.value ? t('controlK.chooseGame') : t('controlK.waiting') }}</p>
                    <div class="quick-panel-header-actions" :inert="isFullQuickPanelPreview || undefined" @click.capture="guardQuickPanelPreview">
                    <!-- PIP-556: ACC Pausa keeps the four voice alerts behind one button (own view). -->
                    <!-- PIP-784 (owner 09/12): Strumenti = target lap, target sectors and timer (own view, toolbox icon). -->
                    <button v-if="usesAccLayout && !isVoiceViewOpen && !isToolsViewOpen" type="button" class="launcher-tool-button ck-tools" :title="t('controlK.tools')"
                      :aria-label="t('controlK.tools')" data-overlay-wheel-action="tools" @click="openToolsView">
                      <Toolbox :size="20" aria-hidden="true" /><span>{{ t('controlK.tools') }}</span>
                    </button>
                    <h2 v-if="usesAccLayout && isToolsViewOpen" class="ck-tools-title">{{ t('controlK.tools') }}</h2>
                    <button v-if="usesAccLayout && !isVoiceViewOpen && !isToolsViewOpen" type="button" class="launcher-tool-button ck-voice-alerts" :title="t('controlK.voiceAlerts')"
                      :aria-label="t('controlK.voiceAlerts')" data-overlay-wheel-action="voice-alerts" @click="openVoiceView">
                      <Volume2 :size="20" aria-hidden="true" /><span>{{ t('controlK.alerts') }}</span>
                      <small class="quick-action-badge" aria-hidden="true">{{ [coachVoiceOn, referencesVoiceOn, pressureVoiceOn, targetVoiceOn, spotterRadioEnabled].filter(Boolean).length }}/5</small>
                    </button>
                    <!-- PIP-556: the same ← as every other view. -->
                    <button v-if="usesAccLayout && (isVoiceViewOpen || isToolsViewOpen)" type="button" class="launcher-tool-button ck-view-close" :title="t('controlK.back')"
                      :aria-label="t('controlK.back')" :data-overlay-wheel-action="isToolsViewOpen ? 'tools-close' : 'voice-close'" @click="closeOpenView">
                      <ArrowLeft :size="16" aria-hidden="true" />
                    </button>
                    <!-- PIP-526: reachable from the wheel, last in the cycle (data-overlay-wheel-last). -->
                    <button v-if="!waitingForSimulator" type="button" class="launcher-tool-button quick-panel-timer" :title="t('controlK.timer')" :aria-label="t('controlK.timer')" data-overlay-wheel-action="timer" :data-overlay-wheel-last="usesAccLayout ? undefined : ''" @click="openQuickTimer">
                      <Timer :size="18" aria-hidden="true" /><span v-if="usesAccLayout">{{ t('controlK.timer') }}</span>
                    </button>
                    <!-- PIP-532: next to the timer only while something is waiting to be read.
                         PIP-556: ACC Pausa keeps its place in the grid, disabled when empty. -->
                    <button v-if="(usesAccLayout || notificationCount > 0) && !isNotificationsOpen" type="button" class="launcher-tool-button quick-panel-notifications-button"
                      :title="t('controlK.notificationsCount', { count: notificationCount })" :aria-label="t('controlK.openNotifications', { count: notificationCount })" :disabled="notificationCount === 0"
                      data-overlay-wheel-action="notifications" :data-overlay-wheel-last="usesAccLayout ? undefined : ''" @click="openNotifications">
                      <Bell :size="18" aria-hidden="true" :class="{ 'ck-bell-pulse': notificationPulse }" /><span v-if="usesAccLayout">{{ t('controlK.notifications') }}</span>
                      <!-- PIP-556: the badge counts only what is new (ACC); elsewhere every card. -->
                      <small v-if="usesAccLayout ? notificationUnread > 0 : notificationCount > 0" class="quick-action-badge"
                        :class="{ 'quick-action-badge--error': notificationErrors > 0 }" aria-hidden="true">{{ usesAccLayout ? notificationUnread : notificationCount }}</small>
                    </button>
                    <button v-if="newsShown" type="button" class="launcher-tool-button ck-news" :title="t('controlKNews.button')"
                      :aria-label="t('controlKNews.aria')" data-overlay-wheel-action="news" @click="openNews">
                      <Sparkles :size="20" aria-hidden="true" /><span>{{ t('controlKNews.button') }}</span><i v-if="appNews.dot.value" class="ck-news__dot" aria-hidden="true" />
                    </button>
                    </div>
                  </header>
                  <div class="launcher-tools__actions">
                    <!-- PIP-509: no simulator yet -> no partial tools (the waiting note is in the header, PIP-657). -->
                    <div v-if="!waitingForSimulator" class="quick-panel-main" :class="{ 'quick-panel-main--behind-notifications': isNotificationsOpen || isSpotterSettingsOpen || isNewsOpen }" :inert="isFullQuickPanelPreview || undefined" @click.capture="guardQuickPanelPreview">
                    <div class="quick-panel-categories">
                    <section v-if="usesAccLayout || !quickPanelSupport.quickAutomations || showAllQuickPanelButtons || !fastState.isEngineRunning" class="quick-panel-section" data-quick-panel-section="references" :aria-label="t('controlK.referencesAria')">
                      <h2 class="quick-panel-heading">{{ t('controlK.references') }}</h2>
                      <div class="quick-panel-pair">
                    <div class="quick-reference" :class="{ 'is-active': (isFullQuickPanelPreview || infoTargetActive) }">
                    <button
                      type="button"
                      class="launcher-tool-button launcher-tool-button--target"
                      :class="{ 'is-active': (isFullQuickPanelPreview || infoTargetActive), 'is-selected': selectedWheelActionId === 'target' }"
                      data-overlay-wheel-action="target"
                      :aria-pressed="(isFullQuickPanelPreview || infoTargetActive)"
                      :aria-current="selectedWheelActionId === 'target' ? 'true' : undefined"
                      :aria-label="t('controlK.targetLapAria')"
                      @focus="selectedWheelActionId = 'target'"
                      @click="openInfoTargetSetup"
                    >
                      <Check v-if="(isFullQuickPanelPreview || infoTargetActive)" class="quick-reference-check" :size="12" aria-hidden="true" /><Target :size="22" aria-hidden="true" /><span>{{ t('controlK.targetLap') }}</span>
                    </button>
                    <button v-if="(isFullQuickPanelPreview || infoTargetActive)" class="quick-reference-off" data-overlay-wheel-action="target-disable" :title="t('controlK.targetLapOff')" :aria-label="t('controlK.targetLapOff')" :disabled="referenceBusy" @click="disableReference('target')"><Power :size="14" /></button>
                    </div>
                    <div v-if="quickPanelSupport.quickSectorReferences" class="quick-reference" :class="{ 'is-active': (isFullQuickPanelPreview || customSectorsActive) }">
                    <button type="button" class="launcher-tool-button" :aria-pressed="(isFullQuickPanelPreview || customSectorsActive)" :title="t('controlK.sectorsTitle')" data-overlay-wheel-action="sector-references" @click="isSectorReferenceSetupOpen = true">
                      <Check v-if="(isFullQuickPanelPreview || customSectorsActive)" class="quick-reference-check" :size="12" aria-hidden="true" /><Flag :size="22" aria-hidden="true" /><span>{{ t('controlK.sectorTargets') }}</span>
                    </button>
                    <button v-if="(isFullQuickPanelPreview || customSectorsActive)" class="quick-reference-off" data-overlay-wheel-action="sector-disable" :title="t('controlK.sectorsOffTitle')" :aria-label="t('controlK.sectorsOffAria')" :disabled="referenceBusy" @click="disableReference('sectors')"><Power :size="14" /></button>
                    </div>
                      </div>
                    </section>
                    <section v-if="quickPanelSupport.quickAutomations" class="quick-panel-section quick-panel-automations" :class="{ 'quick-panel-show-all': showAllQuickPanelButtons, 'quick-panel-driving': hideStintWhileDriving && !usesAccLayout }" :aria-label="t('controlK.automationsAria')">
                    <SetupFuelPanel :key="isFullQuickPanelPreview ? 'preview' : 'live'" :preview-expanded="isFullQuickPanelPreview" :body-target="isFullQuickPanelPreview ? '#control-k-fuel-preview' : undefined" show-heading :minutes="isFullQuickPanelPreview ? 30 : fuelStintMinutes" @update:minutes="!isFullQuickPanelPreview && (fuelStintMinutes = $event)" :api="isFullQuickPanelPreview ? quickPanelPreview!.api : getOverlayApi()" status-target="#quick-panel-notification-fuel" separate-view @open="openFuelSetup"
                      :report-unavailable="usesAccLayout" @notice="(text, tone) => usesAccLayout && showVoicePointNotice(text, tone)" />
                    <div class="quick-panel-pair quick-panel-secondary">
                    <h2 class="quick-panel-heading">{{ t('controlK.pit') }}</h2>
                    <PitwallOverlayButton
                      :key="isFullQuickPanelPreview ? 'preview' : 'live'"
                      :api="isFullQuickPanelPreview ? quickPanelPreview!.api : getOverlayApi()"
                      :selected="selectedWheelActionId === 'pitwall'"
                      data-overlay-wheel-action="pitwall"
                      @focus="selectedWheelActionId = 'pitwall'"
                    />
                    <!-- PIP-777: the tyre engineer's grid and stop proposals; named "Box" by the user 29/11. -->
                    <button type="button" class="launcher-tool-button" data-overlay-wheel-action="engineer" :disabled="!boxForCar" :data-unavailable="boxForCar ? undefined : ''"
                      :class="{ 'is-ready': !!(fastState.tyreEngineer?.grid || fastState.tyreEngineer?.stop) }"
                      title="Box: gomme, pressioni, condotti, benzina e riparazioni" @click="openEngineer">
                      <Wrench :size="22" aria-hidden="true" /><span>Box</span>
                    </button>

                    </div>
                    <div class="quick-panel-pressure-pair" :aria-label="t('controlK.tyrePressuresAria')">
                    <PressureTestPanel :api="getOverlayApi()" :disabled="isFullQuickPanelPreview || !boxForCar" :data-unavailable="boxForCar ? undefined : ''" :horizontal="isHorizontalQuickPanel"
                      :feedback-target="usesAccLayout ? '#quick-panel-notification-estimate' : '#quick-panel-pressure-test-feedback'"
                      :status-line="usesAccLayout" @status="onPressureTestStatus" @outcome="onPressureTestOutcome" />
                    <button
                      type="button"
                      class="launcher-tool-button launcher-tool-button--training launcher-tool-button--pressure"
                      :class="{ 'is-ready': quickPanelPressureState.state === 'ready', 'is-awaiting-pit': quickPanelPressureState.reason === 'pit_pause_required', 'is-selected': selectedWheelActionId === 'pressure' }"
                      data-overlay-wheel-action="pressure"
                      @focus="selectedWheelActionId = 'pressure'"
                      :aria-label="dryPressurePresentation.ariaLabel"
                      aria-describedby="pressure-action-status"
                      :title="dryPressurePresentation.ariaLabel + ': ' + dryPressurePresentation.guidance"
                      :data-state="isDryPressureApplying ? 'pending' : quickPanelPressureState.state === 'ready' ? 'ready' : 'unavailable'"
                      :aria-busy="isDryPressureApplying"
                      :disabled="isDryPressureApplying || (!usesAccLayout && quickPanelPressureState.state !== 'ready')"
                      :data-unavailable="usesAccLayout && quickPanelPressureState.state !== 'ready' ? '' : undefined"
                      @click="applyDryPressure"
                    >
                      <LoaderCircle v-if="isDryPressureApplying" class="quick-state-icon" :size="16" aria-hidden="true" />
                      <CircleCheck v-else-if="quickPanelPressureState.state === 'ready'" class="quick-state-icon" :size="16" aria-hidden="true" />
                      <CircleMinus v-else class="quick-state-icon" :size="16" aria-hidden="true" />
                      <span>{{ t('controlK.fixPressuresLine1') }}<br>{{ t('controlK.fixPressuresLine2') }}</span>
                      <small v-if="pressureBadge" class="quick-action-badge" aria-hidden="true">{{ pressureBadge }}</small>
                    </button>
                    </div>
                    <div v-if="isFullQuickPanelPreview" id="control-k-fuel-preview" class="control-k-fuel-preview" />
                    <Teleport defer to="#quick-panel-notification-requests">
                    <ControlKFriendRequests :key="isFullQuickPanelPreview ? 'preview' : 'live'" :api="isFullQuickPanelPreview ? quickPanelPreview!.api : getOverlayApi()" />
                    </Teleport>
                    <div class="control-k-pressure-info" :class="{ 'control-k-pressure-info--preview': showQuickPanelPressurePreview }">
                  <Teleport defer to="#quick-panel-horizontal-feedback" :disabled="!isHorizontalQuickPanel">
                  <div class="quick-panel-feedback">
                  <!-- PIP-522: the permanent pressure line became the button badge and
                       the context line; only command outcomes are shown as messages. -->
                  <p id="pressure-action-status" class="quick-panel-visually-hidden">
                    {{ t('controlK.pressureStatus', { state: dryPressurePresentation.stateLabel, guidance: dryPressurePresentation.guidance }) }}
                  </p>
                  <p class="quick-panel-action-hint" role="status" aria-live="polite" :title="quickPanelHint">
                    <Info :size="12" aria-hidden="true" />
                    <span>{{ quickPanelHint }}</span>
                  </p>
                  </div>
                  </Teleport>
                  <Teleport defer to="#quick-panel-notification-pressure">
                  <p v-if="pressureOutcome" class="launcher-hint quick-panel-pressure-status" :class="`quick-panel-pressure-status--${pressureOutcome.tone}`"
                    role="status" aria-live="polite" :title="pressureOutcome.text">
                    {{ pressureOutcome.text }}
                  </p>
                  <div v-if="showQuickPanelPressurePreview" class="pressure-plan" role="status" :aria-label="t('controlK.pressurePlanAria')">
                    <!-- PIP-527: one target for all tyres in the header; per tyre only the
                         measured (compensated) pressure and the clicks to apply. -->
                    <div class="pressure-plan__meta">
                      <strong v-if="pressurePlanTargetPsi !== null">{{ t('controlK.pressureTarget', { psi: pressurePlanTargetPsi.toFixed(1).replace('.', ',') }) }}</strong>
                      <span>{{ t('controlK.pressureLaps', { done: quickPanelPressureState.recommendation?.completed_laps || 0, compound: quickPanelPressureState.recommendation?.compound || '—' }) }}</span>
                    </div>
                    <p v-if="pressureOrigin" class="pressure-plan__origin" :title="pressureOrigin">{{ pressureOrigin }}</p>
                    <table v-if="quickPanelPressureState.recommendation?.wheels" class="pressure-plan__table">
                      <thead><tr><th>{{ t('controlK.tyre') }}</th><th>{{ t('controlK.measured') }}</th><th>{{ t('controlK.clicks') }}</th></tr></thead>
                      <tbody>
                        <tr v-for="row in quickPanelPressureState.preview || []" :key="row.wheel">
                          <th>{{ row.wheel }}</th><td>{{ row.compensatedPsi?.toFixed?.(1)?.replace('.', ',') ?? '—' }}</td><td class="pressure-plan__clicks">{{ row.clicks > 0 ? '+' : '' }}{{ row.clicks ?? '—' }}</td>
                        </tr>
                      </tbody>
                    </table>
                    <p v-else class="pressure-plan__empty">{{ dryPressurePresentation.guidance }}</p>
                  </div>
                  </Teleport>

                    </div>
                    </section>
                    </div>
                    <!-- PIP-509: audio alerts are always the last row (vertical) or last column (horizontal). -->
                    <QuickPanelVoiceControls v-if="quickPanelSupport.quickVoiceControls"
                      :extended-controls="quickPanelSupport.extendedVoiceControls"
                      :coach="isFullQuickPanelPreview || coachVoiceOn"
                      :references="isFullQuickPanelPreview || referencesVoiceOn"
                      :pressure="isFullQuickPanelPreview || pressureVoiceOn"
                      :target="isFullQuickPanelPreview || targetVoiceOn"
                      :session-label="isFullQuickPanelPreview ? t('controlK.session.race') : voiceSessionLabel"
                      :disabled="!isFullQuickPanelPreview && (!canUseSpotterControls || !voiceSessionMode)"
                      @toggle-coach="toggleCoachAudio"
                      @toggle-references="toggleTrackVoiceReferences"
                      @toggle-pressure="togglePressureAudio"
                      @toggle-target="toggleTargetVoice"
                      :spotter="usesAccLayout ? (isFullQuickPanelPreview || spotterRadioEnabled) : null"
                      @toggle-spotter="toggleSpotterRadio"
                      @open-spotter-settings="openSpotterSettings"
                    />
                    </div>
                    <div id="quick-panel-pressure-test-feedback" class="quick-panel-pressure-test-feedback" />
                    <!-- PIP-518: horizontal layout keeps every message in one column, last on the right. -->
                    <div v-show="isHorizontalQuickPanel && !waitingForSimulator && !isNotificationsOpen && !isSpotterSettingsOpen && !isNewsOpen" class="quick-panel-horizontal-side" :inert="isFullQuickPanelPreview || undefined" @click.capture="guardQuickPanelPreview">
                      <div id="quick-panel-horizontal-feedback" class="quick-panel-horizontal-feedback" />
                    </div>
                    <section v-if="isNewsOpen && !waitingForSimulator" class="quick-panel-news">
                      <ControlKNews ref="newsPanel" v-model:point="newsPoint" :api="getOverlayApi()" :moving="demoMoving(fastState)"
                        @back="closeNews" @hide="hideNews" @select="actionSelection.preferWhenAvailable([$event], 'news-back')" />
                    </section>
                    <section v-if="isSpotterSettingsOpen && !waitingForSimulator" class="quick-panel-spotter-settings"
                      :aria-label="t('quickPanel.spotterSettings.title')">
                      <SpotterSettingsPanel :stationary="demoStationary(fastState)" @back="closeSpotterSettings"
                        @select="$event === 'spotter-voice-test' ? actionSelection.preferWhenAvailable([$event], 'spotter-voice-intro-ok') : actionSelection.select($event)" />
                    </section>
                    <!-- PIP-532: one view for everything worth reading; the buttons give way to it. -->
                    <section v-show="isNotificationsOpen && !waitingForSimulator" class="quick-panel-notifications" :aria-label="t('controlK.notifications')"
                      :inert="isFullQuickPanelPreview || undefined" @click.capture="guardQuickPanelPreview">
                      <!-- PIP-556: one card at a time (errors, then decisions, then outcomes), ‹ n/N ›,
                           "Svuota" clears what is only to read; decisions (plan, friend requests) stay. -->
                      <ControlKViewHeader v-if="usesAccLayout" :title="t('controlK.notifications')"
                        :subtitle="notificationPages > 1 ? t('controlK.pageOf', { page: notificationPage + 1, total: notificationPages }) : null"
                        action="notifications-close" @back="closeNotifications">
                        <template v-if="notificationPages > 1">
                          <button type="button" class="launcher-tool-button quick-panel-notifications__page" :aria-label="t('controlK.prevNotification')"
                            data-overlay-wheel-action="notifications-prev" @click="showNotificationPage(-1)"><ChevronLeft :size="16" aria-hidden="true" /></button>
                          <button type="button" class="launcher-tool-button quick-panel-notifications__page" :aria-label="t('controlK.nextNotification')"
                            data-overlay-wheel-action="notifications-next" @click="showNotificationPage(1)"><ChevronRight :size="16" aria-hidden="true" /></button>
                        </template>
                        <button type="button" class="launcher-tool-button quick-panel-notifications__clear" :title="t('controlK.clearTitle')"
                          data-overlay-wheel-action="notifications-clear" @click="clearNotifications(['info', 'error'])">{{ t('controlK.clear') }}</button>
                      </ControlKViewHeader>
                      <header v-else class="quick-panel-notifications__header">
                        <h2 class="quick-panel-heading">{{ t('controlK.notifications') }}</h2>
                        <button type="button" class="launcher-tool-button quick-panel-notifications__close" :title="t('controlK.closeNotifications')" :aria-label="t('controlK.closeNotifications')"
                          data-overlay-wheel-action="notifications-close" @click="closeNotifications">
                          <X :size="16" aria-hidden="true" />
                        </button>
                      </header>
                      <div ref="notificationsBody" class="quick-panel-notifications__body">
                        <div id="quick-panel-notification-estimate" class="quick-panel-notification-estimate" />
                        <div id="quick-panel-notification-fuel" class="control-k-fuel-status" />
                        <div id="quick-panel-notification-pressure" class="quick-panel-notification-pressure" />
                        <div id="quick-panel-notification-requests" class="quick-panel-notification-requests" />
                      </div>
                    </section>
                    <details v-if="showQuickPanelDevTools" class="quick-panel-dev" @click.capture="guardQuickPanelDevTools">
                      <summary>Strumenti sviluppo</summary>
                      <button type="button" class="launcher-tool-button" :aria-pressed="previewAllQuickPanelButtons" data-quick-panel-preview @click="toggleQuickPanelPreview">
                        {{ previewAllQuickPanelButtons ? 'Ripristina visibilità' : 'Anteprima completa Ctrl+K' }}
                      </button>
                      <p v-if="isFullQuickPanelPreview" class="launcher-hint" role="status">Anteprima visiva · dati dimostrativi, comandi disattivati.</p>
                    <template v-if="quickPanelSupport.quickAutomations">
                    <button v-if="quickPanelPressureState.qaAvailable" type="button" class="launcher-tool-button launcher-tool-button--target" @click="testDryPressure">Genera raccomandazione TEST</button>
                    <p v-if="quickPanelPressureState.qaAvailable" class="launcher-hint" role="status">Test pressioni: {{ dryPressureBridgeStatus }}</p>
                    <button v-if="quickPanelPressureState.qaActive" type="button" class="launcher-tool-button launcher-tool-button--target" @click="restoreTestDryPressure">Rimuovi raccomandazione TEST</button>
                    </template>
                      <button type="button" class="launcher-tool-button" :disabled="isCheckingPauseMenu" :aria-busy="isCheckingPauseMenu" @click="checkPauseMenu">{{ isCheckingPauseMenu ? 'Verifica in corso…' : 'Verifica menu Pausa' }}</button>
                      <button type="button" class="launcher-tool-button" @click="logAccMenuState">Scrivi stati menu ACC nel log</button>
                      <p v-if="accMenuStateLogMessage" class="launcher-hint" role="status">{{ accMenuStateLogMessage }}</p>
                      <button v-for="item in DIAGNOSTICS_DEV_ACTIONS" :key="item.action" type="button" class="launcher-tool-button" :data-diagnostics-dev="item.action"
                        :disabled="!!diagnosticsDevBusy" :aria-busy="diagnosticsDevBusy === item.action" @click="runDiagnosticsDev(item.action)">{{ item.label }}</button>
                      <p v-if="diagnosticsDevMessage" class="launcher-hint" role="status" data-diagnostics-dev-message>{{ diagnosticsDevMessage }}</p>

                      <button type="button" class="launcher-tool-button" :aria-pressed="isTestMode" @click="toggleTestMode">Test timer</button>
                      <button v-if="canUseVoicePointRecorder" type="button" class="launcher-tool-button" :aria-pressed="voicePointRecorderEnabled" @click="toggleVoicePointRecorder">Registra riferimenti</button>
                    <button
                      type="button"
                      class="launcher-tool-button launcher-tool-button--training"
                      :class="{ 'is-active': qaBotView.active }"
                      :aria-pressed="qaBotView.active"
                      :disabled="qaBotView.pending"
                      @click="toggleQaBot"
                    >
                      {{ qaBotView.label }}
                    </button>
                    <p class="launcher-hint" role="status" aria-live="polite">
                      Bot: {{ qaBotView.stateLabel }} · {{ qaBotView.reason }}
                      <template v-if="qaBotState.state === 'ACTIVE'">
                        · {{ qaBotState.speedKmh ?? 0 }} km/h · giri validi {{ qaBotState.lapsValid }}/{{ qaBotState.lapsCompleted }}
                      </template>
                    </p>
                    </details>
                  </div>
                  <!-- PIP-556: one status line of fixed height for every message (ACC). -->
                  <p v-if="usesAccLayout && !waitingForSimulator" class="ck-status" :class="controlKStatus ? `ck-status--${controlKStatus.tone}` : 'ck-status--empty'"
                    role="status" aria-live="polite" :title="controlKStatus?.text">
                    <Info v-if="controlKStatus" :size="12" aria-hidden="true" /><span>{{ controlKStatus?.text }}</span>
                  </p>
                </div>
                <!-- ACC: the Racer Core mark keeps its column in every view, so the editor
                     header (←) never sits under the placement lock in the top-left corner. -->
                <div v-else :class="usesAccLayout ? ['ck-shell', { 'ck-shell--box': isEngineerOpen || isStopPopup }] : 'ck-shell--plain'">
                <img v-if="usesAccLayout" class="quick-panel-logo ck-shell__logo" src="/branding/auth/racercore-rc.svg" alt="Racer Core" width="56" height="28">
                <div :class="usesAccLayout ? 'ck-shell__view' : 'ck-shell--plain'">
                <!-- User 01/12 evening: Sara's stop proposal as a pop-up over whatever was open; done = back to it. -->
                <ControlKEngineerPanel v-if="isStopPopup" popup :engineer="fastState.tyreEngineer" :api="getOverlayApi()" @done="endStopPopup" @cancel="endStopPopup" @pending="onStopPopupPending" />
                <QuickCountdown v-else-if="isQuickTimerOpen" ref="quickCountdownView" :status="quickTimer.status.value" :display="quickTimer.display.value" @start="startQuickTimer" @cancel="closeQuickTimer"
                  :armed="timerCancelArmed" @back="leaveQuickTimer" />
                <InfoTargetSetup
                  v-else-if="isTargetSetupOpen"
                  ref="targetSetup"
                  appearance="quick-panel"
                  :target-time-ms="infoTargetTimeMs"
                  :tolerance-ms="infoTargetToleranceMs"
                  :keep-between-sessions="infoTargetKeepBetweenSessions"
                  :best-lap-ms="fastState.info?.bestLapTimeMs ?? null"
                  :last-lap-ms="fastState.info?.lastLapTimeMs ?? null"
                  @set-target-time="infoTargetTimeMs = $event"
                  @select-tolerance="infoTargetToleranceMs = $event"
                  @toggle-keep="infoTargetKeepBetweenSessions = !infoTargetKeepBetweenSessions"
                  @confirm="confirmInfoTarget"
                  @cancel="cancelInfoTargetSetup"
                />
                <ControlKEngineerPanel v-else-if="isEngineerOpen" :engineer="fastState.tyreEngineer" :api="getOverlayApi()" :game-live="boxGameLive" :grid-proposal="gridPopupOpen !== null" @cancel="closeEngineer" />
                <SetupFuelPanel v-else-if="isFuelSetupOpen && support.quickAutomations" ref="fuelEditor" v-model:minutes="fuelStintMinutes" :api="getOverlayApi()" editor-only @cancel="closeFuelSetup"
                  :number-field="usesAccLayout"
                  @notice="(text, tone) => usesAccLayout && showVoicePointNotice(text, tone)" />
                <SectorReferenceSetup v-else-if="isSectorReferenceSetupOpen && support.quickSectorReferences" ref="sectorReferenceSetup" keyboard-overlay @cancel="closeSectorReferenceSetup" @saved="saveSectorReferenceSetup" />
                </div>
                </div>
              </template>

              <template v-else-if="phase === 'completed'">
                <div v-if="!soundEnabled" class="overlay-topline">
                  <div class="overlay-topline-actions">
                    <em class="mute-chip" role="status" :aria-label="t('controlK.mutedAria')">{{ t('controlK.muted') }}</em>
                  </div>
                </div>
                <div class="completed-banner" role="status">
                  <span class="completed-check" aria-hidden="true">&#10003;</span>
                  <strong>{{ t('controlK.trainingDone') }}</strong>
                </div>
                <div class="overlay-actions">
                  <button type="button" class="primary" data-overlay-wheel-action="reset-training" :aria-label="primaryActionLabel" @click="executePrimaryAction">
                    {{ primaryActionLabel }}
                    <span class="key-hint" aria-hidden="true">Ctrl+N</span>
                  </button>
                </div>
              </template>

              <template v-else-if="phase === 'select'">
                <button type="button" class="utility-action overlay-menu-back" data-overlay-wheel-action="main-menu" @click="returnToMainMenu">{{ t('controlK.mainMenu') }}</button>
                <div class="overlay-main">
                  <div v-if="!soundEnabled" class="overlay-topline">
                    <div class="overlay-topline-actions">
                      <em class="mute-chip" role="status" :aria-label="t('controlK.mutedAria')">{{ t('controlK.muted') }}</em>
                    </div>
                  </div>
                  <h1>{{ selectedTraining.title }}</h1>
                  <OverlaySelectSetup
            :selected-training="selectedTraining"
            :selected-training-id="selectedTrainingId"
            :training-overlay-training-list="trainingOverlayTrainingList"
            :selected-mode-list="selectedModeList"
            :selected-mode-id="selectedModeId"
            :selected-mode="selectedMode"
            :selected-plan-chips="selectedPlanChips"
            :sound-enabled="soundEnabled"
            :auto-dim-during-run="autoDimDuringRun"
            :overlay-shortcuts="overlayShortcuts"
            :is-training-picker-open="isTrainingPickerOpen"
            :is-settings-open="isSettingsOpen"
            @select-training="selectTraining"
            @select-mode="selectMode"
            @toggle-training-picker="toggleTrainingPicker"
            @toggle-settings="toggleSettingsPanel"
            :auto-advance-step="autoAdvanceStep"
            :auto-advance-seconds="autoAdvanceSeconds"
            @toggle-sound="toggleSound"
                    @toggle-auto-dim="toggleAutoDimDuringRun"
                    @toggle-auto-advance="toggleAutoAdvanceStep"
                    @select-auto-advance-seconds="selectAutoAdvanceSeconds"
                  />
                </div>
                <div class="overlay-actions">
                  <button type="button" class="primary" data-overlay-wheel-action="start-training" :aria-label="primaryActionLabel" @click="executePrimaryAction">
                    {{ primaryActionLabel }}
                    <span class="key-hint" aria-hidden="true">Ctrl+N</span>
                  </button>

                </div>
                <p class="launcher-hint" aria-hidden="true">
                  {{ t('controlK.selectHint') }}
                </p>
              </template>

              <template v-else>
                <div class="overlay-main">
                  <OverlayHud
                    :active-step="activeStep"
                    :active-step-index="activeStepIndex"
                    :total-steps="totalSteps"
                    :active-task="activeTask"
                    :formatted-time="formattedTime"
                    :live-lap="liveLap"
                    :phase="phase"
                    :progress-percent="progressPercent"
                    :hud-transition-key="hudTransitionKey"
                    :is-shortcut-stop-confirm-open="isShortcutStopConfirmOpen"
                    :is-saving="isSaving"
                    :muted="!soundEnabled"
                    :auto-advance-remaining-sec="autoAdvanceRemainingSec"
                    :auto-advance-total-sec="autoAdvanceSeconds"
                    @cancel-auto-advance="cancelAutoAdvance"
                  />
                </div>
                <div class="overlay-actions">
                  <button
                    type="button"
                    class="primary"
                    :data-overlay-wheel-action="isShortcutStopConfirmOpen ? 'confirm-stop' : primaryAction"
                    :aria-label="isShortcutStopConfirmOpen ? t('controlK.confirmStopAria') : primaryActionLabel"
                    @click="executePrimaryAction"
                  >
                    {{ isShortcutStopConfirmOpen ? t('controlK.confirm') : primaryActionLabel }}
                    <span v-if="!isShortcutStopConfirmOpen" class="key-hint" aria-hidden="true">Ctrl+N</span>
                  </button>
                  <Transition name="chip-pop">
                    <button
                      v-if="phase === 'paused' && !isShortcutStopConfirmOpen"
                      type="button"
                      class="utility-action skip-step-action"
                      data-overlay-wheel-action="skip-step"
                      :aria-label="t('controlK.skipStepAria')"
                      :title="t('controlK.skipStep')"
                      @click="skipPausedStepIfSourceReady"
                    >
                      {{ t('controlK.skipStep') }}
                    </button>
                  </Transition>
                  <button
                    v-if="!isShortcutStopConfirmOpen"
                    type="button"
                    data-overlay-wheel-action="stop-training"
                    class="secondary-action danger-action stop-hold-action"
                    :class="{ 'is-holding': stopHoldProgress > 0 }"
                    :style="{ '--stop-progress': stopHoldProgressPercent }"
                    :aria-label="t('controlK.stopAria')"
                    @click="$event.detail === 0 && handleGlobalStop()"
                    @pointerdown.prevent="startStopHold('pointer')"
                    @pointerup.prevent="cancelStopHold"
                    @pointerleave="cancelStopHold"
                    @pointercancel="cancelStopHold"
                    @keydown.space.prevent="startStopHold('keyboard')"
                    @keyup.space.prevent="cancelStopHold"
                  >
                    {{ t('controlK.stop') }}
                  </button>
                  <button v-else type="button" class="secondary-action" data-overlay-wheel-action="cancel-stop" @click="closeShortcutStopConfirm">
                    {{ t('controlK.cancelStop') }}
                  </button>
                </div>
              </template>

            </div>
          </Transition>
        </section>
      </Transition>
    </div>

  </main>
</template>

<style lang="scss">
@use '~/assets/scss/training-overlay' as *;

.pressure-plan {
  display: grid;
  gap: 5px;
  min-width: 0;
  padding: 7px;
  border: 1px solid rgba(255, 255, 255, 0.09);
  border-radius: 8px;
  background: rgba(2, 6, 12, 0.28);
  color: rgba(238, 248, 244, 0.78);
  font-variant-numeric: tabular-nums;
}

.pressure-plan__meta {
  display: flex;
  align-items: center;
  gap: 7px;
  font-size: 9px;
  font-weight: 800;

  strong { color: #f6fff9; font-size: 10px; }
  span { margin-left: auto; }
}

/* PIP-552: where a retained correction was computed; same tone as the meta row. */
.pressure-plan__origin {
  margin: 0;
  font-size: 9px;
  font-weight: 700;
  white-space: nowrap;
  overflow: hidden;
  text-overflow: ellipsis;
}

.pressure-plan__table {
  width: 100%;
  table-layout: fixed;
  border-collapse: collapse;
  font-size: 10px;
  line-height: 1.15;
  text-align: right;

  th, td { padding: 3px 2px; white-space: nowrap; }
  thead th { color: rgba(226, 238, 247, 0.5); font-size: 8px; font-weight: 850; }
  thead th:first-child, tbody th { text-align: left; }
  tbody tr { border-top: 1px solid rgba(255, 255, 255, 0.06); }
  tbody th { color: #f6fff9; font-weight: 950; }
}

.pressure-plan__clicks { color: #86efac; font-weight: 950; }
.pressure-plan__note, .pressure-plan__empty { margin: 0; color: rgba(226, 238, 247, 0.52); font-size: 8px; line-height: 1.2; text-align: left; }
</style>
