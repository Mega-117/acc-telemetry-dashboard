<script setup lang="ts">
import { pointScopedId } from '../../shared/voicePointIdentity'
import { useGameContext } from '~/composables/useGameContext'
import { vRcSwitch } from '~/directives/rcSwitch'
import { computed, inject, nextTick, onBeforeUnmount, onMounted, ref, watch, type Ref } from 'vue'
import { useKokoroVoiceLabLifecycle } from '~/composables/useKokoroVoiceLabLifecycle'
import { useFirebaseAuth } from '~/composables/useFirebaseAuth'
import type { SpotterVoiceId } from '~/composables/useSpotterVoiceSettings'
import { VOICE_IDS, isVoiceId, voiceEntry, voiceForLanguage, voicesForLanguage, type VoiceLanguage } from '~/config/voiceCatalog'
import { useI18n } from '~/i18n'
import { useVoiceLabRuntime } from '~/composables/useVoiceLabRuntime'
import { trainingOverlayCatalog, trainingOverlayOrder, type TrainingOverlayId } from '~/config/trainingOverlayCatalog'
import type { VoiceScript, VoiceScriptScenario, VoiceScriptStep } from '~/config/voiceScript'
import {
  LAP_TIME_AUDIO_DEFAULT_SPEED,
  LAP_TIME_AUDIO_MAX_TENTHS,
  LAP_TIME_AUDIO_MIN_TENTHS,
  buildLapTimeVoiceEntry,
  type LapTimeAudioVoice,
  type LapTimeVoiceEntry,
} from '~/services/overlay/lapTimeAnnouncer'
import {
  TRACK_VOICE_DEFAULT_SPEED,
  TRACK_VOICE_SPEED_OPTIONS,
  buildReferenceSaveEntry,
  clampTimingOffsetSec,
  collectReferenceAudioPaths,
  normalizeTrackVoiceSpeed,
  resolveTrackVoiceReferenceAudioPath,
} from '~/services/spotter/trackVoiceReferences'
import { publishTrackVoiceReferencesChanged } from '~/services/spotter/trackVoiceReferenceChanges'
import RacingSwitch from '~/components/ui/RacingSwitch.vue'
import ReferenceTiming from '~/components/voice/ReferenceTiming.vue'
import { ArrowLeft, Trash2 } from '@lucide/vue'
import VoiceReferenceMapPanel from '~/components/voice/VoiceReferenceMapPanel.vue'

const pageNav = inject<Ref<HTMLElement | null> | null>('dashboardPageNav', null)
const { consultedGame } = useGameContext()
definePageMeta({
  layout: 'dashboard'
})

interface ServerVoice {
  id: string
  name?: string
  engine?: string
  gender?: string
  quality?: string
  description?: string
  lang?: string
  language?: string
}

interface LapTimeCatalogRow extends LapTimeVoiceEntry {
  exists: boolean
  bytes: number
  updatedAt: string | null
}

interface TrackVoicePoint {
  game_id?: string
  track_variant?: string | null
  id: string
  track: string
  car?: string
  type?: string
  normalized_car_position: number
  label?: string
  text?: string
  text_en?: string
  audio_path?: string
  audio_voice?: string
  audio_paths?: Record<string, string>
  speed?: number
  enabled?: boolean
  timing_offset_sec?: number | null
  created_at?: string
}

interface TrackVoicePointCatalog {
  tracks: string[]
  points: TrackVoicePoint[]
}

const TTS_SERVER = 'http://localhost:5111'
// PIP-667: the Voice Lab follows the interface language. Italian writes the Italian text and generates
// Sara/Nicola; English the English text and Heart/Michael. Separate tracks: the other language is never touched.
const { locale: labLanguage } = useI18n()
const labVoices = computed(() => voicesForLanguage(labLanguage.value))
const labVoiceIds = computed<SpotterVoiceId[]>(() => labVoices.value.map(voice => voice.id))
const labVoiceNames = computed(() => labVoices.value.map(voice => voice.label).join(' e '))
const isEnglishLab = computed(() => labLanguage.value === 'en')
function voiceName(voice: string) {
  return isVoiceId(voice) ? voiceEntry(voice).label : voice
}
/** Text of a script or coach line in the Voice Lab language. */
function labText(entry: { text: string, textEn?: string }, language: VoiceLanguage = labLanguage.value) {
  return (language === 'en' ? entry.textEn : entry.text) ?? ''
}
function setLabText(entry: { text: string, textEn?: string }, value: string) {
  if (isEnglishLab.value) entry.textEn = value
  else entry.text = value
}
function referenceText(entry: { text?: string, text_en?: string }) {
  return (isEnglishLab.value ? entry.text_en : entry.text) ?? ''
}
const KOKORO_BOOT_POLL_MS = 3000
const KOKORO_BOOT_MAX_MS = 120_000

// ─── Stato server/voci ────────────────────────────────────────────────────────
const serverVoices = ref<ServerVoice[]>([])
const serverState = ref<'checking' | 'online' | 'starting' | 'offline' | 'error'>('checking')
const serverMessage = ref('Controllo server locale...')
const previewVoiceId = ref<SpotterVoiceId>(voiceForLanguage('if_sara', labLanguage.value))
let bootPollHandle: ReturnType<typeof setTimeout> | null = null
let voiceLabMounted = false
const kokoroLifecycle = useKokoroVoiceLabLifecycle()
const voiceLabRuntime = useVoiceLabRuntime()
const route = useRoute()
const { isAdmin } = useFirebaseAuth()
const hasFullVoiceLabAccess = computed(() => isAdmin.value)
const isReferenceOnlyMode = computed(() => !hasFullVoiceLabAccess.value)

// Cronometro avvio motore (PIP-138): dà la sensazione che "sta succedendo
// qualcosa" mentre Kokoro carica, invece di un "Avvio..." muto.
const bootElapsed = ref(0)
let bootTickHandle: ReturnType<typeof setInterval> | null = null
function startBootTimer() {
  bootElapsed.value = 0
  if (bootTickHandle) clearInterval(bootTickHandle)
  bootTickHandle = setInterval(() => { bootElapsed.value += 1 }, 1000)
}
function stopBootTimer() {
  if (bootTickHandle) { clearInterval(bootTickHandle); bootTickHandle = null }
}

// ─── Copione (fonte unica, PIP-98) ────────────────────────────────────────────
const script = ref<VoiceScript | null>(null)
const scriptDirty = ref(false)
const scriptStatus = ref('')
const selectedTrainingId = ref<TrainingOverlayId>('qualifying')
const selectedModeId = ref<'short30' | 'full60'>('short30')
const showScenarios = ref(false)
const pendingRegenKeys = ref<string[]>([])
const batchBusy = ref(false)
const batchStatus = ref('')
const chatterboxDevEnabled = import.meta.dev
const voiceLabSection = ref<'script' | 'references' | 'coach' | 'chatterbox'>(
  route.query.section === 'references' ? 'references'
  : route.query.section === 'coach' ? 'coach'
  : route.query.section === 'chatterbox' && chatterboxDevEnabled ? 'chatterbox'
  : 'script',
)

// Stato per riga (PIP-138): una sola fonte tipizzata invece di stringhe sparse.
type RowState = 'idle' | 'saving' | 'generating' | 'done' | 'error'
const rowTasks = ref<Record<string, { state: RowState; message: string }>>({})

type ToastTimer = ReturnType<typeof setTimeout>
const toastTimers: ToastTimer[] = []

// Toast grafici: feedback visibile anche scrollando (PIP-138).
const toasts = ref<Array<{ id: number; text: string; type: 'success' | 'error' }>>([])
let toastSeq = 0
function pushToast(text: string, type: 'success' | 'error') {
  const id = ++toastSeq
  toasts.value.push({ id, text, type })
  const timer = setTimeout(() => { toasts.value = toasts.value.filter(t => t.id !== id) }, 3500)
  toastTimers.push(timer)
}
function rowState(entry: VoiceScriptStep | VoiceScriptScenario): RowState {
  return rowTasks.value[rowKey(entry)]?.state ?? 'idle'
}
function rowBusy(entry: VoiceScriptStep | VoiceScriptScenario): boolean {
  const s = rowState(entry)
  return s === 'saving' || s === 'generating'
}

// ─── Player ───────────────────────────────────────────────────────────────────
const customText = ref('')
const speechSpeed = ref(1.15)
const isSpeaking = ref(false)
const statusMessage = ref('')
const activeServerAudio = ref<HTMLAudioElement | null>(null)
const previewAudioEl = ref<HTMLAudioElement | null>(null)
const previewAudioUrl = ref('')
const previewAudioObjectUrl = ref('')
const previewAudioLabel = ref('')
const previewAudioStatus = ref('')
const previewAudioError = ref('')

// ─── Libreria tempi giro (PIP-155) ───────────────────────────────────────────
const lapTimeVoiceId = ref<LapTimeAudioVoice>(voiceForLanguage('if_sara', labLanguage.value))
const lapTimeSpeed = ref(LAP_TIME_AUDIO_DEFAULT_SPEED)
const lapTimeFromTenths = ref(900) // 1:30.0, punto comodo per QA rapido.
const lapTimeToTenths = ref(909) // 1:30.9
const lapTimeRows = ref<LapTimeCatalogRow[]>([])
const lapTimeCatalogBusy = ref(false)
const lapTimeCatalogStatus = ref('')
const lapTimeCatalogError = ref('')
const lapTimeGeneratingKey = ref('')
const LAP_TIME_BATCH_LIMIT = 20


function clampLapTimeRange() {
  lapTimeFromTenths.value = Math.max(LAP_TIME_AUDIO_MIN_TENTHS, Math.min(LAP_TIME_AUDIO_MAX_TENTHS, Math.floor(Number(lapTimeFromTenths.value) || LAP_TIME_AUDIO_MIN_TENTHS)))
  lapTimeToTenths.value = Math.max(LAP_TIME_AUDIO_MIN_TENTHS, Math.min(LAP_TIME_AUDIO_MAX_TENTHS, Math.floor(Number(lapTimeToTenths.value) || LAP_TIME_AUDIO_MIN_TENTHS)))
  if (lapTimeFromTenths.value > lapTimeToTenths.value) {
    lapTimeToTenths.value = lapTimeFromTenths.value
  }
}

function lapTimeClockLabel(tenths: number) {
  const totalSeconds = Math.floor(tenths / 10)
  const minutes = Math.floor(totalSeconds / 60)
  const seconds = String(totalSeconds % 60).padStart(2, '0')
  return `${minutes}:${seconds}.${tenths % 10}`
}

const lapTimeRangeCount = computed(() => Math.max(0, lapTimeToTenths.value - lapTimeFromTenths.value + 1))
const lapTimeGeneratedCount = computed(() => lapTimeRows.value.filter(row => row.exists).length)
const lapTimeBatchTooLarge = computed(() => lapTimeRangeCount.value > LAP_TIME_BATCH_LIMIT)
const lapTimePreviewEntry = computed(() => buildLapTimeVoiceEntry(lapTimeFromTenths.value, lapTimeVoiceId.value, lapTimeSpeed.value))

// ─── Riferimenti frenata per pista (PIP-204) ─────────────────────────────────
const selectedReferenceTrack = ref(typeof route.query.track === 'string' ? route.query.track : 'Spa')
const selectedReferenceGame = ref(consultedGame.value)
const selectedReferenceVariant = ref<string | null>(consultedGame.value !== 'acc' && route.query.game === consultedGame.value && typeof route.query.variant === 'string' ? route.query.variant || null : null)
watch(consultedGame, game => {
  selectedReferenceGame.value = game
  selectedReferenceVariant.value = null
  changeReferenceScope()
}, { flush: 'sync' })
const referenceVoiceId = ref<SpotterVoiceId>(voiceForLanguage('if_sara', labLanguage.value))
const referenceCatalog = ref<TrackVoicePointCatalog>({ tracks: ['Spa'], points: [] })
const referencesBusy = ref(false)
const referencesStatus = ref('')
const referencesError = ref('')
const referencesBatchBusy = ref(false)
const referenceTasks = ref<Record<string, { state: RowState; message: string }>>({})
const STALE_STORAGE = 'rc.voiceLab.stale.v1'
function readStale() {
  try {
    const keys = JSON.parse(localStorage.getItem(STALE_STORAGE) || '[]')
    if (Array.isArray(keys)) return new Set<string>(keys.filter(k => typeof k === 'string'))
  } catch { /* local storage unavailable */ }
  return new Set<string>()
}
const referencesWithStaleAudio = ref(readStale())
watch(referencesWithStaleAudio, keys => {
  try { localStorage.setItem(STALE_STORAGE, JSON.stringify([...keys])) } catch { /* keep in memory */ }
}, { flush: 'sync' })
const availableReferenceGames = computed(() => [...new Set(['acc', selectedReferenceGame.value, ...referenceCatalog.value.points.map(point => point.game_id ?? 'acc')])])
const availableReferenceVariants = computed(() => [...new Set([null, ...referenceCatalog.value.points
  .filter(point => (point.game_id ?? 'acc') === selectedReferenceGame.value)
  .map(point => point.track_variant ?? null)])])
function matchesReferenceScope(point: TrackVoicePoint) {
  return (point.game_id ?? 'acc') === selectedReferenceGame.value
    && (point.track_variant ?? null) === selectedReferenceVariant.value
}

// Owner 14/12 (PIP-801): every ACC track can get references from the map, also one never driven (ACC's track names).
const ACC_TRACKS = ['barcelona', 'brands_hatch', 'cota', 'donington', 'hungaroring', 'imola', 'indianapolis', 'kyalami',
  'laguna_seca', 'misano', 'monza', 'mount_panorama', 'nurburgring', 'nurburgring_24h', 'oulton_park', 'paul_ricard',
  'red_bull_ring', 'silverstone', 'snetterton', 'Spa', 'suzuka', 'valencia', 'watkins_glen', 'zandvoort', 'zolder']
const availableReferenceTracks = computed(() => {
  const acc = selectedReferenceGame.value === 'acc' && selectedReferenceVariant.value === null
  const legacy = acc ? referenceCatalog.value.tracks : []
  const named = [...legacy, ...referenceCatalog.value.points.filter(matchesReferenceScope).map(point => point.track)]
  const known = new Set(named.map(t => t.toLowerCase()))
  return [...new Set([...named, ...(acc ? ACC_TRACKS.filter(t => !known.has(t.toLowerCase())) : [])])].sort((a, b) => a.localeCompare(b))
})

const referenceRows = computed(() => referenceCatalog.value.points
  .filter(point => matchesReferenceScope(point) && point.track === selectedReferenceTrack.value && point.type === 'braking_reference')
  // owner 14/12: in lap order, as numbered on the map
  .sort((a, b) => (a.normalized_car_position ?? 0) - (b.normalized_car_position ?? 0))
  .map((point, index) => ({
    ...point,
    label: point.label?.trim() || `Riferimento ${index + 1}`,
    text: point.text ?? `Riferimento ${index + 1}`,
    speed: normalizeTrackVoiceSpeed(point.speed),
    audio_voice: referenceVoiceId.value,
    audio_path: referenceAudioPath(point, referenceVoiceId.value),
    timing_offset_sec: clampReferenceTimingOffset(point.timing_offset_sec),
  }))
)

function referenceAudioPath(entry: TrackVoicePoint, voice: SpotterVoiceId = referenceVoiceId.value) {
  return resolveTrackVoiceReferenceAudioPath(entry, voice)
}

function referenceRowState(entry: TrackVoicePoint): RowState {
  return referenceTasks.value[pointScopedId(entry)]?.state ?? 'idle'
}

function referenceRowBusy(entry: TrackVoicePoint): boolean {
  const s = referenceRowState(entry)
  return s === 'saving' || s === 'generating'
}

// PIP-667: "audio to update" is per language: editing the Italian text never marks the English WAVs current.
function staleKey(entryId: string, language = labLanguage.value) {
  return `${language}:${entryId}`
}

function markReferenceAudioStale(entryId: string, both = false) {
  const keys = both ? [staleKey(entryId, 'it'), staleKey(entryId, 'en')] : [staleKey(entryId)]
  referencesWithStaleAudio.value = new Set([...referencesWithStaleAudio.value, ...keys])
}

function markReferenceAudioCurrent(entryId: string, language = labLanguage.value) {
  const next = new Set(referencesWithStaleAudio.value)
  next.delete(staleKey(entryId, language))
  referencesWithStaleAudio.value = next
}

function referenceNeedsAudioUpdate(entry: TrackVoicePoint): boolean {
  if (entry.enabled === false) return false
  if (referencesWithStaleAudio.value.has(staleKey(pointScopedId(entry)))) return true
  const paths = collectReferenceAudioPaths(rawReferencePoint(pointScopedId(entry)) ?? entry)
  return labVoiceIds.value.some(voice => !paths[voice])
}

const referencesNeedingAudioUpdate = computed(() => referenceRows.value.filter(referenceNeedsAudioUpdate))

const updateHint = computed(() => {
  const count = referencesNeedingAudioUpdate.value.length
  if (!count) return 'Tutti i riferimenti attivi hanno audio aggiornato'
  return count === 1 ? 'Aggiorna l’audio di un riferimento' : `Aggiorna l’audio di ${count} riferimenti`
})
const generateReferencesLabel = computed(() => {
  const count = referencesNeedingAudioUpdate.value.length
  if (!count) return 'Audio aggiornato'
  return `Aggiorna audio (${count})`
})

function patchReferenceRow(entry: TrackVoicePoint, patch: Partial<TrackVoicePoint>) {
  referenceCatalog.value = {
    ...referenceCatalog.value,
    points: referenceCatalog.value.points.map(point =>
      pointScopedId(point) === pointScopedId(entry) ? { ...point, ...patch } : point
    ),
  }
  if (referenceTasks.value[pointScopedId(entry)]?.state === 'done') {
    referenceTasks.value[pointScopedId(entry)] = { state: 'idle', message: 'Da salvare' }
  }
}

function referenceWavName(entry: TrackVoicePoint, voice: SpotterVoiceId) {
  return `${entry.id}-${voice}.wav`
}

// Auto-save (PIP-215): senza bottone Salva ogni modifica persiste da sola,
// con debounce per non scrivere a ogni tasto nel textarea.
const REFERENCE_AUTOSAVE_DEBOUNCE_MS = 600
const referenceAutoSaveTimers: Record<string, ReturnType<typeof setTimeout>> = {}
// PIP-801 (Astra/Sol 14/12): the rows with a text not saved yet - typed, or whose save failed. Cleared only by a save
// that wrote the latest text; a Ricarica keeps these rows as they are on screen.
const unsavedReferences = new Set<string>()
const REFERENCE_RETRY_MS = 5000

function scheduleReferenceAutoSave(entryId: string, delayMs = REFERENCE_AUTOSAVE_DEBOUNCE_MS) {
  if (!voiceLabMounted) return        // (Astra 14/12: a closed lab never retries - a newer lab owns the texts)
  unsavedReferences.add(entryId)
  if (referenceAutoSaveTimers[entryId]) clearTimeout(referenceAutoSaveTimers[entryId])
  referenceAutoSaveTimers[entryId] = setTimeout(() => {
    delete referenceAutoSaveTimers[entryId]
    const current = latestReferenceRow(entryId)
    if (current) void saveReference(current).then((ok) => { if (!ok) scheduleReferenceAutoSave(entryId, REFERENCE_RETRY_MS) })
  }, delayMs)
}

function flushReferenceAutoSaves(): Promise<boolean[]> {
  const saves: Promise<boolean>[] = []
  for (const entryId of Object.keys(referenceAutoSaveTimers)) {
    clearTimeout(referenceAutoSaveTimers[entryId]!)
    delete referenceAutoSaveTimers[entryId]
    const current = latestReferenceRow(entryId)
    // (Astra 14/12: a save that failed is tried again and stays protected - a later Ricarica never drops it)
    if (current) saves.push(saveReference(current).then((ok) => { if (!ok) scheduleReferenceAutoSave(entryId, REFERENCE_RETRY_MS); return ok }))
  }
  return Promise.all(saves)
}

function handleVoiceLabPageHide() {
  flushReferenceAutoSaves()
}
function updateReferenceText(entry: TrackVoicePoint, event: Event) {
  const value = (event.target as HTMLTextAreaElement).value
  patchReferenceRow(entry, isEnglishLab.value ? { text_en: value } : { text: value })
  markReferenceAudioStale(pointScopedId(entry))
  scheduleReferenceAutoSave(pointScopedId(entry))
}

function updateReferenceSpeed(entry: TrackVoicePoint, event: Event) {
  const speed = Number((event.target as HTMLInputElement).value)
  patchReferenceRow(entry, { speed: normalizeTrackVoiceSpeed(speed) })
  markReferenceAudioStale(pointScopedId(entry), true)
  scheduleReferenceAutoSave(pointScopedId(entry))
}

const clampReferenceTimingOffset = clampTimingOffsetSec
function updateReferenceTimingOffset(entry: TrackVoicePoint, seconds: number) {
  patchReferenceRow(entry, { timing_offset_sec: clampReferenceTimingOffset(seconds) })
  scheduleReferenceAutoSave(pointScopedId(entry))
}


function toggleReferenceEnabled(entry: TrackVoicePoint) {
  patchReferenceRow(entry, { enabled: entry.enabled === false })
  scheduleReferenceAutoSave(pointScopedId(entry))
}

function setReferenceVoice(voice: SpotterVoiceId) {
  if (!labVoiceIds.value.includes(voice)) return
  referenceVoiceId.value = voice
  referencesStatus.value = ''
}

function syncReferenceVoiceFromTrack() {
  const voices = referenceCatalog.value.points
    .filter(point => matchesReferenceScope(point) && point.track === selectedReferenceTrack.value && point.type === 'braking_reference')
    .map(point => point.audio_voice)
    .filter((voice): voice is SpotterVoiceId => Boolean(voice && labVoiceIds.value.includes(voice as SpotterVoiceId)))
  const uniqueVoices = Array.from(new Set(voices))
  if (uniqueVoices.length === 1) referenceVoiceId.value = uniqueVoices[0]!
}

// ─── Riferimenti sulla mappa (PIP-801, owner 14/12) ─────────────────────────
const selectedReferenceId = ref<string | null>(null)
const mapReferences = computed(() => referenceRows.value.map(entry => ({ id: pointScopedId(entry), muted: entry.enabled === false, position: entry.normalized_car_position ?? 0 })))

const selectedReference = computed(() => referenceRows.value.find(row => pointScopedId(row) === selectedReferenceId.value))
const selectedNumber = computed(() => selectedReference.value ? referenceRows.value.indexOf(selectedReference.value) + 1 : 0)
const deleteDialog = ref<HTMLDialogElement | null>(null)
const listEl = ref<HTMLElement | null>(null)
const backToList = ref<HTMLButtonElement | null>(null)
const trackSelect = ref<HTMLSelectElement | null>(null)
async function returnToList(index = referenceRows.value.findIndex(p => pointScopedId(p) === selectedReferenceId.value)) {
  selectedReferenceId.value = null
  await nextTick()
  if (!voiceLabMounted || selectedReferenceId.value) return
  const rows = listEl.value?.querySelectorAll('button')
  if (rows?.length) rows[Math.min(Math.max(index, 0), rows.length - 1)]?.focus()
  else trackSelect.value?.focus()
}
function selectReference(id: string) {
  selectedReferenceId.value = id
  void nextTick(() => backToList.value?.focus())
}
function askRemoval() {
  const dialog = deleteDialog.value
  if (!dialog) return
  if (dialog.showModal) dialog.showModal()
  else dialog.setAttribute('open', '')
  dialog.querySelector('button')?.focus()
}
function cancelRemoval() {
  const dialog = deleteDialog.value
  if (dialog?.close) dialog.close()
  else dialog?.removeAttribute('open')
}

let addingReference = false
async function addReferenceAt(position: number) {
  if (addingReference || referencesBusy.value) return                 // (Codex 14/12: a double click creates one point)
  addingReference = true
  const before = new Set(referenceCatalog.value.points.map(pointScopedId))
  // (Astra 14/12: the track clicked, even if another one is chosen while the texts are being saved)
  const scope = { track: selectedReferenceTrack.value, game_id: selectedReferenceGame.value, track_variant: selectedReferenceVariant.value }
  try {
    await flushReferenceAutoSaves()           // (Codex 14/12: a text typed a moment ago is saved before the reload)
    await voiceLabRuntime.writeVoicePoints({ points: [], create: [{ ...scope, normalized_car_position: position }] })
    publishTrackVoiceReferencesChanged()
    // (Sol 14/12: only the new point joins the list - the rows on screen, with any text being typed, stay as they are)
    const fresh = await voiceLabRuntime.readVoicePoints<TrackVoicePointCatalog>()
    // (Sol 14/12: a "Ricarica" may have brought it in meanwhile - never twice)
    const present = new Set(referenceCatalog.value.points.map(pointScopedId))
    const added = fresh.points.filter(point => !before.has(pointScopedId(point)) && !present.has(pointScopedId(point)))
    referenceCatalog.value = { ...referenceCatalog.value, tracks: fresh.tracks, points: [...referenceCatalog.value.points, ...added] }
    const made = referenceRows.value.find(entry => !before.has(pointScopedId(entry)))
    if (made) selectReference(pointScopedId(made))
  } catch (error) {
    referencesError.value = `Riferimento non creato: ${(error as Error | null)?.message || 'errore'}`
  } finally {
    addingReference = false
  }
}

// the last lap position known to be on disk, per reference (Astra 14/12: two failed moves in a row go back to it)
const savedReferencePositions = new Map<string, number>()
// (Sol 14/12: only the answer to the LATEST move of a point touches the dot - an older answer arriving late never does)
const latestReferenceMove = new Map<string, number>()
const savedReferenceTicket = new Map<string, number>()   // (Astra 14/12: the newest save that answered, per point)
const pendingReferenceMoves = new Set<Promise<unknown>>()  // (Sol 14/12: a Ricarica waits for them before reading)
async function moveReference(id: string, position: number) {
  const entry = referenceRows.value.find(row => pointScopedId(row) === id)
  if (!entry) return
  const ticket = (latestReferenceMove.get(id) ?? 0) + 1
  latestReferenceMove.set(id, ticket)
  const latest = () => latestReferenceMove.get(id) === ticket
  if (!savedReferencePositions.has(id)) savedReferencePositions.set(id, entry.normalized_car_position ?? 0)
  patchReferenceRow(entry, { normalized_car_position: position })
  // Only the point of the lap is written (Sol 14/12: never the whole row - a text typed meanwhile stays the user's)
  const write = voiceLabRuntime.writeVoicePoints({ points: [{ id: entry.id, game_id: entry.game_id, track_variant: entry.track_variant,
    track: entry.track, normalized_car_position: position }] })
  pendingReferenceMoves.add(write)
  try {
    await write
    if (ticket > (savedReferenceTicket.get(id) ?? 0)) { savedReferencePositions.set(id, position); savedReferenceTicket.set(id, ticket) }
    if (latest() && rawReferencePoint(id)?.normalized_car_position !== position) patchReferenceRow(entry, { normalized_car_position: position })
    publishTrackVoiceReferencesChanged()
  } catch (error) {
    // (Sol 14/12: not saved - the dot goes back where the reference still is)
    if (latest()) patchReferenceRow(entry, { normalized_car_position: savedReferencePositions.get(id) ?? entry.normalized_car_position })
    referencesError.value = `Riferimento non spostato: ${(error as Error | null)?.message || 'errore'}`
  } finally {
    pendingReferenceMoves.delete(write)
  }
}


async function removeReference(entry: TrackVoicePoint) {
  const index = referenceRows.value.findIndex(p => pointScopedId(p) === pointScopedId(entry))
  const key = pointScopedId(entry)
  if (referencesBusy.value || referencesBatchBusy.value || addingReference || referenceRowBusy(entry)) return
  clearTimeout(referenceAutoSaveTimers[key])
  delete referenceAutoSaveTimers[key]
  referencesBusy.value = true
  referencesError.value = ''
  try {
    await Promise.allSettled([...pendingReferenceMoves])
    const { id, track, game_id, track_variant } = entry
    await voiceLabRuntime.writeVoicePoints({ points: [], remove: { id, track, game_id, track_variant } })
    unsavedReferences.delete(key)
    markReferenceAudioCurrent(key, 'it')
    markReferenceAudioCurrent(key, 'en')
    referenceCatalog.value.points = referenceCatalog.value.points.filter(p => pointScopedId(p) !== key || p.track !== track)
    if (selectedReferenceId.value === key) void returnToList(index)
    publishTrackVoiceReferencesChanged()
    referencesStatus.value = 'Punto eliminato.'
  } catch (error) {
    if (unsavedReferences.has(key)) scheduleReferenceAutoSave(key)
    referencesError.value = `Eliminazione fallita: ${(error as Error | null)?.message || 'errore'}`
  } finally {
    cancelRemoval()
    referencesBusy.value = false
  }
}

function changeReferenceTrack() {
  selectedReferenceId.value = null
  syncReferenceVoiceFromTrack()
  referencesStatus.value = ''
  referencesError.value = ''
}

function changeReferenceScope() {
  if (selectedReferenceGame.value === 'acc') selectedReferenceVariant.value = null
  if (!availableReferenceVariants.value.includes(selectedReferenceVariant.value)) selectedReferenceVariant.value = null
  if (!availableReferenceTracks.value.includes(selectedReferenceTrack.value)) selectedReferenceTrack.value = availableReferenceTracks.value[0] ?? ''
  changeReferenceTrack()
}

async function loadReferences() {
  referencesBusy.value = true
  referencesError.value = ''
  // (Astra/Sol 14/12: "Ricarica" never drops a text - saved first; a save that failed stops the reload)
  await Promise.allSettled([...pendingReferenceMoves])
  const saved = await flushReferenceAutoSaves()
  if (saved.includes(false)) {
    referencesError.value = 'Un testo non è stato salvato: ricarica annullata per non perderlo.'
    referencesBusy.value = false
    return
  }
  referencesStatus.value = 'Carico riferimenti...'
  try {
    const fresh = await voiceLabRuntime.readVoicePoints<TrackVoicePointCatalog>()
    // a row typed in while reading keeps what is on screen (its own autosave is scheduled)
    const typing = new Set([...Object.keys(referenceAutoSaveTimers), ...unsavedReferences])
    const onScreen = new Map(referenceCatalog.value.points.map(point => [pointScopedId(point), point]))
    referenceCatalog.value = { ...fresh, points: fresh.points.map(point => typing.has(pointScopedId(point)) ? onScreen.get(pointScopedId(point)) ?? point : point) }
    savedReferencePositions.clear()      // what was just read is what is on disk
    savedReferenceTicket.clear()
    if (!availableReferenceTracks.value.includes(selectedReferenceTrack.value)) {
      selectedReferenceTrack.value = availableReferenceTracks.value[0] ?? ''
    }
    syncReferenceVoiceFromTrack()
    referencesStatus.value = ''
  } catch (error: any) {
    referencesError.value = `Riferimenti non caricati: ${error?.data?.statusMessage || error?.message || 'errore'}`
  } finally {
    referencesBusy.value = false
  }
}

function rawReferencePoint(id: string) {
  return referenceCatalog.value.points.find(point => pointScopedId(point) === id)
}

function withReferenceAudioPath(entry: TrackVoicePoint, voice: SpotterVoiceId, path: string): TrackVoicePoint {
  // PIP-223: base audio dal punto grezzo del catalogo, cosi' la modifica di
  // una voce non perde i WAV dell'altra (la riga computata riflette solo la
  // voce selezionata).
  const raw = rawReferencePoint(pointScopedId(entry)) ?? entry
  const audioPaths = { ...collectReferenceAudioPaths(raw), ...(entry.audio_paths || {}) }
  if (path) audioPaths[voice] = path
  else delete audioPaths[voice]
  return { ...entry, audio_paths: audioPaths, audio_path: path, audio_voice: voice }
}

async function saveReference(entry: TrackVoicePoint, voice: SpotterVoiceId = referenceVoiceId.value): Promise<boolean> {
  // PIP-223: il salvataggio parte dal punto grezzo + campi editati; i WAV
  // esistenti (legacy o multi-voce) non vengono mai persi ne' riassegnati.
  const raw = rawReferencePoint(pointScopedId(entry)) ?? entry
  const normalizedEntry = {
    ...buildReferenceSaveEntry(raw, entry, voice),
    enabled: entry.enabled !== false,
    timing_offset_sec: clampReferenceTimingOffset(entry.timing_offset_sec),
  }
  referenceTasks.value[pointScopedId(entry)] = { state: 'saving', message: 'Salvo...' }
  // PIP-801 (Astra 14/12): text, voice and timing only - the point of the lap is the map's (moveReference); a save in
  // flight never puts an old position back, in memory or on disk
  const { normalized_car_position: _position, ...withoutPosition } = normalizedEntry
  try {
    await voiceLabRuntime.writeVoicePoints({ points: [withoutPosition] })
    publishTrackVoiceReferencesChanged()
    // (Sol 14/12: what the user changed while this save was in flight stays - its own autosave is already scheduled)
    const now = latestReferenceRow(pointScopedId(entry))
    const edited = (['text', 'text_en', 'label', 'speed', 'timing_offset_sec', 'enabled'] as const)
      .filter(key => now && now[key] !== entry[key])
    const settled: Record<string, unknown> = { ...withoutPosition }
    for (const key of edited) delete settled[key]
    patchReferenceRow(entry, settled as Partial<TrackVoicePoint>)
    referenceTasks.value[pointScopedId(entry)] = edited.length ? { state: 'idle', message: 'Da salvare' } : { state: 'done', message: 'Salvato' }
    if (!edited.length) unsavedReferences.delete(pointScopedId(entry))
    return true
  } catch (error: any) {
    referenceTasks.value[pointScopedId(entry)] = { state: 'error', message: error?.data?.statusMessage || error?.message || 'errore' }
    return false
  }
}

/**
 * Anteprima TTS (PIP-215): sintetizza sempre il testo del box con la velocita'
 * impostata, mai il WAV salvato — cosi' si sente la modifica prima di generare.
 */
const previewPhase = ref<'idle' | 'pending' | 'playing'>('idle')
const listenError = ref('')
let previewGeneration = 0
let player: HTMLAudioElement | null = null
function stopReference() {
  previewGeneration++
  previewPhase.value = 'idle'
  listenError.value = ''
  if (!player) return
  player.onended = player.onerror = null
  player.pause()
  URL.revokeObjectURL(player.src)
  player = null
}
watch([selectedReferenceId, referenceVoiceId, voiceLabSection, selectedReferenceTrack, selectedReferenceGame,
  selectedReferenceVariant, () => selectedReference.value?.enabled, labLanguage], stopReference, { flush: 'sync' })
async function playReference(entry: TrackVoicePoint) {
  if (previewPhase.value !== 'idle') return stopReference()
  if (entry.enabled === false || serverState.value !== 'online') return
  const generation = ++previewGeneration
  listenError.value = ''
  previewPhase.value = 'pending'
  const failed = () => {
    if (generation !== previewGeneration) return
    stopReference()
    listenError.value = 'Anteprima non disponibile. Riprova.'
  }
  try {
    const blob = await synthesize(referenceText(entry).trim(), referenceVoiceId.value, entry.speed ?? 1.15)
    if (generation !== previewGeneration) return
    const audio = new Audio()
    player = audio
    audio.onerror = failed
    audio.onended = () => { if (generation === previewGeneration) stopReference() }
    audio.src = URL.createObjectURL(blob)
    await audio.play()
    if (generation === previewGeneration) previewPhase.value = 'playing'
  } catch { failed() }
}

let scopeRevision = 0
watch([selectedReferenceGame, selectedReferenceVariant, selectedReferenceTrack, voiceLabSection], () => {
  scopeRevision++
  referencesStatus.value = ''
}, { flush: 'sync' })
async function generateReference(entry: TrackVoicePoint, voice: SpotterVoiceId, revision: number) {
  const valid = () => voiceLabMounted && revision === scopeRevision
  if (serverState.value !== 'online') return false
  // The text of the voice's language: an English voice never reads the Italian text.
  const text = ((voiceEntry(voice).language === 'en' ? entry.text_en : entry.text) ?? '').trim()
  if (entry.enabled === false || !text) {
    const skippedEntry = withReferenceAudioPath({ ...entry, text: entry.text ?? '', enabled: entry.enabled !== false }, voice, '')
    patchReferenceRow(entry, skippedEntry)
    if (!await saveReference(skippedEntry, voice)) return false
    referenceTasks.value[pointScopedId(entry)] = { state: 'done', message: entry.enabled === false ? 'Disattivato' : 'Vuoto' }
    return true
  }
  referenceTasks.value[pointScopedId(entry)] = { state: 'generating', message: `Genero ${voice}...` }
  kokoroLifecycle.beginWork()
  try {
    const blob = await synthesize(text, voice, entry.speed ?? 1.15)
    const dataBase64 = await blobToBase64(blob)
    if (!valid() || !latestReferenceRow(pointScopedId(entry))) return false
    const response = await voiceLabRuntime.saveReferenceWav({
      gameId: entry.game_id ?? 'acc',
      trackVariant: entry.track_variant ?? null,
      track: entry.track,
      filename: referenceWavName(entry, voice),
      dataBase64,
    })
    // Built from the row as it is now, not from the copy taken before synthesis: an edit made meanwhile
    // (for example the other language's text) is kept (Codex review PIP-667).
    const latest = latestReferenceRow(pointScopedId(entry))
    if (!valid() || !latest) return false
    const savedEntry = withReferenceAudioPath({ ...latest, enabled: true }, voice, response.path)
    patchReferenceRow(entry, savedEntry)
    if (!await saveReference(savedEntry, voice) || !valid()) return false
    referenceTasks.value[pointScopedId(entry)] = { state: 'done', message: `WAV ${voiceName(voice)} aggiornato` }
    pushToast(`${entry.label || text}: WAV ${voiceName(voice)} generato`, 'success')
    return true
  } catch (error: unknown) {
    if (!valid()) return false
    referenceTasks.value[pointScopedId(entry)] = { state: 'error', message: error instanceof Error ? error.message : 'errore' }
    pushToast('Generazione riferimento fallita', 'error')
    return false
  } finally {
    if (!valid() && referenceTasks.value[pointScopedId(entry)]?.state === 'generating') delete referenceTasks.value[pointScopedId(entry)]
    kokoroLifecycle.endWork()
    handleKokoroWorkSettled()
  }
}

function latestReferenceRow(id: string) {
  return rawReferencePoint(id)
}

async function resetAllReferenceTimingOffsets() {
  if (referencesBatchBusy.value || !referenceRows.value.length) return
  const confirmed = window.confirm(
    `Riportare tutti i ${referenceRows.value.length} riferimenti di ${selectedReferenceTrack.value} a “Sul punto”? `
    + 'Vale per tutte le voci. I testi non cambiano.',
  )
  if (!confirmed) return
  referencesBatchBusy.value = true
  referencesError.value = ''
  let ok = 0
  try {
    for (const row of referenceRows.value) {
      const current = latestReferenceRow(pointScopedId(row)) || row
      const resetEntry = { ...current, timing_offset_sec: 0 }
      patchReferenceRow(current, { timing_offset_sec: 0 })
      if (await saveReference(resetEntry)) ok += 1
    }
    referencesStatus.value = `Timing ripristinato su ${ok}/${referenceRows.value.length} riferimenti.`
    if (ok === referenceRows.value.length) pushToast(`Timing riferimenti ${selectedReferenceTrack.value}: reset a 0s`, 'success')
  } finally {
    referencesBatchBusy.value = false
  }
}

async function generateAllReferences() {
  if (serverState.value !== 'online' || referencesBatchBusy.value || !referencesNeedingAudioUpdate.value.length) return
  referencesBatchBusy.value = true
  referencesError.value = ''
  let ok = 0
  const revision = scopeRevision
  const rowsToGenerate = [...referencesNeedingAudioUpdate.value]
  // Language and voices fixed at the start: switching language during the batch cannot mix them.
  const language = labLanguage.value
  const voices = [...labVoiceIds.value]
  const names = labVoiceNames.value
  const total = rowsToGenerate.length * voices.length
  try {
    for (let i = 0; i < rowsToGenerate.length; i += 1) {
      const rowId = pointScopedId(rowsToGenerate[i]!)
      markReferenceAudioStale(rowId)
      let rowOk = 0
      for (const voice of voices) {
        const current = latestReferenceRow(rowId)
        if (!voiceLabMounted || revision !== scopeRevision || !current) return
        referencesStatus.value = `Genero riferimenti ${ok + 1}/${total}...`
        if (await generateReference(current, voice, revision)) {
          ok += 1
          rowOk += 1
        }
        if (!voiceLabMounted || revision !== scopeRevision) return
      }
      const latest = latestReferenceRow(rowId)
      const original = rowsToGenerate[i]!
      const key = language === 'en' ? 'text_en' : 'text'
      if (rowOk === voices.length && latest && latest[key] === original[key]
          && normalizeTrackVoiceSpeed(latest.speed) === original.speed) markReferenceAudioCurrent(rowId, language)
    }
    referencesStatus.value = `Generate ${ok}/${total} tracce ${names} per ${selectedReferenceTrack.value}.`
    if (ok === total) pushToast(`Riferimenti ${selectedReferenceTrack.value}: WAV ${names} generati`, 'success')
    else pushToast(`Generate ${ok}/${total}: controlla le righe in errore`, 'error')
  } finally {
    if (voiceLabMounted && revision !== scopeRevision) referencesStatus.value = 'Aggiornamento interrotto per cambio di contesto.'
    referencesBatchBusy.value = false
  }
}
let lapTimeCatalogRequest = 0
async function loadLapTimeCatalog() {
  clampLapTimeRange()
  lapTimeCatalogBusy.value = true
  lapTimeCatalogError.value = ''
  lapTimeCatalogStatus.value = 'Carico libreria tempi...'
  try {
    const query = new URLSearchParams({
      voice: lapTimeVoiceId.value,
      fromTenths: String(lapTimeFromTenths.value),
      toTenths: String(lapTimeToTenths.value),
    })
    const request = ++lapTimeCatalogRequest
    const data = await $fetch<{ entries: LapTimeCatalogRow[] }>(`/api/dev/lap-time-voice-catalog?${query.toString()}`)
    // A late answer for another voice or range never replaces the current one (Codex review PIP-667).
    if (request !== lapTimeCatalogRequest) return
    lapTimeRows.value = data.entries
    lapTimeCatalogStatus.value = `${lapTimeGeneratedCount.value}/${lapTimeRows.value.length} WAV pronti nella vista.`
  } catch (error: any) {
    lapTimeCatalogError.value = `Libreria tempi non caricata: ${error?.data?.statusMessage || error?.message || 'errore'}`
    lapTimeRows.value = []
  } finally {
    lapTimeCatalogBusy.value = false
    handleKokoroWorkSettled()
  }
}

async function playLapTimeEntry(entry: LapTimeCatalogRow | LapTimeVoiceEntry) {
  if (isSpeaking.value) return
  const needsSynthesis = !('exists' in entry) || !entry.exists
  if (needsSynthesis && serverState.value !== 'online') {
    lapTimeCatalogError.value = 'Per ascoltare una traccia mancante serve il motore vocale online.'
    return
  }
  isSpeaking.value = true
  kokoroLifecycle.beginWork()
  lapTimeCatalogError.value = ''
  const label = `${lapTimeClockLabel(entry.tenths)} - ${voiceName(lapTimeVoiceId.value)}`
  try {
    if ('exists' in entry && entry.exists) {
      await playAudioSource(`${entry.path}?t=${Date.now()}`, label)
    } else {
      // The text always matches the voice speaking it, whatever row is shown.
      const voiced = buildLapTimeVoiceEntry(entry.tenths, lapTimeVoiceId.value, lapTimeSpeed.value)
      await playBlob(await synthesize(voiced.text, voiced.voice, lapTimeSpeed.value), label)
    }
  } catch (error: any) {
    lapTimeCatalogError.value = `Ascolto tempo non riuscito: ${error?.message || 'errore'}`
  } finally {
    isSpeaking.value = false
    kokoroLifecycle.endWork()
    handleKokoroWorkSettled()
  }
}

async function generateLapTimeRange(fromTenths: number, toTenths: number, force = true) {
  if (serverState.value !== 'online' || lapTimeCatalogBusy.value) return
  const count = toTenths - fromTenths + 1
  if (count > LAP_TIME_BATCH_LIMIT) {
    lapTimeCatalogError.value = `Batch troppo grande: massimo ${LAP_TIME_BATCH_LIMIT} tracce per richiesta.`
    return
  }
  lapTimeCatalogBusy.value = true
  kokoroLifecycle.beginWork()
  lapTimeCatalogError.value = ''
  lapTimeCatalogStatus.value = `Genero ${count} tracce tempo...`
  try {
    await $fetch('/api/dev/lap-time-voice-generate', {
      method: 'POST',
      body: {
        voice: lapTimeVoiceId.value,
        fromTenths,
        toTenths,
        speed: lapTimeSpeed.value,
        force,
      },
    })
    lapTimeCatalogStatus.value = `Generate ${count} tracce tempo.`
    pushToast(`Tempi giro rigenerati (${count})`, 'success')
    await loadLapTimeCatalog()
  } catch (error: any) {
    lapTimeCatalogError.value = `Generazione tempi fallita: ${error?.data?.statusMessage || error?.message || 'errore'}`
    pushToast('Generazione tempi giro fallita', 'error')
  } finally {
    lapTimeCatalogBusy.value = false
    kokoroLifecycle.endWork()
    handleKokoroWorkSettled()
  }
}

async function generateLapTimeEntry(entry: LapTimeCatalogRow) {
  lapTimeGeneratingKey.value = entry.key
  try {
    await generateLapTimeRange(entry.tenths, entry.tenths, true)
  } finally {
    lapTimeGeneratingKey.value = ''
  }
}

async function generateVisibleLapTimes() {
  clampLapTimeRange()
  await generateLapTimeRange(lapTimeFromTenths.value, lapTimeToTenths.value, true)
}

// ─── Derivati copione ─────────────────────────────────────────────────────────
const trainingTabs = computed(() => trainingOverlayOrder.map(id => ({
  id,
  label: trainingOverlayCatalog[id].label,
})))

const selectedTraining = computed(() => trainingOverlayCatalog[selectedTrainingId.value])

/** Step in ordine di esecuzione, uniti alle frasi del copione. */
const stepRows = computed(() => {
  if (!script.value) return []
  const mode = selectedTraining.value.modes[selectedModeId.value]
  return mode.steps.map((step, index) => {
    const entry = script.value!.steps.find(s =>
      s.trainingId === selectedTrainingId.value && s.modeId === selectedModeId.value && s.stepId === step.id)
    return { step, index, entry }
  })
})

const scenarioRows = computed(() => script.value?.scenarios ?? [])

const visibleEntries = computed(() => stepRows.value
  .map(row => row.entry)
  .filter((entry): entry is VoiceScriptStep => Boolean(entry)))

const pendingVisibleEntries = computed(() =>
  visibleEntries.value.filter(entry => pendingRegenKeys.value.includes(rowKey(entry)))
)

const mainSaveLabel = computed(() => {
  if (batchBusy.value) return 'Rigenero modifiche...'
  if (pendingVisibleEntries.value.length > 0) return `Salva e rigenera modifiche (${pendingVisibleEntries.value.length})`
  if (scriptDirty.value) return 'Salva copione'
  return 'Tutto salvato'
})

const mainSaveDisabled = computed(() => {
  if (batchBusy.value) return true
  if (pendingVisibleEntries.value.length > 0) return serverState.value !== 'online'
  return !scriptDirty.value
})

function stepWavName(entry: VoiceScriptStep, voice: string) {
  return `step-${entry.trainingId}-${entry.modeId}-${entry.stepId}-${voice}.wav`
}

function scenarioWavName(entry: VoiceScriptScenario, voice: string) {
  return `${entry.id}-${voice}.wav`
}

// Per language (PIP-667): a phrase edited in Italian is "to regenerate" only for Sara/Nicola.
function rowKey(entry: VoiceScriptStep | VoiceScriptScenario, language: VoiceLanguage = labLanguage.value) {
  const id = 'stepId' in entry ? `${entry.trainingId}/${entry.modeId}/${entry.stepId}` : `scenario/${entry.id}`
  return `${language}:${id}`
}

function markPendingRegen(entry: VoiceScriptStep | VoiceScriptScenario) {
  const key = rowKey(entry)
  if (!pendingRegenKeys.value.includes(key)) pendingRegenKeys.value = [...pendingRegenKeys.value, key]
  if (rowTasks.value[key]?.state === 'done') rowTasks.value[key] = { state: 'idle', message: 'Da rigenerare' }
}

function clearPendingRegen(entry: VoiceScriptStep | VoiceScriptScenario, language: VoiceLanguage = labLanguage.value) {
  const key = rowKey(entry, language)
  pendingRegenKeys.value = pendingRegenKeys.value.filter(k => k !== key)
}

function markDirty(entry?: VoiceScriptStep | VoiceScriptScenario) {
  scriptDirty.value = true
  batchStatus.value = ''
  if (entry) markPendingRegen(entry)
}

// ─── Server Kokoro: stato + autostart ────────────────────────────────────────
async function probeServer(): Promise<'ready' | 'warming' | 'error' | 'offline'> {
  try {
    const data = await voiceLabRuntime.kokoroReady() as { state: 'online' | 'starting' | 'offline' | 'error'; message?: string; voices?: ServerVoice[] }
    serverMessage.value = data.message || serverMessage.value
    if (data.state === 'online') {
      const voices = Array.isArray(data.voices) ? data.voices : []
      serverVoices.value = voices.filter((v: ServerVoice) => VOICE_IDS.includes(v.id as SpotterVoiceId))
      return serverVoices.value.length > 0 ? 'ready' : 'error'
    }
    serverVoices.value = []
    if (data.state === 'starting') return 'warming'
    return data.state
  } catch {
    serverVoices.value = []
    return 'offline'
  }
}

async function ensureKokoro() {
  serverState.value = 'checking'
  serverMessage.value = 'Controllo motore vocale...'
  const initialProbe = await probeServer()
  if (!voiceLabMounted) return
  if (initialProbe === 'ready') {
    serverState.value = 'online'
    serverMessage.value = `${labVoiceNames.value} pronte su ${TTS_SERVER}: sintesi verificata.`
    return
  }
  if (initialProbe === 'warming') {
    serverState.value = 'starting'
    startBootTimer()
  }

  // Autostart (PIP-100): il dev server lancia Kokoro come processo figlio.
  if (initialProbe !== 'warming') {
    serverState.value = 'starting'
    serverMessage.value = 'Avvio il motore vocale e lo preparo con una prova di voce…'
    startBootTimer()
    try {
      const startResult = await voiceLabRuntime.kokoroStart() as { status?: string; message?: string }
      if (startResult?.status === 'error') throw new Error(startResult.message || 'Avvio del motore vocale non riuscito')
    } catch (error: any) {
      stopBootTimer()
      serverState.value = 'error'
      serverMessage.value = `Avvio automatico fallito: ${error?.data?.statusMessage || error?.message || 'errore'}. Dettagli in kokoro_tts_err.log.`
      return
    }
  }

  if (!voiceLabMounted) return
  const deadline = Date.now() + KOKORO_BOOT_MAX_MS
  const poll = async () => {
    const probe = await probeServer()
    if (!voiceLabMounted) return
    if (probe === 'ready') {
      stopBootTimer()
      serverState.value = 'online'
      serverMessage.value = `${labVoiceNames.value} pronte su ${TTS_SERVER}: sintesi verificata.`
      return
    }
    if (probe === 'error') {
      stopBootTimer()
      serverState.value = 'error'
      return
    }
    if (Date.now() > deadline) {
      stopBootTimer()
      serverState.value = 'offline'
      serverMessage.value = 'Il motore vocale non si è avviato in tempo. Dettagli in kokoro_tts_err.log.'
      return
    }
    bootPollHandle = setTimeout(poll, KOKORO_BOOT_POLL_MS)
  }
  bootPollHandle = setTimeout(poll, KOKORO_BOOT_POLL_MS)
}

function handleKokoroWorkSettled() {
  if (!voiceLabMounted) {
    kokoroLifecycle.scheduleShutdown('work-complete')
  }
}

// ─── Copione: carica / salva ──────────────────────────────────────────────────
async function loadScript() {
  if (!hasFullVoiceLabAccess.value) return
  try {
    script.value = await $fetch<VoiceScript>('/api/dev/voice-script')
    scriptDirty.value = false
    scriptStatus.value = ''
  } catch (error: any) {
    scriptStatus.value = `Caricamento copione fallito: ${error?.message || 'errore'}`
  }
}

async function saveScript() {
  if (!hasFullVoiceLabAccess.value || !script.value) return
  scriptStatus.value = 'Salvataggio...'
  try {
    await $fetch('/api/dev/voice-script', { method: 'POST', body: script.value })
    scriptDirty.value = false
    scriptStatus.value = 'Copione salvato.'
  } catch (error: any) {
    scriptStatus.value = `Salvataggio fallito: ${error?.data?.statusMessage || error?.message || 'errore'}`
  }
}

// ─── Sintesi: ascolto e rigenerazione ────────────────────────────────────────
function kokoroSpeakUrl(text: string, voice: string, speed: number) {
  return voiceLabRuntime.kokoroSpeakUrl(text, voice, speed)
}

async function synthesize(text: string, voice: string, speed: number): Promise<Blob> {
  return await voiceLabRuntime.synthesize(text, voice, speed)
}

// ─── Coach (PIP-259): frasi del coach adattivo ───────────────────────────────
// Le chiavi sono un contratto col motore (PIP-255/256): da UI si modificano i
// testi (minimo 3 parole, regola Kokoro/PIP-257), mai l'elenco delle chiavi.
interface CoachLabPhrase { key: string; text: string; textEn?: string; speed?: number; enabled?: boolean }
interface CoachLabScript { defaultSpeed?: number; voices?: string[]; phrases: CoachLabPhrase[]; [extra: string]: unknown }

const COACH_MIN_WORDS = 3
const coachScript = ref<CoachLabScript | null>(null)
const coachError = ref('')
const coachStatus = ref('')
const coachDirty = ref(false)
const coachRowTasks = ref<Record<string, { state: 'saving' | 'generating' | 'done' | 'error'; message: string }>>({})
const coachBatchBusy = ref(false)
const coachAudioBust = ref(0)
const coachVoiceId = ref<SpotterVoiceId>(voiceForLanguage('if_sara', labLanguage.value))
// Switching language keeps the same kind of voice (woman/man) in every tab of the Voice Lab.
watch(labLanguage, (language) => {
  previewVoiceId.value = voiceForLanguage(previewVoiceId.value, language)
  referenceVoiceId.value = voiceForLanguage(referenceVoiceId.value, language)
  coachVoiceId.value = voiceForLanguage(coachVoiceId.value, language)
  lapTimeVoiceId.value = voiceForLanguage(lapTimeVoiceId.value, language)
  if (lapTimeRows.value.length) void loadLapTimeCatalog()
})
let coachAudioEl: HTMLAudioElement | null = null

function coachWordCount(text: string): number {
  return String(text ?? '').replace(/,/g, ' ').split(/\s+/).filter(Boolean).length
}

function playCoachWav(key: string, voice: string) {
  if (coachAudioEl) coachAudioEl.pause()
  const bust = coachAudioBust.value ? `?v=${coachAudioBust.value}` : ''
  coachAudioEl = new Audio(`/voice/coach/${key}-${voice}.wav${bust}`)
  void coachAudioEl.play().catch(() => {
    coachStatus.value = `WAV non trovato per ${key} (${voice}): rigenera la frase.`
  })
}

async function loadCoachScript() {
  coachError.value = ''
  try {
    coachScript.value = await $fetch<CoachLabScript>('/api/dev/coach-voice-script')
    coachDirty.value = false
  } catch {
    coachScript.value = null
    coachError.value = 'Scheda disponibile solo in sviluppo: in release le frasi si modificano in coachVoiceScript.json e si rigenerano con lo script dedicato (PIP-257).'
  }
}

async function saveAndRegenerateCoachPhrase(phrase: CoachLabPhrase, options: { toast?: boolean, language?: VoiceLanguage } = {}) {
  if (serverState.value !== 'online' || !coachScript.value) return false
  const shouldToast = options.toast ?? true
  // Voices and text of the Voice Lab language only (PIP-667): the other language's WAVs stay as they are.
  const language = options.language ?? labLanguage.value
  const voices = voicesForLanguage(language).map(voice => voice.id)
  const text = labText(phrase, language).trim()
  const words = coachWordCount(text)
  if (words < COACH_MIN_WORDS) {
    coachRowTasks.value[phrase.key] = { state: 'error', message: `${words} parole: minimo ${COACH_MIN_WORDS} (regola del motore vocale)` }
    return false
  }
  kokoroLifecycle.beginWork()
  try {
    coachRowTasks.value[phrase.key] = { state: 'saving', message: 'Salvo copione coach...' }
    await $fetch('/api/dev/coach-voice-script', { method: 'POST', body: coachScript.value })
    coachDirty.value = false
    const speed = phrase.speed ?? coachScript.value.defaultSpeed ?? 1.15
    for (const voice of voices) {
      coachRowTasks.value[phrase.key] = { state: 'generating', message: `Rigenero ${voiceName(voice)}...` }
      const blob = await synthesize(text, voice, speed)
      await $fetch('/api/dev/coach-voice-wav', {
        method: 'POST',
        body: { filename: `${phrase.key}-${voice}.wav`, dataBase64: await blobToBase64(blob) },
      })
    }
    coachAudioBust.value = Date.now()
    coachRowTasks.value[phrase.key] = { state: 'done', message: 'WAV aggiornato ✓' }
    if (shouldToast) pushToast(`${phrase.key}: WAV rigenerato ✓`, 'success')
    handleKokoroWorkSettled()
    kokoroLifecycle.endWork()
    return true
  } catch (error: any) {
    const msg = error?.data?.statusMessage || error?.message || 'sintesi fallita'
    coachRowTasks.value[phrase.key] = { state: 'error', message: `Errore: ${msg}` }
    if (shouldToast) pushToast(`${phrase.key}: rigenerazione fallita`, 'error')
    handleKokoroWorkSettled()
    kokoroLifecycle.endWork()
    return false
  }
}

function updateCoachPhraseSpeed(phrase: CoachLabPhrase, event: Event) {
  const value = Number((event.target as HTMLSelectElement).value)
  if (Number.isFinite(value)) phrase.speed = value
  coachDirty.value = true
}

/** Attiva/disattiva la frase in pista: salvataggio immediato (come i
 * Riferimenti). Se disattivata, il runtime ripiega sul riferimento standard
 * (pre-curva) o tace (esito). */
async function toggleCoachPhraseEnabled(phrase: CoachLabPhrase) {
  phrase.enabled = phrase.enabled === false
  coachDirty.value = true
  try {
    await $fetch('/api/dev/coach-voice-script', { method: 'POST', body: coachScript.value })
    coachDirty.value = false
    coachStatus.value = `${phrase.key}: ${phrase.enabled === false ? 'non usata in pista' : 'attiva in pista'}.`
  } catch (error: any) {
    coachStatus.value = `Salvataggio fallito: ${error?.data?.statusMessage || error?.message || 'errore'}`
  }
}

async function regenerateAllCoachPhrases() {
  if (serverState.value !== 'online' || coachBatchBusy.value || !coachScript.value) return
  coachBatchBusy.value = true
  let ok = 0
  const phrases = coachScript.value.phrases
  const language = labLanguage.value
  try {
    for (let i = 0; i < phrases.length; i++) {
      coachStatus.value = `Rigenerazione frasi coach: ${i + 1}/${phrases.length}`
      if (await saveAndRegenerateCoachPhrase(phrases[i]!, { toast: false, language })) ok += 1
    }
    coachStatus.value = `${ok}/${phrases.length} frasi rigenerate`
    pushToast(
      ok === phrases.length ? `Frasi coach rigenerate ✓ (${ok})` : `Rigenerate ${ok}/${phrases.length}: controlla le righe in errore`,
      ok === phrases.length ? 'success' : 'error',
    )
  } finally {
    coachBatchBusy.value = false
    handleKokoroWorkSettled()
  }
}

watch(voiceLabSection, (section) => {
  if (section === 'coach' && !coachScript.value && !coachError.value) void loadCoachScript()
}, { immediate: true })

function revokePreviewAudio() {
  if (previewAudioObjectUrl.value) {
    URL.revokeObjectURL(previewAudioObjectUrl.value)
    previewAudioObjectUrl.value = ''
  }
  previewAudioUrl.value = ''
}

async function playBlob(blob: Blob, label: string) {
  const audioUrl = URL.createObjectURL(blob)
  await playAudioSource(audioUrl, label, true)
}

async function playAudioSource(sourceUrl: string, label: string, isObjectUrl = false) {
  if (activeServerAudio.value) {
    activeServerAudio.value.pause()
    activeServerAudio.value.currentTime = 0
  }

  revokePreviewAudio()
  if (isObjectUrl) previewAudioObjectUrl.value = sourceUrl
  previewAudioError.value = ''
  previewAudioLabel.value = label
  previewAudioStatus.value = 'Audio pronto. Provo a riprodurlo...'
  previewAudioUrl.value = sourceUrl
  await nextTick()

  const audio = previewAudioEl.value
  if (!audio) {
    previewAudioStatus.value = 'Audio pronto nel player.'
    previewAudioError.value = 'Player non inizializzato: usa il controllo audio appena compare.'
    return
  }

  activeServerAudio.value = audio

  try {
    audio.currentTime = 0
    audio.load()
    audio.onended = () => {
      previewAudioStatus.value = 'Audio completato.'
    }
    audio.onerror = () => {
      const code = audio.error?.code ? ` codice ${audio.error.code}` : ''
      previewAudioStatus.value = 'Audio non riproducibile.'
      previewAudioError.value = `Il player non riesce a leggere questa sorgente audio${code}.`
    }
    await audio.play()
    const duration = Number.isFinite(audio.duration) ? ` (${audio.duration.toFixed(1)}s)` : ''
    previewAudioStatus.value = `Riproduzione in corso${duration}.`
  } catch (error: any) {
    if (error?.name === 'NotAllowedError') {
      previewAudioStatus.value = 'Audio pronto nel player. Premi Play se il browser non lo avvia automaticamente.'
      previewAudioError.value = ''
      return
    }
    previewAudioStatus.value = 'Audio pronto nel player.'
    previewAudioError.value = `Riproduzione automatica non riuscita: ${error?.message || 'errore'}. Il motore vocale ha generato l'audio: prova il player manuale.`
  }
}

async function playText(text: string, speed: number, label = 'Anteprima', voice = previewVoiceId.value) {
  if (serverState.value !== 'online' || isSpeaking.value || !text.trim()) return
  isSpeaking.value = true
  kokoroLifecycle.beginWork()
  statusMessage.value = ''
  previewAudioError.value = ''
  previewAudioLabel.value = label
  previewAudioStatus.value = 'Genero anteprima...'
  try {
    await playBlob(await synthesize(text.trim(), voice, speed), label)
  } catch (error: any) {
    previewAudioStatus.value = ''
    previewAudioError.value = `Sintesi non riuscita: ${error?.message || 'errore'}`
    statusMessage.value = previewAudioError.value
  } finally {
    isSpeaking.value = false
    kokoroLifecycle.endWork()
    handleKokoroWorkSettled()
  }
}

async function playEntry(entry: VoiceScriptStep | VoiceScriptScenario) {
  const label = 'stepId' in entry
    ? `${entry.trainingId} / ${entry.modeId} / ${entry.stepId} - ${voiceName(previewVoiceId.value)}`
    : `${entry.id} - ${voiceName(previewVoiceId.value)}`
  await playText(labText(entry), entry.speed ?? script.value?.defaultSpeed ?? 1.15, label)
}

async function playCustom() {
  await playText(customText.value, speechSpeed.value, `Prova libera - ${voiceName(previewVoiceId.value)}`)
}


function stopVoice() {
  if (activeServerAudio.value) {
    activeServerAudio.value.onended = null
    activeServerAudio.value.pause()
    activeServerAudio.value.currentTime = 0
    activeServerAudio.value = null
  }
  if (previewAudioEl.value) {
    previewAudioEl.value.pause()
    previewAudioEl.value.currentTime = 0
  }
  previewAudioStatus.value = previewAudioUrl.value ? 'Audio fermato. Puoi riascoltarlo dal player.' : ''
  isSpeaking.value = false
}

async function blobToBase64(blob: Blob): Promise<string> {
  const buf = await blob.arrayBuffer()
  let binary = ''
  const bytes = new Uint8Array(buf)
  for (let i = 0; i < bytes.length; i += 0x8000) {
    binary += String.fromCharCode(...bytes.subarray(i, i + 0x8000))
  }
  return btoa(binary)
}

/**
 * Azione unica (PIP-138): salva il copione se serve, poi rigenera i WAV
 * (entrambe le voci) della frase. Niente più ordine "salva → rigenera" a mano.
 */
async function saveAndRegenerate(
  entry: VoiceScriptStep | VoiceScriptScenario,
  options: { toast?: boolean, language?: VoiceLanguage } = {}
): Promise<boolean> {
  if (!hasFullVoiceLabAccess.value || serverState.value !== 'online') return false
  const shouldToast = options.toast ?? true
  // A batch passes the language it started with: switching language mid-batch cannot mix them (Codex review).
  const language = options.language ?? labLanguage.value
  const key = rowKey(entry, language)
  const label = 'stepId' in entry ? entry.stepId : entry.id
  const voices = voicesForLanguage(language).map(voice => voice.id)
  const text = labText(entry, language).trim()
  if (!text) {
    rowTasks.value[key] = { state: 'error', message: 'Testo vuoto in questa lingua' }
    return false
  }
  kokoroLifecycle.beginWork()
  try {
    if (scriptDirty.value) {
      rowTasks.value[key] = { state: 'saving', message: 'Salvo copione...' }
      await $fetch('/api/dev/voice-script', { method: 'POST', body: script.value })
      scriptDirty.value = false
      scriptStatus.value = ''
    }
    const speed = entry.speed ?? script.value?.defaultSpeed ?? 1.15
    for (const voice of voices) {
      rowTasks.value[key] = { state: 'generating', message: `Rigenero ${voiceName(voice)}...` }
      const filename = 'stepId' in entry ? stepWavName(entry, voice) : scenarioWavName(entry, voice)
      const blob = await synthesize(text, voice, speed)
      await $fetch('/api/dev/voice-wav', {
        method: 'POST',
        body: { filename, dataBase64: await blobToBase64(blob) },
      })
    }
    rowTasks.value[key] = { state: 'done', message: 'WAV aggiornato ✓' }
    clearPendingRegen(entry, language)
    if (shouldToast) pushToast(`${label}: WAV rigenerato ✓`, 'success')
    handleKokoroWorkSettled()
    kokoroLifecycle.endWork()
    return true
  } catch (error: any) {
    const msg = error?.data?.statusMessage || error?.message || 'sintesi fallita'
    rowTasks.value[key] = { state: 'error', message: `Errore: ${msg}` }
    if (shouldToast) pushToast(`${label}: rigenerazione fallita`, 'error')
    handleKokoroWorkSettled()
    kokoroLifecycle.endWork()
    return false
  }
}

async function saveAndRegeneratePendingVisible() {
  if (serverState.value !== 'online' || batchBusy.value) return
  const entries = pendingVisibleEntries.value
  if (!entries.length) return
  const language = labLanguage.value

  batchBusy.value = true
  batchStatus.value = `Rigenerazione modifiche: 0/${entries.length}`
  let ok = 0
  try {
    for (let i = 0; i < entries.length; i++) {
      batchStatus.value = `Rigenerazione modifiche: ${i + 1}/${entries.length}`
      if (await saveAndRegenerate(entries[i]!, { toast: false, language })) ok += 1
    }
    batchStatus.value = `${ok}/${entries.length} rigenerate`
    if (ok === entries.length) pushToast(`Modifiche sezione rigenerate ✓ (${ok})`, 'success')
    else pushToast(`Rigenerate ${ok}/${entries.length}: controlla le righe in errore`, 'error')
  } finally {
    batchBusy.value = false
    handleKokoroWorkSettled()
  }
}

async function saveMainChanges() {
  if (pendingVisibleEntries.value.length > 0) {
    await saveAndRegeneratePendingVisible()
    return
  }
  await saveScript()
}

// Anche l'utente normale genera e ascolta i riferimenti: il motore Kokoro
// del programma locale si avvia per tutti. Le sezioni admin (copione, tempi
// giro) si caricano solo con accesso completo, anche se il ruolo arriva
// dopo il mount (auth async).
let adminDataLoaded = false

async function loadAdminVoiceLabData() {
  adminDataLoaded = true
  await loadScript()
  await loadLapTimeCatalog()
}

// A direct link must also work when the admin role arrives after mount.
watch([hasFullVoiceLabAccess, () => route.query.scenario, () => Boolean(script.value)], async ([admin, scenario, loaded]) => {
  if (!admin || !loaded || scenario !== 'pressureAdjustmentNeeded') return
  voiceLabSection.value = 'script'
  showScenarios.value = true
  await nextTick()
  document.getElementById('voice-scenario-pressureAdjustmentNeeded')?.scrollIntoView({ block: 'center' })
}, { immediate: true, flush: 'post' })

watch(isReferenceOnlyMode, (referenceOnly) => {
  if (referenceOnly) {
    voiceLabSection.value = 'references'
    return
  }
  if (voiceLabMounted && !adminDataLoaded) void loadAdminVoiceLabData()
}, { immediate: true })

onMounted(async () => {
  voiceLabMounted = true
  window.addEventListener('pagehide', handleVoiceLabPageHide)
  kokoroLifecycle.enterVoiceLab()
  await nextTick()
  if (hasFullVoiceLabAccess.value) {
    await Promise.all([ensureKokoro(), loadAdminVoiceLabData(), loadReferences()])
    return
  }
  await Promise.all([ensureKokoro(), loadReferences()])
})

onBeforeUnmount(() => {
  stopReference()
  voiceLabMounted = false
  window.removeEventListener('pagehide', handleVoiceLabPageHide)
  void flushReferenceAutoSaves()       // the last save; a failure is not retried once the lab is closed
  for (const entryId of Object.keys(referenceAutoSaveTimers)) { clearTimeout(referenceAutoSaveTimers[entryId]!); delete referenceAutoSaveTimers[entryId] }
  kokoroLifecycle.leaveVoiceLab()
  stopVoice()
  revokePreviewAudio()
  stopBootTimer()
  if (bootPollHandle) clearTimeout(bootPollHandle)
  for (const timer of toastTimers) clearTimeout(timer)
})
</script>

<template>
  <LayoutPageContainer>
    <section class="voice-lab">
      <Teleport :to="pageNav || 'body'" :disabled="!pageNav">
        <nav class="lab-nav" aria-label="Voice Lab">
          <button type="button" aria-label="Torna allo spotter" @click="navigateTo('/spotter')"><ArrowLeft :size="18" /></button>
          <h1>Voice Lab</h1>
          <div class="lab-engine" :data-state="serverState" data-testid="voice-lab-server-card">
            <strong role="status" :title="serverState === 'starting' ? bootElapsed + ' s' : undefined">{{ serverState === 'online' ? 'Motore vocale online' : serverState === 'offline' ? 'Motore vocale offline' : serverState === 'error' ? 'Errore motore vocale' : 'Avvio motore vocale…' }}</strong>
            <template v-if="serverState === 'offline' || serverState === 'error'">
              <small id="lab-engine-error">{{ serverMessage }}</small>
              <button type="button" aria-describedby="lab-engine-error" :title="serverMessage" @click="ensureKokoro">Riprova avvio</button>
            </template>
          </div>
        </nav>
      </Teleport>

      <nav v-if="hasFullVoiceLabAccess" class="lab-section-tabs" aria-label="Voice Lab sezioni">
        <button type="button" :class="{ 'is-active': voiceLabSection === 'script' }" @click="voiceLabSection = 'script'">Copione</button>
        <button type="button" :class="{ 'is-active': voiceLabSection === 'references' }" @click="voiceLabSection = 'references'">Riferimenti</button>
        <button type="button" :class="{ 'is-active': voiceLabSection === 'coach' }" @click="voiceLabSection = 'coach'">Coach</button>
        <button v-if="chatterboxDevEnabled" type="button" :class="{ 'is-active': voiceLabSection === 'chatterbox' }" @click="voiceLabSection = 'chatterbox'">Chatterbox</button>
      </nav>

      <section v-if="hasFullVoiceLabAccess && voiceLabSection === 'script'" class="script-editor">
        <div class="editor-toolbar">
          <div class="training-tabs">
            <button
              v-for="tab in trainingTabs"
              :key="tab.id"
              type="button"
              :class="{ 'is-active': selectedTrainingId === tab.id }"
              @click="selectedTrainingId = tab.id"
            >
              {{ tab.label }}
            </button>
          </div>
          <div class="mode-tabs">
            <button type="button" :class="{ 'is-active': selectedModeId === 'short30' }" @click="selectedModeId = 'short30'">30 min</button>
            <button type="button" :class="{ 'is-active': selectedModeId === 'full60' }" @click="selectedModeId = 'full60'">60 min</button>
          </div>
          <div class="voice-toggle">
            <span>Anteprima</span>
            <button v-for="voice in labVoices" :key="voice.id" type="button" :class="{ 'is-active': previewVoiceId === voice.id }" @click="previewVoiceId = voice.id">{{ voice.label }}</button>
          </div>
          <button type="button" class="primary save-btn" :disabled="mainSaveDisabled" @click="saveMainChanges">
            {{ mainSaveLabel }}
          </button>
        </div>
        <p v-if="scriptStatus" class="status-message">{{ scriptStatus }}</p>
        <p v-if="batchStatus" class="status-message status-message--compact">{{ batchStatus }}</p>

        <section v-if="previewAudioStatus || previewAudioError || previewAudioUrl" class="audio-preview">
          <div>
            <span class="voice-kicker">Ultima anteprima</span>
            <strong>{{ previewAudioLabel || 'Nessuna anteprima' }}</strong>
            <p v-if="previewAudioStatus">{{ previewAudioStatus }}</p>
            <p v-if="previewAudioError" class="audio-preview__error">{{ previewAudioError }}</p>
          </div>
          <audio
            v-if="previewAudioUrl"
            ref="previewAudioEl"
            controls
            :src="previewAudioUrl"
            @play="previewAudioStatus = 'Riproduzione in corso.'"
            @ended="previewAudioStatus = 'Audio completato.'"
          />
        </section>

        <div v-if="!script" class="empty-state">Carico il copione...</div>

        <div v-else class="phrase-rows">
          <article v-for="row in stepRows" :key="row.step.id" class="phrase-row">
            <header>
              <span class="step-order">{{ row.index + 1 }}</span>
              <strong>{{ row.step.title }}</strong>
              <small>{{ row.step.durationMinutes }} min</small>
            </header>
            <template v-if="row.entry">
              <textarea :value="labText(row.entry)" rows="2" maxlength="280" @input="setLabText(row.entry, ($event.target as HTMLTextAreaElement).value); markDirty(row.entry)" />
              <footer>
                <label>
                  Velocità
                  <input v-model.number="row.entry.speed" type="number" min="0.8" max="1.5" step="0.02" :placeholder="String(script.defaultSpeed)" @input="markDirty(row.entry)">
                </label>
                <span class="row-status" :class="`row-status--${rowState(row.entry)}`">{{ rowTasks[rowKey(row.entry)]?.message || '' }}</span>
                <button type="button" :disabled="serverState !== 'online' || isSpeaking" @click="playEntry(row.entry)">Ascolta</button>
                <button type="button" class="primary" :disabled="serverState !== 'online' || rowBusy(row.entry)" @click="saveAndRegenerate(row.entry)">
                  {{ rowBusy(row.entry) ? '…' : 'Salva e rigenera' }}
                </button>
              </footer>
            </template>
            <p v-else class="missing-entry">Frase mancante nel copione per questo step (aggiungerla in voiceScript.json).</p>
          </article>

          <button type="button" class="scenario-title" @click="showScenarios = !showScenarios">
            {{ showScenarios ? '▾' : '▸' }} Frasi di scenario (tutti gli allenamenti) · {{ scenarioRows.length }}
          </button>
          <template v-if="showScenarios">
            <article v-for="entry in scenarioRows" :id="`voice-scenario-${entry.id}`" :key="entry.id" class="phrase-row phrase-row--scenario">
              <header>
                <strong>{{ entry.id === 'pressureAdjustmentNeeded' ? 'Correzioni pressioni pronte' : entry.id }}</strong>
              </header>
              <p v-if="entry.id === 'pressureAdjustmentNeeded'">Copione standard per tutti: salva e rigenera {{ labVoiceNames }}. La modifica sarà distribuita con la successiva pubblicazione.</p>
              <textarea :value="labText(entry)" rows="2" maxlength="280" @input="setLabText(entry, ($event.target as HTMLTextAreaElement).value); markDirty(entry)" />
              <footer>
                <label>
                  Velocità
                  <input v-model.number="entry.speed" type="number" min="0.8" max="1.5" step="0.02" @input="markDirty(entry)">
                </label>
                <span class="row-status" :class="`row-status--${rowState(entry)}`">{{ rowTasks[rowKey(entry)]?.message || '' }}</span>
                <button type="button" :disabled="serverState !== 'online' || isSpeaking" @click="playEntry(entry)">Ascolta</button>
                <button type="button" class="primary" :disabled="serverState !== 'online' || rowBusy(entry)" @click="saveAndRegenerate(entry)">
                  {{ rowBusy(entry) ? '…' : 'Salva e rigenera' }}
                </button>
              </footer>
            </article>
          </template>
        </div>
      </section>

      <ChatterboxVoiceLabPanel v-else-if="hasFullVoiceLabAccess && chatterboxDevEnabled && voiceLabSection === 'chatterbox'" />

      <section v-else-if="voiceLabSection === 'references'" class="reference-editor track-editor" data-testid="voice-reference-editor">
        <div class="panel-head reference-panel-head">

          <div class="reference-track-select" :class="{ standard: consultedGame === 'acc' }">
            <div class="reference-filters">
              <label v-if="consultedGame !== 'acc'">
                Gioco
                <select v-model="selectedReferenceGame" aria-label="Gioco riferimenti" @change="changeReferenceScope">
                  <option v-for="game in availableReferenceGames" :key="game" :value="game">{{ game.toUpperCase() }}</option>
                </select>
              </label>
              <label v-if="consultedGame !== 'acc'">
                Variante
                <select v-model="selectedReferenceVariant" aria-label="Variante riferimenti" @change="changeReferenceScope">
                  <option v-for="variant in availableReferenceVariants" :key="variant ?? 'default'" :value="variant">{{ variant ?? 'Standard' }}</option>
                </select>
              </label>
              <label>
                Pista
                <select ref="trackSelect" v-model="selectedReferenceTrack" aria-label="Pista riferimenti" @change="changeReferenceTrack">
                  <option v-for="track in availableReferenceTracks" :key="track" :value="track">{{ track }}</option>
                </select>
              </label>
            </div>
            <div class="reference-audio">
              <div class="reference-preview">
                <span>Voce di anteprima</span>
                <div v-rc-switch class="rc-switch rc-switch--compact" role="group" aria-label="Voce di anteprima">
                  <button v-for="voice in labVoices" :key="voice.id" type="button" :aria-pressed="referenceVoiceId === voice.id" :disabled="referencesBatchBusy" @click="setReferenceVoice(voice.id)">{{ voice.label }}</button>
                </div>
              </div>

              <div class="reference-global-actions update-group">
                <span role="status" :title="referencesError || referencesStatus" :class="{ failed: referencesError }">{{ referencesError || referencesStatus }}</span>
                <button type="button" class="update" :title="updateHint" :aria-description="updateHint" :disabled="serverState !== 'online' || referencesBusy || referencesBatchBusy || !referencesNeedingAudioUpdate.length" @click="generateAllReferences">
                  {{ referencesBatchBusy ? 'Genero...' : generateReferencesLabel }}
                </button>
              </div>
            </div>
          </div>
        </div>


        <!-- owner 14/12 (PIP-801): the map on the left (stays in view), the references on the right, as approved -->
        <div class="reference-layout">
        <VoiceReferenceMapPanel class="reference-layout__map" :track="selectedReferenceTrack" :game="selectedReferenceGame"
          :variant="selectedReferenceVariant" :references="mapReferences" :selected-id="selectedReferenceId"
          @select="selectReference" @add="addReferenceAt" @move="moveReference" />
        <div class="reference-layout__list">

        <div v-if="!referenceRows.length && referencesBusy" class="empty-state" aria-busy="true" />
        <div v-else-if="!referenceRows.length" class="empty-state">Nessun riferimento per {{ selectedReferenceTrack }}: clicca sulla pista per aggiungerne uno.</div>
        <div v-else-if="!selectedReference" ref="listEl" class="point-list">
          <button v-for="(row, i) of referenceRows" :key="pointScopedId(row)" type="button" :class="{ muted: row.enabled === false }" :title="(row.enabled === false ? 'Disattivo in pista · ' : '') + (referenceText(row) || row.label || '')" :aria-description="row.enabled === false ? 'Disattivo in pista' : undefined" @click="selectReference(pointScopedId(row))">
            <b>{{ i+1 }}</b><span>{{ referenceText(row) || row.label }}</span>
          </button>
        </div>
        <article v-else class="reference-row point" :key="pointScopedId(selectedReference)">
          <div class="point-nav">
            <button type="button" ref="backToList" @click="returnToList()"><ArrowLeft :size="17" /> Tutti i punti</button>
            <span>{{ selectedReference.enabled === false ? 'Disattivo' : 'Attivo in pista' }}</span>
            <RacingSwitch class="reference-availability" label="Usa in pista" :model-value="selectedReference.enabled !== false"
              :disabled="referencesBatchBusy || referenceRowBusy(selectedReference)" @update:model-value="toggleReferenceEnabled(selectedReference)" />
          </div>
          <div class="point-name">
            <b>{{ selectedNumber }}</b> Frase
            <button type="button" class="remove-point" :disabled="referencesBusy || referencesBatchBusy || referenceRowBusy(selectedReference)" @click="askRemoval"><Trash2 :size="16" /> Elimina</button>
          </div>
          <textarea :value="referenceText(selectedReference)" aria-label="Frase" rows="2" maxlength="280" :disabled="referencesBatchBusy" @input="updateReferenceText(selectedReference, $event)" />
          <small v-if="referenceText(selectedReference).length >= 250">{{ referenceText(selectedReference).length }}/280</small>
          <div class="point-audio">
            <label>Velocità voce
              <select :value="selectedReference.speed" aria-label="Velocità voce" :disabled="referencesBatchBusy" @change="updateReferenceSpeed(selectedReference, $event)">
                <option v-for="speed in TRACK_VOICE_SPEED_OPTIONS" :key="speed" :value="speed">{{ String(speed).replace('.', ',') }}×</option>
              </select>
            </label>
            <button type="button" class="reference-listen rc-btn rc-btn--primary" :disabled="previewPhase === 'idle' && (selectedReference.enabled === false || !referenceText(selectedReference).trim() || serverState !== 'online')" @click="playReference(selectedReference)"
              :aria-label="previewPhase === 'pending' ? 'Annulla preparazione' : undefined">
              <i v-if="previewPhase === 'playing'" aria-hidden="true"><i /><i /><i /></i>
              <template v-if="previewPhase === 'idle'">
                <svg aria-hidden="true" width="9" height="9" viewBox="0 0 9 9"><path fill="currentColor" d="M0 0 9 4.5 0 9Z" /></svg>
                Ascolta
              </template>
              <template v-else>{{ previewPhase === 'playing' ? 'Ferma' : 'Preparazione…' }}</template>
            </button>
          </div>
          <div class="listen-error" role="alert">{{ listenError }}</div>
          <ReferenceTiming :seconds="selectedReference.timing_offset_sec" @change="updateReferenceTimingOffset(selectedReference, $event)" />
          <small v-if="referenceRowState(selectedReference) === 'error'" role="alert">{{ referenceTasks[pointScopedId(selectedReference)]?.message }}</small>
          <dialog ref="deleteDialog" aria-labelledby="remove-title">
            <h2 id="remove-title">Eliminare il punto {{ selectedNumber }}?</h2>
            <p>{{ referenceText(selectedReference) || selectedReference.label }}</p>
            <strong>L’azione è definitiva.</strong>
            <div>
              <button autofocus type="button" @click="cancelRemoval">Annulla</button>
              <button type="button" class="danger" :disabled="referencesBusy || referencesBatchBusy || referenceRowBusy(selectedReference)" @click="removeReference(selectedReference)">Elimina</button>
            </div>
          </dialog>
        </article>
        </div>
        </div>
        <details class="reference-global-actions">
          <summary>Altre azioni</summary>
          <button type="button" class="secondary" :disabled="referencesBusy || referencesBatchBusy" @click="loadReferences">Ricarica</button>
          <button type="button" class="secondary" :disabled="referencesBusy || referencesBatchBusy || !referenceRows.length" @click="resetAllReferenceTimingOffsets">Azzera anticipi/ritardi</button>
        </details>
      </section>

      <section v-else-if="voiceLabSection === 'coach'" class="reference-editor coach-editor" data-testid="coach-voice-editor">
        <div class="panel-head reference-panel-head">
          <div>
            <span class="voice-kicker">Coach adattivo</span>
            <h2>Coach</h2>
            <p>
              Le chiavi sono un contratto col motore: si modificano i testi
              (minimo {{ COACH_MIN_WORDS }} parole, regola del motore vocale), non l'elenco.
              "Salva + Rigenera" produce {{ labVoiceNames }}.
            </p>
          </div>
          <div class="play-actions">
            <button v-for="voice in labVoices" :key="voice.id" type="button" :class="{ 'is-active': coachVoiceId === voice.id }" :aria-pressed="coachVoiceId === voice.id" :disabled="coachBatchBusy" @click="coachVoiceId = voice.id">{{ voice.label }}</button>
          </div>
        </div>

        <div class="reference-global-bar">
          <p class="reference-editor-note">
            <strong>{{ coachScript?.phrases.length ?? 0 }} frasi</strong>
            <span>Testo condiviso tra {{ labVoiceNames }} · rigenera dopo ogni modifica</span>
          </p>
          <div class="reference-global-actions">
            <button type="button" class="secondary" :disabled="coachBatchBusy" @click="loadCoachScript">Ricarica</button>
            <button type="button" class="primary" :disabled="coachBatchBusy || serverState !== 'online' || !coachScript" @click="regenerateAllCoachPhrases">
              {{ coachBatchBusy ? 'Genero...' : `Rigenera tutte (${labVoiceNames})` }}
            </button>
          </div>
        </div>

        <p v-if="coachStatus" class="status-message status-message--compact">{{ coachStatus }}</p>
        <p v-if="coachError" class="status-message status-message--compact">{{ coachError }}</p>

        <div v-if="!coachScript" class="empty-state">Copione coach non disponibile.</div>
        <div v-else class="reference-rows">
          <article v-for="(phrase, index) in coachScript.phrases" :key="phrase.key" class="reference-row">
            <header>
              <span class="step-order">{{ index + 1 }}</span>
              <div>
                <strong>{{ phrase.key }}</strong>
                <small>{{ phrase.enabled === false ? 'non usata in pista' : 'attiva in pista' }}</small>
              </div>
              <span class="lap-time-state" :class="{ 'is-ready': coachWordCount(labText(phrase)) >= COACH_MIN_WORDS }">
                {{ coachWordCount(labText(phrase)) < COACH_MIN_WORDS
                  ? `${coachWordCount(labText(phrase))} parole — minimo ${COACH_MIN_WORDS}`
                  : `${coachWordCount(labText(phrase))} parole` }}
              </span>
            </header>
            <label class="reference-copy-field">
              <span>Frase pronunciata</span>
              <textarea :value="labText(phrase)" :aria-label="`Testo ${phrase.key}`" rows="2" maxlength="280" @input="setLabText(phrase, ($event.target as HTMLTextAreaElement).value); coachDirty = true" />
            </label>
            <footer>
              <label class="reference-setting">
                Velocità voce
                <span class="reference-speed-control">
                  <select :value="phrase.speed ?? coachScript.defaultSpeed ?? 1.15" :aria-label="`Velocità voce ${phrase.key}`" @change="updateCoachPhraseSpeed(phrase, $event)">
                    <option v-for="speed in TRACK_VOICE_SPEED_OPTIONS" :key="speed" :value="speed">{{ String(speed).replace('.', ',') }}×</option>
                  </select>
                </span>
              </label>

              <button type="button" class="reference-availability" role="switch" :aria-checked="phrase.enabled !== false" :class="{ 'is-active': phrase.enabled !== false }" :disabled="coachBatchBusy" @click="toggleCoachPhraseEnabled(phrase)">
                <span class="reference-availability__label">Usa in pista</span>
                <span class="reference-switch" aria-hidden="true"><i /></span>
                <strong>{{ phrase.enabled === false ? 'Non attivo' : 'Attivo' }}</strong>
              </button>

              <button
                type="button"
                class="primary"
                :disabled="serverState !== 'online' || coachBatchBusy || coachWordCount(labText(phrase)) < COACH_MIN_WORDS"
                @click="saveAndRegenerateCoachPhrase(phrase)"
              >Salva + Rigenera</button>
              <span class="row-status">{{ coachRowTasks[phrase.key]?.message || '' }}</span>
              <button type="button" class="reference-listen" :disabled="phrase.enabled === false" @click="playCoachWav(phrase.key, coachVoiceId)"><span aria-hidden="true">▶</span> Ascolta</button>
            </footer>
          </article>
        </div>
      </section>

      <section v-if="hasFullVoiceLabAccess" class="lap-time-library" data-testid="lap-time-library">
        <div class="panel-head reference-panel-head">
          <div>
            <span class="voice-kicker">Tempi giro</span>
            <h2>Libreria audio pre-generata</h2>
            <p>
              Range runtime: {{ lapTimeClockLabel(LAP_TIME_AUDIO_MIN_TENTHS) }} - {{ lapTimeClockLabel(LAP_TIME_AUDIO_MAX_TENTHS) }}.
              Il testo e' read-only: per cambiarne la formula serve una modifica codice.
            </p>
          </div>
          <div class="play-actions">
            <button type="button" class="secondary" :disabled="lapTimeCatalogBusy" @click="loadLapTimeCatalog">Aggiorna</button>
            <button
              type="button"
              class="primary"
              :disabled="serverState !== 'online' || lapTimeCatalogBusy || lapTimeBatchTooLarge"
              @click="generateVisibleLapTimes"
            >
              {{ lapTimeCatalogBusy ? 'Genero...' : 'Rigenera vista' }}
            </button>
          </div>
        </div>

        <div class="lap-time-controls">
          <div class="voice-toggle">
            <span>Voce</span>
            <button v-for="voice in labVoices" :key="voice.id" type="button" :class="{ 'is-active': lapTimeVoiceId === voice.id }" @click="lapTimeVoiceId = voice.id; loadLapTimeCatalog()">{{ voice.label }}</button>
          </div>
          <label>
            Da
            <input v-model.number="lapTimeFromTenths" type="number" :min="LAP_TIME_AUDIO_MIN_TENTHS" :max="LAP_TIME_AUDIO_MAX_TENTHS" step="1" @change="loadLapTimeCatalog">
            <strong>{{ lapTimeClockLabel(lapTimeFromTenths) }}</strong>
          </label>
          <label>
            A
            <input v-model.number="lapTimeToTenths" type="number" :min="LAP_TIME_AUDIO_MIN_TENTHS" :max="LAP_TIME_AUDIO_MAX_TENTHS" step="1" @change="loadLapTimeCatalog">
            <strong>{{ lapTimeClockLabel(lapTimeToTenths) }}</strong>
          </label>
          <label>
            Velocita
            <input v-model.number="lapTimeSpeed" type="range" min="0.8" max="1.5" step="0.02">
            <strong>{{ lapTimeSpeed.toFixed(2) }}x</strong>
          </label>
        </div>

        <div class="lap-time-summary">
          <span>{{ lapTimeGeneratedCount }}/{{ lapTimeRows.length }} WAV pronti</span>
          <span>{{ lapTimeRangeCount }} tracce nella vista</span>
          <span v-if="lapTimeBatchTooLarge" class="lap-time-warning">Batch UI massimo: {{ LAP_TIME_BATCH_LIMIT }}</span>
          <span v-else>Batch UI pronto</span>
        </div>
        <p v-if="lapTimeCatalogStatus" class="status-message status-message--compact">{{ lapTimeCatalogStatus }}</p>
        <p v-if="lapTimeCatalogError" class="status-message status-message--compact">{{ lapTimeCatalogError }}</p>

        <article class="lap-time-preview">
          <div>
            <span class="voice-kicker">Esempio formula</span>
            <strong>{{ lapTimeClockLabel(lapTimePreviewEntry.tenths) }}</strong>
            <p>{{ lapTimePreviewEntry.text }}</p>
          </div>
          <button type="button" :disabled="serverState !== 'online' || isSpeaking" @click="playLapTimeEntry(lapTimePreviewEntry)">Ascolta esempio</button>
        </article>

        <div class="lap-time-rows">
          <article v-for="entry in lapTimeRows" :key="`${entry.key}-${entry.voice}`" class="lap-time-row" :class="{ 'is-missing': !entry.exists }">
            <div>
              <strong>{{ lapTimeClockLabel(entry.tenths) }}</strong>
              <p>{{ entry.text }}</p>
            </div>
            <span class="lap-time-state" :class="{ 'is-ready': entry.exists }">
              {{ entry.exists ? 'WAV pronto' : 'Manca WAV' }}
            </span>
            <div class="play-actions">
              <button type="button" :disabled="isSpeaking || (!entry.exists && serverState !== 'online')" @click="playLapTimeEntry(entry)">Ascolta</button>
              <button
                type="button"
                class="primary"
                :disabled="serverState !== 'online' || lapTimeCatalogBusy"
                @click="generateLapTimeEntry(entry)"
              >
                {{ lapTimeGeneratingKey === entry.key ? '...' : 'Rigenera' }}
              </button>
            </div>
          </article>
        </div>
      </section>

      <section v-if="hasFullVoiceLabAccess" class="playground">
        <div class="playground-head">
          <div>
            <span class="voice-kicker">Prova libera</span>
            <h2>Testo libero con {{ voiceName(previewVoiceId) }}</h2>
          </div>
          <div class="play-actions">
            <button type="button" class="secondary" :disabled="!isSpeaking" @click="stopVoice">Stop</button>
            <button type="button" class="primary" :disabled="serverState !== 'online' || !customText.trim() || isSpeaking" @click="playCustom">
              {{ isSpeaking ? 'In lettura...' : 'Play' }}
            </button>
          </div>
        </div>

        <textarea
          v-model="customText"
          rows="4"
          maxlength="420"
          placeholder="Scrivi una frase da provare..."
        />

        <div class="voice-controls">
          <label>
            Velocità
            <input v-model.number="speechSpeed" type="range" min="0.8" max="1.5" step="0.02">
            <strong>{{ speechSpeed.toFixed(2) }}x</strong>
          </label>
        </div>


        <p v-if="statusMessage" class="status-message">{{ statusMessage }}</p>
      </section>

      <transition-group name="toast" tag="div" class="toast-container">
        <div v-for="t in toasts" :key="t.id" class="toast" :class="`toast--${t.type}`">{{ t.text }}</div>
      </transition-group>
    </section>
  </LayoutPageContainer>
</template>

<style scoped lang="scss">
@use '@/assets/scss/variables' as *;
@use '@/assets/scss/racing-settings' as controls;

.voice-lab {
  display: grid;
  gap: 22px;
}

.voice-hero,
.script-editor,
.reference-editor,
.lap-time-library,
.playground,
.server-card {
  border: 1px solid rgba(255, 255, 255, 0.08);
  background: rgba(255, 255, 255, 0.035);
}

.voice-hero {
  display: grid;
  grid-template-columns: minmax(0, 1fr) minmax(280px, 320px);
  gap: 18px;
  align-items: stretch;
  padding: 24px;
  border-radius: $radius-lg;

  h1 {
    margin: 8px 0 10px;
    color: #fff;
    font-size: 34px;
    line-height: 1;
    letter-spacing: 0;
  }

  p {
    max-width: 820px;
    margin: 0;
    color: rgba(255, 255, 255, 0.68);
    line-height: 1.5;
  }

  code {
    color: #fef3c7;
  }
}

.voice-kicker {
  color: rgba(255, 255, 255, 0.52);
  font-size: 11px;
  font-weight: 900;
  letter-spacing: 0;
  text-transform: uppercase;
}

.server-card {
  display: grid;
  align-content: start;
  gap: 10px;
  padding: 16px;
  border-radius: $radius-md;

  span {
    color: rgba(255, 255, 255, 0.58);
    font-size: 12px;
    font-weight: 900;
    text-transform: uppercase;
  }

  strong {
    color: #fff;
    font-size: 24px;
  }

  p {
    min-height: 0;
    margin: 0;
    color: rgba(255, 255, 255, 0.64);
    font-size: 13px;
    line-height: 1.45;
  }

  button {
    justify-self: start;
  }
}

.server-card--online {
  border-color: rgba($accent-success, 0.42);
}

.server-card--offline {
  border-color: rgba($accent-warning, 0.38);
}

.server-card--checking {
  border-color: rgba(253, 230, 138, 0.4);
}

.server-card__label {
  display: inline-flex;
  align-items: center;
  gap: 8px;
}

.server-card .server-hint {
  min-height: 0;
  color: rgba(255, 255, 255, 0.5);
  font-size: 12px;

  strong {
    font-size: inherit;
    color: rgba(255, 255, 255, 0.85);
  }
}

.server-dot {
  display: inline-block;
  width: 9px;
  height: 9px;
  border-radius: 999px;
  background: rgba(255, 255, 255, 0.4);
}

.server-dot--online { background: $accent-success; }
.server-dot--offline { background: $accent-warning; }

.server-dot--checking,
.server-dot--starting {
  background: #fde68a;
  animation: row-pulse 1s ease-in-out infinite;
}

.script-editor {
  display: grid;
  gap: 16px;
  padding: 20px;
  border-radius: $radius-lg;
}

.lap-time-library {
  display: grid;
  gap: 14px;
  padding: 20px;
  border-radius: $radius-lg;
}

.editor-toolbar {
  display: flex;
  flex-wrap: wrap;
  gap: 8px;
  align-items: center;
}

.training-tabs,
.mode-tabs,
.lab-section-tabs,
.voice-toggle {
  display: inline-flex;
  flex-wrap: wrap;
  gap: 6px;
  align-items: center;

  span {
    color: rgba(255, 255, 255, 0.5);
    font-size: 11px;
    font-weight: 900;
    text-transform: uppercase;
  }

  button.is-active {
    border-color: rgba($racing-orange, 0.72);
    background: rgba($racing-orange, 0.16);
    color: #fff;
  }
}

.save-btn {
  margin-left: auto;
  min-width: 188px;
}

.audio-preview {
  display: grid;
  grid-template-columns: minmax(0, 1fr) minmax(260px, 360px);
  gap: 14px;
  align-items: center;
  padding: 14px;
  border: 1px solid rgba($accent-success, 0.22);
  border-radius: $radius-md;
  background: rgba($accent-success, 0.055);

  strong {
    display: block;
    margin-top: 4px;
    overflow: hidden;
    color: #fff;
    font-size: 14px;
    text-overflow: ellipsis;
    white-space: nowrap;
  }

  p {
    margin: 6px 0 0;
    color: rgba(255, 255, 255, 0.68);
    font-size: 13px;
  }

  audio {
    width: 100%;
    min-width: 0;
  }
}

.audio-preview__error {
  color: #fde68a !important;
}

.reference-editor-note {
  margin: -4px 0 0;
  color: rgba(255, 255, 255, 0.66);
  font-size: 13px;
  line-height: 1.45;
}

.phrase-rows,
.reference-rows {
  display: grid;
  gap: 12px;
}

.scenario-title {
  justify-self: start;
  margin: 14px 0 0;
  padding: 4px 0;
  border: 0;
  background: transparent;
  color: rgba(255, 255, 255, 0.78);
  font-size: 12px;
  font-weight: 900;
  letter-spacing: 0;
  text-align: left;
  text-transform: uppercase;
}

.phrase-row,
.reference-row {
  display: grid;
  gap: 6px;
  padding: 10px 12px;
  border: 1px solid rgba(255, 255, 255, 0.08);
  border-radius: $radius-md;
  background: rgba(0, 0, 0, 0.18);

  header {
    display: flex;
    gap: 10px;
    align-items: center;

    strong {
      color: #fff;
      font-size: 14px;
    }

    small {
      color: rgba(255, 255, 255, 0.5);
    }
  }

  textarea {
    min-height: 44px;
  }

  footer {
    display: flex;
    flex-wrap: wrap;
    gap: 8px;
    align-items: center;

    label {
      display: inline-flex;
      gap: 8px;
      align-items: center;
      color: rgba(255, 255, 255, 0.58);
      font-size: 11px;
      font-weight: 900;
      text-transform: uppercase;
    }

    input,
    select {
      min-height: 32px;
      padding: 0 8px;
      border: 1px solid rgba(255, 255, 255, 0.12);
      border-radius: $radius-sm;
      background: #15151d;
      color: #fff;
    }

    input {
      width: 72px;
    }

    label strong {
      color: #fff;
      font-size: 11px;
      text-transform: none;
      white-space: nowrap;
    }
  }
}

.reference-row {
  .reference-control-divider {
    width: 1px;
    height: 28px;
    background: rgba(255, 255, 255, 0.16);
  }

  header {
    display: grid;
    grid-template-columns: auto minmax(0, 1fr) auto;
    gap: 10px;
    align-items: center;
  }

  small {
    display: block;
    margin-top: 3px;
    color: rgba(255, 255, 255, 0.52);
    font-size: 12px;
  }

  .reference-speed-control {
    display: inline-flex;
    gap: 5px;
    align-items: center;
  }

  .reference-availability {
    gap: 8px;
    padding-right: 8px;

    span {
      color: rgba(255, 255, 255, 0.68);
      font-size: 10px;
      letter-spacing: 0.02em;
      text-transform: uppercase;
    }

    strong {
      min-width: 28px;
      padding: 5px 7px;
      border-radius: 999px;
      background: rgba(255, 255, 255, 0.1);
      color: rgba(255, 255, 255, 0.72);
      font-size: 11px;
    }

    &.is-active strong {
      background: rgba($accent-success, 0.2);
      color: #bbf7d0;
    }
  }
}

.reference-track-select {
  display: flex;
  flex-wrap: wrap;
  gap: 8px;
  justify-content: flex-end;
  align-items: end;

  label {
    display: grid;
    gap: 5px;
    color: rgba(255, 255, 255, 0.62);
    font-size: 11px;
    font-weight: 900;
    text-transform: uppercase;
  }

  select {
    min-height: 36px;
    padding: 0 10px;
    border: 1px solid rgba(255, 255, 255, 0.12);
    border-radius: $radius-sm;
    background: #15151d;
    color: #fff;
  }
}

.phrase-row--scenario {
  border-color: rgba($accent-success, 0.22);
}

.step-order {
  display: inline-grid;
  place-items: center;
  min-width: 24px;
  height: 24px;
  border-radius: 999px;
  background: rgba(255, 255, 255, 0.08);
  color: rgba(255, 255, 255, 0.72);
  font-size: 12px;
  font-weight: 900;
}

.row-status {
  margin-left: auto;
  min-width: 128px;
  overflow: hidden;
  color: rgba(255, 255, 255, 0.6);
  font-size: 12px;
  font-weight: 800;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.row-status--saving,
.row-status--generating {
  color: #fde68a;
  animation: row-pulse 1s ease-in-out infinite;
}

.row-status--done {
  color: $accent-success;
}

.row-status--error {
  color: $accent-warning;
}

@keyframes row-pulse {
  0%, 100% { opacity: 1; }
  50% { opacity: 0.45; }
}

.toast-container {
  position: fixed;
  right: 22px;
  bottom: 22px;
  z-index: 50;
  display: grid;
  gap: 8px;
}

.toast {
  padding: 12px 16px;
  border: 1px solid rgba(255, 255, 255, 0.14);
  border-radius: $radius-md;
  background: #1b1b24;
  color: #fff;
  font-weight: 900;
  box-shadow: 0 8px 24px rgba(0, 0, 0, 0.4);
}

.toast--success {
  border-color: rgba($accent-success, 0.55);
}

.toast--error {
  border-color: rgba($accent-warning, 0.55);
}

.toast-enter-active,
.toast-leave-active {
  transition: opacity 0.25s ease, transform 0.25s ease;
}

.toast-enter-from,
.toast-leave-to {
  opacity: 0;
  transform: translateX(16px);
}

.missing-entry {
  margin: 0;
  color: #fde68a;
  font-size: 13px;
}

.playground {
  display: grid;
  align-content: start;
  gap: 18px;
  padding: 20px;
  border-radius: $radius-lg;
}

.panel-head,
.playground-head {
  display: flex;
  justify-content: space-between;
  gap: 16px;
  align-items: start;

  h2 {
    margin: 4px 0 0;
    color: #fff;
    font-size: 22px;
    letter-spacing: 0;
  }

  p {
    margin: 5px 0 0;
    color: rgba(255, 255, 255, 0.58);
  }
}

.empty-state,
.status-message {
  padding: 14px;
  border-radius: $radius-sm;
  background: rgba($accent-warning, 0.1);
  color: #fde68a;
  line-height: 1.45;
}

.play-actions {
  display: flex;
  gap: 8px;
}

textarea {
  width: 100%;
  padding: 12px;
  border: 1px solid rgba(255, 255, 255, 0.1);
  border-radius: $radius-md;
  background: rgba(0, 0, 0, 0.28);
  color: #fff;
  font: inherit;
  line-height: 1.55;
  resize: vertical;
}

.voice-controls {
  display: grid;
  gap: 12px;
  padding: 14px;
  border: 1px solid rgba(255, 255, 255, 0.08);
  border-radius: $radius-md;
  background: rgba(0, 0, 0, 0.18);

  label {
    display: grid;
    grid-template-columns: 150px minmax(160px, 1fr) 56px;
    gap: 12px;
    align-items: center;
    color: rgba(255, 255, 255, 0.7);
    font-size: 12px;
    font-weight: 800;
    text-transform: uppercase;
  }

  input {
    width: 100%;
  }

  strong {
    color: #fff;
    font-size: 13px;
    text-align: right;
  }
}

.lap-time-controls {
  display: grid;
  grid-template-columns: minmax(180px, auto) repeat(2, minmax(140px, 180px)) minmax(240px, 1fr);
  gap: 10px;
  align-items: center;

  label {
    display: grid;
    grid-template-columns: auto minmax(72px, 1fr) auto;
    gap: 8px;
    align-items: center;
    color: rgba(255, 255, 255, 0.62);
    font-size: 11px;
    font-weight: 900;
    text-transform: uppercase;
  }

  input {
    min-height: 34px;
    min-width: 0;
    padding: 0 8px;
    border: 1px solid rgba(255, 255, 255, 0.12);
    border-radius: $radius-sm;
    background: #15151d;
    color: #fff;
  }

  input[type='range'] {
    padding: 0;
  }

  strong {
    color: #fff;
    font-size: 12px;
    text-align: right;
    white-space: nowrap;
  }
}

.lap-time-summary {
  display: flex;
  flex-wrap: wrap;
  gap: 8px;

  span {
    display: inline-flex;
    min-height: 28px;
    padding: 0 10px;
    border: 1px solid rgba(255, 255, 255, 0.1);
    border-radius: $radius-sm;
    align-items: center;
    color: rgba(255, 255, 255, 0.72);
    font-size: 12px;
    font-weight: 800;
  }
}

.lap-time-warning {
  border-color: rgba($accent-warning, 0.42) !important;
  color: #fde68a !important;
}

.lap-time-preview,
.lap-time-row {
  display: grid;
  grid-template-columns: minmax(0, 1fr) auto;
  gap: 12px;
  align-items: center;
  padding: 12px;
  border: 1px solid rgba(255, 255, 255, 0.08);
  border-radius: $radius-md;
  background: rgba(0, 0, 0, 0.18);

  strong {
    color: #fff;
  }

  p {
    margin: 4px 0 0;
    color: rgba(255, 255, 255, 0.68);
    line-height: 1.45;
  }
}

.lap-time-rows {
  display: grid;
  gap: 8px;
  max-height: 520px;
  overflow: auto;
  padding-right: 4px;
}

.lap-time-row {
  grid-template-columns: minmax(0, 1fr) minmax(96px, auto) auto;

  &.is-missing {
    border-color: rgba($accent-warning, 0.24);
  }
}

.lap-time-state {
  color: #fde68a;
  font-size: 12px;
  font-weight: 900;
  white-space: nowrap;

  &.is-ready {
    color: $accent-success;
  }
}

button:not(:where(.rc-switch button)) {
  display: inline-flex;
  min-height: 36px;
  padding: 0 13px;
  border: 1px solid rgba(255, 255, 255, 0.12);
  border-radius: $radius-sm;
  background: rgba(255, 255, 255, 0.06);
  color: rgba(255, 255, 255, 0.84);
  align-items: center;
  justify-content: center;
  gap: 6px;
  font-size: 12px;
  font-weight: 900;
  line-height: 1;
  text-align: center;
  white-space: nowrap;
  cursor: pointer;

  &:disabled {
    cursor: not-allowed;
    opacity: 0.5;
  }
}

.primary {
  border-color: rgba($racing-orange, 0.72);
  background: linear-gradient(90deg, $racing-red, $racing-orange);
  color: #fff;

  &:disabled {
    border-color: rgba(255, 255, 255, 0.12);
    background: rgba(255, 255, 255, 0.06);
    color: rgba(255, 255, 255, 0.54);
    opacity: 1;
  }
}

.secondary {
  background: rgba(255, 255, 255, 0.04);
}

@media (max-width: 1040px) {
  .voice-hero {
    grid-template-columns: 1fr;
  }

  .audio-preview {
    grid-template-columns: 1fr;
  }

  .save-btn {
    width: 100%;
    margin-left: 0;
  }


  .lap-time-controls,
  .lap-time-preview,
  .lap-time-row {
    grid-template-columns: 1fr;
  }

  .reference-track-select {
    justify-content: flex-start;
  }
}

@media (max-width: 620px) {
  .reference-track-select {
    display: grid;
    grid-template-columns: 1fr;
    width: 100%;

    button,
    label,
    select,
    .voice-toggle {
      width: 100%;
    }
  }

  .reference-row {
    header {
      grid-template-columns: auto minmax(0, 1fr);

      .lap-time-state {
        grid-column: 1 / -1;
        justify-self: start;
      }
    }

    footer {
      align-items: stretch;

      label {
        justify-content: space-between;
        width: 100%;
      }

      .reference-control-divider {
        display: none;
      }

      .reference-availability {
        justify-content: space-between;
        width: 100%;
      }

      .row-status {
        width: 100%;
        min-width: 0;
      }
    }
  }
}

/* VoiceLab pilot layout refinement — PIP-227 */
$lab-width: 1180px;
$lab-inset: 24px;
.voice-lab {
  width: 100%;
  max-width: $lab-width;
  margin: 0 auto;
  gap: 24px;
}

.voice-hero {
  grid-template-columns: minmax(0, 1fr) minmax(300px, 340px);
  gap: 28px;
  min-height: 190px;
  padding: 32px;
  border-radius: 20px;
  background: rgba(255, 255, 255, 0.045);

  h1 {
    margin: 10px 0 14px;
    font-size: clamp(38px, 4vw, 48px);
    line-height: 0.98;
  }

  p {
    max-width: 720px;
    font-size: 15px;
  }
}

.server-card {
  align-content: center;
  padding: 22px;
  border-radius: 16px;
  background: rgba(0, 0, 0, 0.2);
}

.reference-editor {
  display: grid;
  gap: 18px;
  padding: 24px;
  border-radius: 20px;
  background: rgba(255, 255, 255, 0.04);
}

.reference-panel-head {
  gap: 24px;
  align-items: center;

  > div:first-child {
    max-width: 560px;
  }

  h2 {
    margin-top: 6px;
    font-size: 26px;
  }
}

.reference-track-select {
  align-items: center;

  label,
  .voice-toggle {
    padding: 10px 12px;
    border: 1px solid rgba(255, 255, 255, 0.08);
    border-radius: 12px;
    background: rgba(0, 0, 0, 0.18);
  }
}

.reference-global-bar {
  display: flex;
  gap: 16px;
  align-items: center;
  justify-content: space-between;
  padding: 14px 0 18px;
  border-bottom: 1px solid rgba(255, 255, 255, 0.09);
}

.reference-editor-note {
  display: grid;
  gap: 4px;
  margin: 0;

  strong {
    color: #fff;
    font-size: 13px;
  }

  span {
    color: rgba(255, 255, 255, 0.52);
    font-size: 12px;
  }
}

.reference-global-actions {
  display: flex;
  flex-wrap: wrap;
  gap: 8px;
  justify-content: flex-end;
}

.reference-rows {
  gap: 10px;
}

.reference-row {
  gap: 12px;
  padding: 16px;
  border-color: rgba(255, 255, 255, 0.055);
  border-radius: 14px;
  background: rgba(0, 0, 0, 0.24);

  textarea {
    min-height: 50px;
    padding: 12px 14px;
    border-color: rgba(255, 255, 255, 0.1);
    border-radius: 10px;
    background: rgba(255, 255, 255, 0.055);
    font-size: 14px;
    line-height: 1.45;

    &:focus {
      border-color: rgba($racing-orange, 0.72);
      box-shadow: 0 0 0 3px rgba($racing-orange, 0.12);
    }
  }

  footer {
    gap: 10px;
    align-items: end;
  }
}

.reference-copy-field,
.reference-setting {
  display: grid !important;
  gap: 7px !important;
  align-items: stretch !important;
  color: rgba(255, 255, 255, 0.48) !important;
  font-size: 10px !important;
  letter-spacing: 0.04em;
  text-transform: uppercase;
}

.reference-copy-field {
  width: 100%;
}

.reference-setting {
  min-width: 150px;

  input,
  select {
    width: 100% !important;
    min-height: 40px !important;
    padding: 0 34px 0 12px !important;
    border-color: rgba(255, 255, 255, 0.13) !important;
    border-radius: 10px !important;
    background-color: rgba(255, 255, 255, 0.06) !important;
    font-size: 13px;
    cursor: pointer;
  }
}

.reference-setting select option {
  background: #15151d;
  color: #fff;
}
.reference-setting--timing {
  min-width: 190px;
}

.reference-speed-control {
  position: relative;
  display: block !important;

  strong {
    position: absolute;
    top: 50%;
    right: 12px;
    transform: translateY(-50%);
    color: rgba(255, 255, 255, 0.58) !important;
  }
}

.reference-availability {
  display: grid;
  grid-template-columns: auto auto;
  grid-template-areas:
    'label label'
    'switch state';
  gap: 7px 9px;
  min-height: 0;
  padding: 0;
  border: 0;
  background: transparent;
  justify-items: start;

  .reference-availability__label {
    grid-area: label;
    color: rgba(255, 255, 255, 0.48);
    font-size: 10px;
    font-weight: 900;
    letter-spacing: 0.04em;
    text-transform: uppercase;
  }

  strong {
    grid-area: state;
    align-self: center;
    min-width: 0;
    padding: 0;
    background: transparent;
    color: rgba(255, 255, 255, 0.58);
    font-size: 12px;
  }

  &.is-active strong {
    background: transparent;
    color: rgba(255, 255, 255, 0.82);
  }
}

.reference-switch {
  position: relative;
  grid-area: switch;
  width: 38px;
  height: 22px;
  border: 1px solid rgba(255, 255, 255, 0.14);
  border-radius: 999px;
  background: rgba(255, 255, 255, 0.11);
  transition: background 0.18s ease, border-color 0.18s ease;

  i {
    position: absolute;
    top: 3px;
    left: 3px;
    width: 14px;
    height: 14px;
    border-radius: 50%;
    background: rgba(255, 255, 255, 0.8);
    transition: transform 0.18s ease;
  }

  .is-active & {
    border-color: rgba($accent-success, 0.52);
    background: rgba($accent-success, 0.88);

    i {
      transform: translateX(16px);
      background: #0c1510;
    }
  }
}

.reference-listen {
  min-height: 40px;
  padding: 0 16px;
  border-color: rgba(255, 255, 255, 0.18);
  background: rgba(255, 255, 255, 0.09);
  font-size: 13px;

  span {
    color: $racing-orange;
    font-size: 11px;
  }
}

@media (max-width: 1040px) {
  .voice-hero {
    min-height: 0;
    padding: 26px;
  }

  .reference-panel-head,
  .reference-global-bar {
    align-items: stretch;
    flex-direction: column;
  }

  .reference-global-actions {
    justify-content: flex-start;
  }
}

@media (max-width: 620px) {
  .voice-hero,
  .reference-editor {
    padding: 18px;
    border-radius: 16px;
  }

  .voice-hero h1 {
    font-size: 36px;
  }

  .reference-global-actions {
    display: grid;
    grid-template-columns: 1fr;

    button {
      width: 100%;
    }
  }

  .reference-row footer {
    display: grid;
    grid-template-columns: 1fr;
  }

  .reference-setting,
  .reference-setting--timing,
  .reference-availability,
  .reference-listen {
    width: 100%;
  }

  .reference-availability {
    grid-template-columns: auto 1fr;
    justify-content: start;
  }
}
 .voice-hero.compact { padding: 10px 20px; display: flex; justify-content: space-between; align-items: center; flex-wrap: wrap; }
.voice-hero.compact h1 { font-size: 24px; margin: 0; }
.voice-hero.compact .voice-kicker, .voice-hero.compact > div:first-child p,
.voice-hero.compact .server-card--online p { display: none; }
.voice-hero.compact .server-card--online { display: flex; align-items: center; gap: 12px; padding: 6px 12px; }
.voice-hero.compact .server-card--online strong { font-size: 15px; margin: 0; }
.reference-row.is-selected { box-shadow: inset 3px 0 #ff0024; }
.reference-layout { align-items: start; }
.reference-layout__map { position: sticky; top: 8px; }
.reference-layout__list { min-width: 0; }
.reference-layout .remove-point { color: #ff8791; }
.reference-layout .reference-row footer { display: flex; flex-wrap: wrap; }
@media (max-width: 950px) {
  .reference-layout__map { position: static; }
}

:global(.dashboard-layout:has(.track-editor) .dashboard-sticky-header .tabsbar) {display:none}
:global(.dashboard-layout:has(.track-editor) .dashboard-viewport) {padding-top:4px}
.voice-lab:has(.track-editor) {gap:14px}
.lab-nav {
  height:56px;display:grid;grid-template-columns:minmax(0,1fr) auto minmax(0,1fr);align-items:center;margin:auto;box-sizing:border-box;
  width:calc(100% - 2 * var(--app-page-x));
  max-width:$lab-width;
  padding-inline:$lab-inset + 1px; // Same inset and border as the editor.
  h1 {margin:0;font:italic 700 16px 'Racer Display',sans-serif;text-transform:uppercase}
  @media (max-width:1000px) { h1 {font-size:15px} }
  button {border-radius:0;width:40px;height:40px;background:#ffffff08;color:white;border:1px solid #ffffff44;display:grid;place-items:center;cursor:pointer}
  button:focus-visible {outline:2px solid white}
}
.lab-engine {
  display:flex;align-items:center;gap:12px;justify-content:end;font-size:13px;
  strong:before {content:'';display:inline-block;width:7px;height:7px;background:currentColor;margin-right:8px;border-radius:50%}
  &[data-state=online] {color:#30ed98}
  &[data-state=error],&[data-state=offline] {color:#ff9799}
  button {width:auto;padding:0 12px;font-size:12px}
  small {position:absolute;width:1px;height:1px;overflow:hidden;clip-path:inset(50%)}
}
.track-editor {
  .listen-error {height:16px;margin-block:-8px;color:#ff9799;font-size:12px}
  .reference-listen {display:flex;align-items:center;justify-content:center;gap:10px;padding:0 6px;min-width:0}
  .reference-listen:focus-visible {outline-offset:-4px}
  .reference-listen:has(> svg) {gap:4px}
  .reference-listen > i {height:16px;display:flex;gap:3px;align-items:center}
  .reference-listen i i {background:currentColor;width:3px;height:14px;animation:lab-bars .45s ease-in-out infinite alternate}
  .reference-listen i i:nth-child(2) {animation-delay:-.3s;height:19px}
  .reference-listen i i:last-child {animation-delay:-.15s}
  @keyframes lab-bars {to{transform:scaleY(.3)}}
  @media(prefers-reduced-motion:reduce){.reference-listen i i {animation:none}}

  gap:16px; border:1px solid #ffffff20; border-radius:0; padding:18px $lab-inset;
  background: transparent;
  grid-template-columns: minmax(0, 1fr);
  .reference-panel-head {display:block}
  .reference-track-select, .reference-layout {
    display: grid;
    grid-template-columns: minmax(0, 1.45fr) minmax(380px, 1fr);
    gap: 14px;
    @media (max-width: 950px) { grid-template-columns: minmax(0, 1fr); }
  }
  .reference-panel-head > .reference-track-select {
    max-width: none;
    align-items: end;
    label, .reference-preview {
      background:none; border:0; padding:0; display:grid; gap:7px; min-width:0;
      color:white; font:600 14px Inter,sans-serif; text-transform:none;
    }
  }
  .reference-filters, .reference-audio {
    display: grid;
    align-items: end;
    gap: 12px;
    grid-template-columns: 1fr 1fr 1.5fr;
    min-width: 0;
  }
  .standard .reference-filters {grid-template-columns: minmax(0, 380px)}
  .reference-audio {
    grid-template-columns: max-content minmax(0, 1fr);
    .reference-preview {grid-template-rows:auto 34px;align-items:center}
  }
  .reference-filters select, .point-audio select {
    @include controls.select;
    --rc-control-height: 34px;
    width: 100%;
    height: 34px;
    background-color: transparent;
    &:focus-visible {outline: 2px solid #ffc400; outline-offset: 3px}
  }
  .update {width:100%;min-height:34px;height:34px;border:1px solid #ffffff40;color:white;padding:0 12px;border-radius:0;font:500 13px Inter,sans-serif}
  @media (max-width: 520px) {
    .reference-audio,.reference-filters {grid-template-columns:minmax(0,1fr)}
    .update-group {margin-top:22px}
  }
  .update-group {position:relative}
  .update-group span {position:absolute;inset:auto 0 calc(100% + 6px);line-height:16px;font-size:12px;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;color:#c9c9d0}
  .update-group .failed {color:#ff9799}
  .update {background:#ffffff0b;cursor:pointer}
  button:disabled {opacity:.55;cursor:default}
  .reference-layout__map {margin:0;position:relative;top:0}
  :deep(.track-ref-map__tools) {position:absolute;bottom:14px;left:14px}
  :deep(.track-ref-map__hint) {display:none}
  .point-nav .racing-switch {display:block;flex:0 0 46px;max-width:46px;overflow:hidden}
  .point-nav .racing-switch :deep(.racing-switch__track) {transform-origin:left center}
  .point-nav span {white-space:nowrap}
  .point-nav {justify-content:space-between}
  :deep(.track-ref-map svg) {background:transparent;height:clamp(360px,calc(100vh - 322px),540px);aspect-ratio:auto}
  :deep(.track-ref-map__dot.muted circle) {stroke:#b4b4bf;fill:#35353a}
  :deep(.track-ref-map__dot.is-selected circle) {fill:#ffd000;stroke:#0b0b0b;outline:2px solid #ffd000;border-radius:50%}
  :deep(.track-ref-map__dot.is-selected text) {fill:black}
  .point-list,.point {background:transparent;border:1px solid #ffffff21;border-radius:0;padding:0 22px}
  .point-list {padding-inline:10px;max-height:clamp(360px,calc(100vh - 322px),540px);overflow:auto}
  .point-list button,.point-nav button:not(.racing-switch),.point-name button {
    display:flex;align-items:center;gap:9px;background:none;border:none;color:white;cursor:pointer;padding:0;font:500 14px Inter,sans-serif
  }
  .point-list button.muted {color:#b4b4bf;b{border-color:currentColor}}
  .point-list button:focus-visible {outline-offset:-2px}
  .point-list button {display:grid;grid-template-columns:30px minmax(0,1fr);justify-content:start;text-align:left;border-radius:0;gap:16px;width:100%;padding:12px;border-bottom:1px solid #ffffff21}
  .point-list button:hover {background:#ffffff09}
  .point-list span {min-width:0;text-overflow:ellipsis;white-space:nowrap;overflow:hidden}
  .point-list b,.point-name b {display:grid;place-items:center;flex:none;width:30px;height:30px;border-radius:50%;border:2px solid #f02;font:700 15px Inter,sans-serif}
  .point {display:grid;grid-template-columns:minmax(0,1fr);gap:16px;padding-bottom:8px}
  .point-nav,.point-name {display:flex;align-items:center;gap:12px}
  .point-nav {border-bottom:1px solid #ffffff20;height:64px;font-size:15px}
  .point-nav button:not(.racing-switch),.point-name .remove-point {border-radius:0;padding-inline:12px;gap:10px;height:40px;
    &:hover {background:#ffffff0d}
    &:focus-visible {outline:2px solid #ffc400;outline-offset:2px}
  }
  .point-nav button:not(.racing-switch) {margin-left:-12px}
  .point-name .remove-point {margin-right:-12px}
  .point-nav span,.point-name .remove-point {margin-left:auto}
  .point-nav .racing-switch {width:46px;min-width:46px;height:44px;background:transparent;padding:5px 0;border:0}
  .point-nav :deep(.racing-switch__track) {transform:scale(.638889)}
  .point-name {font:italic 700 20px 'Racer Display',sans-serif;text-transform:uppercase}
  .point-name b {color:#000;background:#ffd000;border-color:#111;outline:2px solid #ffd000}
  .point-name .remove-point {color:#ff9799;height:40px}
  .point textarea {box-sizing:border-box;field-sizing:content;resize:none;min-height:74px;max-height:122px;overflow:auto;padding:12px 14px;background:#00000018;color:white;border:1px solid #ffffff42;border-radius:0;font:400 16px/24px Inter,sans-serif;width:100%}
  .point-audio {display:grid;grid-template-columns:minmax(0,1.5fr) minmax(156px,1fr);gap:16px;align-items:end}
  .point-audio label {display:grid;gap:7px;font:600 15px Inter,sans-serif;color:white}
  .point-audio .reference-listen {
    height:34px; min-height:34px; padding:0 6px; border:0; border-radius:0;
    background:#ff0024;
    &:hover:not(:disabled), &:focus-visible {background:#d1001c}
  }
  @media(max-width:440px) { .point-audio {grid-template-columns:minmax(0,1fr)} }
  .danger {border:0;border-radius:0;height:40px;background:#ff0024;color:white;font-weight:700;clip-path:polygon(0 0,calc(100% - 11px) 0,100% 11px,100% 100%,0 100%)}
  details {display:block;font-size:13px;color:#ccc;scroll-margin-block:16px}
  summary:focus-visible, button:focus-visible {outline:2px solid #fff;outline-offset:2px}
  @media(max-height:750px) {
    .reference-layout__map :deep(.track-ref-map svg), .point-list {height:calc(100vh - 360px)}
    .point {gap:12px}
  }
  summary {cursor:pointer;width:fit-content}
  dialog {margin:auto;padding:26px;background:#111115;color:white;width:min(440px,90vw);border:1px solid #444}
  dialog::backdrop {background:#000b}
  dialog p {display:-webkit-box;-webkit-line-clamp:2;-webkit-box-orient:vertical;overflow:hidden;overflow-wrap:anywhere;margin:16px 0}
  dialog div {display:flex;gap:12px;margin-top:24px}
  dialog button {flex:1;height:42px;border:1px solid #666;background:#202025;color:white}
  dialog button:focus {outline:2px solid #ffd300;outline-offset:3px}
  dialog .danger {background:#ef0024}
  dialog .danger:focus {outline-offset:-5px}

}
</style>
