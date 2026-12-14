import { computed, onBeforeUnmount, onMounted, ref } from 'vue'
import {
  DEFAULT_SPOTTER_SESSION_MODES,
  NO_SPOTTER_SESSION_MODES,
  SPOTTER_SESSION_MODES,
  normalizeSpotterSessionModes,
  serializeSpotterSessionModes,
  toggleSpotterSessionMode,
  type SpotterSessionMode,
} from '~/services/spotter/spotterSessionPolicy'
import { DEFAULT_VOICE_ID, isVoiceId, voiceEntry, voiceForLanguage, voicesForLanguage, type VoiceId } from '~/config/voiceCatalog'
import { useI18n } from '~/i18n'
import { noteFeatureUse } from '~/services/usage/featureUseNote'
import { voiceSettingsNote } from '~/services/usage/voiceSettingsNote'
import { defaultSpotterGroups, mutedSpotterKinds, parseSpotterGroups, type SpotterGroupId, type SpotterGroupSettings } from '~/services/spotter/spotterGroups'

export type SpotterVoiceId = VoiceId

const { locale } = useI18n()

/** PIP-667: the two voices of the interface language (Sara/Nicola or Heart/Michael). */
export const spotterVoiceOptions = computed(() => voicesForLanguage(locale.value).map(voice => ({ id: voice.id, label: voice.label, image: voice.image })))

const STORAGE_KEYS = {
  voice: 'acc.spotter.voice',
  targetLapVoiceEnabled: 'acc.spotter.targetLap.enabled',
  targetLapSessionModes: 'acc.spotter.targetLap.sessionModes',
  pressureWarningsEnabled: 'acc.spotter.pressureWarnings.enabled',
  pressureWarningSessionModes: 'acc.spotter.pressureWarnings.sessionModes',
  pressureLossVoiceEnabled: 'acc.spotter.pressureLoss.enabled',
  spotterRadioEnabled: 'acc.spotter.radio.enabled',
  spotterGroups: 'acc.spotter.groups',            // PIP-800: Imposta spotter
  boxProposals: 'acc.spotter.boxProposals',       // PIP-800: Proposte di Box
  referencesEnabled: 'acc.trackVoiceReferences.enabled',
  coachEnabled: 'acc.spotter.trainingCoach.enabled',
  referenceSessionModes: 'acc.trackVoiceReferences.sessionModes',
  lapTimeSessionModes: 'acc.spotter.trainingCoach.sessionModes',
  adaptiveCoachEnabled: 'acc.adaptiveCoach.enabled',
  adaptiveCoachSessionModes: 'acc.adaptiveCoach.sessionModes',
  adaptiveCoachMode: 'acc.adaptiveCoach.mode',
}

/**
 * 06/11 (user): the adaptive "Feedback coach" is switched off for everyone: hidden on the Spotter page and never
 * spoken, whatever was stored. Its logic, settings and tests stay; true brings it back.
 */
export const ADAPTIVE_COACH_AVAILABLE = false

/** PIP-260: 'focus' = una curva alla volta (default), 'all' = ogni curva
 * con errore persistente parla sul proprio marker. */
export type AdaptiveCoachMode = 'focus' | 'all'

const SETTINGS_CHANGED_EVENT = 'acc-spotter-voice-settings-change'

// The stored choice is a voice of either language; the one speaking is its twin in the interface language.
const storedVoice = ref<SpotterVoiceId>(DEFAULT_VOICE_ID)
const selectedVoice = computed<SpotterVoiceId>(() => voiceForLanguage(storedVoice.value, locale.value))
const referencesEnabled = ref(false)
const coachEnabled = ref(false)
const referenceSessionModes = ref<SpotterSessionMode[]>([...DEFAULT_SPOTTER_SESSION_MODES])
const lapTimeSessionModes = ref<SpotterSessionMode[]>([...DEFAULT_SPOTTER_SESSION_MODES])
const adaptiveCoachEnabled = ref(false)
const adaptiveCoachSessionModes = ref<SpotterSessionMode[]>([...DEFAULT_SPOTTER_SESSION_MODES])
const adaptiveCoachMode = ref<AdaptiveCoachMode>('focus')
const loaded = ref(false)
const targetLapVoiceEnabled = ref(true)
const pressureWarningsEnabled = ref(true)
// PIP-784 (owner 08/12): the "pressure correction" voice is off in races by default; whoever wants it
// switches it on. A choice already saved is kept. Owner 14/12 (drivers' request): off in qualifying by default too.
const DEFAULT_PRESSURE_WARNING_SESSION_MODES: SpotterSessionMode[] = ['practice']
const pressureWarningSessionModes = ref<SpotterSessionMode[]>([...DEFAULT_PRESSURE_WARNING_SESSION_MODES])
const targetLapSessionModes = ref<SpotterSessionMode[]>([...SPOTTER_SESSION_MODES])
// PIP-774: the race/qualifying spotter (pressure loss included) is one beta switch, on the Spotter
// page and in Ctrl+K (user 25/11: no long list of alerts). Off is the mute: the logger still decides
// and records every call in the diary. Off by default while it is a beta.
const spotterRadioEnabled = ref(false)
const spotterGroups = ref<SpotterGroupSettings>(defaultSpotterGroups())
const boxProposalsEnabled = ref(true)

// PIP-533: the global on/off is gone from the webapp. An alert switched off
// becomes "no session" once, so every alert is decided by its sessions only.
const MIGRATED_MASTERS: Array<[keyof typeof STORAGE_KEYS, keyof typeof STORAGE_KEYS]> = [
  ['referencesEnabled', 'referenceSessionModes'], ['coachEnabled', 'lapTimeSessionModes'],
  ['pressureWarningsEnabled', 'pressureWarningSessionModes'], ['adaptiveCoachEnabled', 'adaptiveCoachSessionModes'],
  ['targetLapVoiceEnabled', 'targetLapSessionModes'],
]
function migrateMasterSwitches() {
  for (const [master, modes] of MIGRATED_MASTERS) {
    if (window.localStorage.getItem(STORAGE_KEYS[master]) !== '0') continue
    window.localStorage.setItem(STORAGE_KEYS[modes], NO_SPOTTER_SESSION_MODES)
    window.localStorage.setItem(STORAGE_KEYS[master], '1')
  }
}

function resolveVoiceId(value: unknown): SpotterVoiceId {
  return isVoiceId(value) ? value : DEFAULT_VOICE_ID
}

function canUseStorage() {
  return typeof window !== 'undefined'
}

function readSettings() {
  if (!canUseStorage()) return
  migrateMasterSwitches()
  storedVoice.value = resolveVoiceId(window.localStorage.getItem(STORAGE_KEYS.voice))
  targetLapVoiceEnabled.value = window.localStorage.getItem(STORAGE_KEYS.targetLapVoiceEnabled) !== '0'
  const targetModesRaw = window.localStorage.getItem(STORAGE_KEYS.targetLapSessionModes)
  // The target voice spoke in every session before it had session choices.
  targetLapSessionModes.value = targetModesRaw === null ? [...SPOTTER_SESSION_MODES] : normalizeSpotterSessionModes(targetModesRaw)
  const pressureRaw = window.localStorage.getItem(STORAGE_KEYS.pressureWarningsEnabled)
  pressureWarningsEnabled.value = pressureRaw === null ? true : pressureRaw === '1'
  const pressureModesRaw = window.localStorage.getItem(STORAGE_KEYS.pressureWarningSessionModes)
  pressureWarningSessionModes.value = pressureModesRaw === null
    ? [...DEFAULT_PRESSURE_WARNING_SESSION_MODES]
    : normalizeSpotterSessionModes(pressureModesRaw)
  spotterRadioEnabled.value = window.localStorage.getItem(STORAGE_KEYS.spotterRadioEnabled) === '1'
  spotterGroups.value = parseSpotterGroups(window.localStorage.getItem(STORAGE_KEYS.spotterGroups))
  boxProposalsEnabled.value = window.localStorage.getItem(STORAGE_KEYS.boxProposals) !== '0'
  mirrorSpotterSettings()
  const referencesRaw = window.localStorage.getItem(STORAGE_KEYS.referencesEnabled)
  const coachRaw = window.localStorage.getItem(STORAGE_KEYS.coachEnabled)
  referencesEnabled.value = referencesRaw === null ? true : referencesRaw === '1'
  coachEnabled.value = coachRaw === null ? true : coachRaw === '1'
  referenceSessionModes.value = normalizeSpotterSessionModes(window.localStorage.getItem(STORAGE_KEYS.referenceSessionModes))
  lapTimeSessionModes.value = normalizeSpotterSessionModes(window.localStorage.getItem(STORAGE_KEYS.lapTimeSessionModes))
  const adaptiveRaw = window.localStorage.getItem(STORAGE_KEYS.adaptiveCoachEnabled)
  adaptiveCoachEnabled.value = adaptiveRaw === null ? true : adaptiveRaw === '1'
  adaptiveCoachSessionModes.value = normalizeSpotterSessionModes(window.localStorage.getItem(STORAGE_KEYS.adaptiveCoachSessionModes))
  adaptiveCoachMode.value = window.localStorage.getItem(STORAGE_KEYS.adaptiveCoachMode) === 'all' ? 'all' : 'focus'
  loaded.value = true
  noteVoiceSettings()
}

// PIP-784 point 8: one diary line when the voice choices change (every window loads them: only a change is noted).
let lastVoiceSettings = ''
function noteVoiceSettings() {
  const note = voiceSettingsNote({ voice: selectedVoice.value, locale: locale.value, laps: lapTimeSessionModes.value,
    references: referenceSessionModes.value, pressure: pressureWarningSessionModes.value, target: targetLapSessionModes.value,
    spotter: spotterRadioEnabled.value })
  const signature = JSON.stringify(note)
  if (signature === lastVoiceSettings) return
  lastVoiceSettings = signature
  noteFeatureUse(note)
}

function emitSettingsChanged() {
  if (!canUseStorage()) return
  window.dispatchEvent(new CustomEvent(SETTINGS_CHANGED_EVENT))
}

function writeSetting(key: string, value: string) {
  if (!canUseStorage()) return
  window.localStorage.setItem(key, value)
  emitSettingsChanged()
  noteVoiceSettings()
}

function selectVoice(voice: SpotterVoiceId) {
  storedVoice.value = resolveVoiceId(voice)
  writeSetting(STORAGE_KEYS.voice, storedVoice.value)
}

function setReferencesEnabled(enabled: boolean) {
  referencesEnabled.value = enabled
  writeSetting(STORAGE_KEYS.referencesEnabled, enabled ? '1' : '0')
}

function toggleReferences() {
  setReferencesEnabled(!referencesEnabled.value)
}

function setCoachEnabled(enabled: boolean) {
  coachEnabled.value = enabled
  writeSetting(STORAGE_KEYS.coachEnabled, enabled ? '1' : '0')
}

function toggleCoach() {
  setCoachEnabled(!coachEnabled.value)
}

function setReferenceSessionModes(modes: SpotterSessionMode[]) {
  referenceSessionModes.value = normalizeSpotterSessionModes(modes)
  writeSetting(STORAGE_KEYS.referenceSessionModes, serializeSpotterSessionModes(referenceSessionModes.value))
}

function toggleReferenceSessionMode(mode: SpotterSessionMode) {
  setReferenceSessionModes(toggleSpotterSessionMode(referenceSessionModes.value, mode))
}

function setAdaptiveCoachEnabled(enabled: boolean) {
  adaptiveCoachEnabled.value = enabled
  writeSetting(STORAGE_KEYS.adaptiveCoachEnabled, enabled ? '1' : '0')
}

function toggleAdaptiveCoach() {
  setAdaptiveCoachEnabled(!adaptiveCoachEnabled.value)
}

function setAdaptiveCoachSessionModes(modes: SpotterSessionMode[]) {
  adaptiveCoachSessionModes.value = normalizeSpotterSessionModes(modes)
  writeSetting(STORAGE_KEYS.adaptiveCoachSessionModes, serializeSpotterSessionModes(adaptiveCoachSessionModes.value))
}

function toggleAdaptiveCoachSessionMode(mode: SpotterSessionMode) {
  setAdaptiveCoachSessionModes(toggleSpotterSessionMode(adaptiveCoachSessionModes.value, mode))
}

function setAdaptiveCoachMode(mode: AdaptiveCoachMode) {
  adaptiveCoachMode.value = mode === 'all' ? 'all' : 'focus'
  writeSetting(STORAGE_KEYS.adaptiveCoachMode, adaptiveCoachMode.value)
}

function setLapTimeSessionModes(modes: SpotterSessionMode[]) {
  lapTimeSessionModes.value = normalizeSpotterSessionModes(modes)
  writeSetting(STORAGE_KEYS.lapTimeSessionModes, serializeSpotterSessionModes(lapTimeSessionModes.value))
}

function toggleLapTimeSessionMode(mode: SpotterSessionMode) {
  setLapTimeSessionModes(toggleSpotterSessionMode(lapTimeSessionModes.value, mode))
}

function setTargetLapVoiceEnabled(enabled: boolean) {
  targetLapVoiceEnabled.value = enabled
  writeSetting(STORAGE_KEYS.targetLapVoiceEnabled, enabled ? '1' : '0')
}

function setPressureWarningsEnabled(enabled: boolean) {
  pressureWarningsEnabled.value = enabled
  writeSetting(STORAGE_KEYS.pressureWarningsEnabled, enabled ? '1' : '0')
}

function togglePressureWarnings() {
  setPressureWarningsEnabled(!pressureWarningsEnabled.value)
}

function setSpotterRadioEnabled(enabled: boolean) {
  spotterRadioEnabled.value = enabled
  writeSetting(STORAGE_KEYS.spotterRadioEnabled, enabled ? '1' : '0')
}

// PIP-800: the muted call kinds go to the logger too (desktop app): it never queues them, so a call switched off never
// holds the radio before "box, box" (Astra 13/12). No desktop app (browser): only the audio window mutes.
function mirrorSpotterSettings() {
  const bridge = (window as Window & { electronAPI?: { spotterSetMutedKinds?: (kinds: string[]) => Promise<unknown> } }).electronAPI
  void bridge?.spotterSetMutedKinds?.(mutedSpotterKinds(spotterGroups.value, boxProposalsEnabled.value))?.catch?.(() => {})
}

// PIP-800: Imposta spotter (one group on/off) and Proposte di Box.
function setSpotterGroup(id: SpotterGroupId, enabled: boolean) {
  spotterGroups.value = { ...spotterGroups.value, [id]: enabled }
  writeSetting(STORAGE_KEYS.spotterGroups, JSON.stringify(spotterGroups.value))
  mirrorSpotterSettings()
}

function setBoxProposalsEnabled(enabled: boolean) {
  boxProposalsEnabled.value = enabled
  writeSetting(STORAGE_KEYS.boxProposals, enabled ? '1' : '0')
  mirrorSpotterSettings()
}

function setTargetLapSessionModes(modes: SpotterSessionMode[]) {
  targetLapSessionModes.value = normalizeSpotterSessionModes(modes)
  writeSetting(STORAGE_KEYS.targetLapSessionModes, serializeSpotterSessionModes(targetLapSessionModes.value))
}

function setPressureWarningSessionModes(modes: SpotterSessionMode[]) {
  pressureWarningSessionModes.value = normalizeSpotterSessionModes(modes)
  writeSetting(STORAGE_KEYS.pressureWarningSessionModes, serializeSpotterSessionModes(pressureWarningSessionModes.value))
}

export function useSpotterVoiceSettings() {
  const voiceLabel = computed(() => voiceEntry(selectedVoice.value).label)

  let stopSync: (() => void) | null = null

  onMounted(() => {
    readSettings()
    const sync = () => readSettings()
    window.addEventListener('storage', sync)
    window.addEventListener(SETTINGS_CHANGED_EVENT, sync)
    stopSync = () => {
      window.removeEventListener('storage', sync)
      window.removeEventListener(SETTINGS_CHANGED_EVENT, sync)
    }
  })

  onBeforeUnmount(() => {
    stopSync?.()
    stopSync = null
  })

  return {
    targetLapVoiceEnabled,
    setTargetLapVoiceEnabled,
    targetLapSessionModes,
    setTargetLapSessionModes,
    pressureWarningsEnabled,
    pressureWarningSessionModes,
    setPressureWarningsEnabled,
    togglePressureWarnings,
    setPressureWarningSessionModes,
    spotterRadioEnabled,
    setSpotterRadioEnabled,
    spotterGroups,
    setSpotterGroup,
    boxProposalsEnabled,
    setBoxProposalsEnabled,
    loaded,
    selectedVoice,
    voiceLabel,
    referencesEnabled,
    coachEnabled,
    referenceSessionModes,
    lapTimeSessionModes,
    adaptiveCoachEnabled,
    adaptiveCoachSessionModes,
    adaptiveCoachMode,
    load: readSettings,
    selectVoice,
    setReferencesEnabled,
    toggleReferences,
    setCoachEnabled,
    toggleCoach,
    setReferenceSessionModes,
    toggleReferenceSessionMode,
    setLapTimeSessionModes,
    toggleLapTimeSessionMode,
    setAdaptiveCoachEnabled,
    toggleAdaptiveCoach,
    setAdaptiveCoachSessionModes,
    toggleAdaptiveCoachSessionMode,
    setAdaptiveCoachMode,
  }
}
