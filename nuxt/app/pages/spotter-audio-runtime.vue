<script setup lang="ts">
import { spotterKindEnabled } from '~/services/spotter/spotterGroups'
import { recordUsage } from '~/services/usage/usageClient'
import { useOverlayRegionApi } from '~/composables/useOverlayRegionApi'
import { engineerStopVoiceCue, pitStrategyAppliedCue, setupAutomationCompletedCue } from '~/services/spotter/pitStrategyVoice'
import { audioContextKey, audioFeatureAvailable, bindAudioCue } from '~/services/spotter/audioSourceContext'
import { computed, onBeforeUnmount, onMounted, ref, watch } from 'vue'
import { useFastStatePoller } from '~/composables/useFastStatePoller'
import { useFirebaseAuth } from '~/composables/useFirebaseAuth'
import { useLiveStatePoller } from '~/composables/useLiveStatePoller'
import { usePublicPath } from '~/composables/usePublicPath'
import { ADAPTIVE_COACH_AVAILABLE, useSpotterVoiceSettings } from '~/composables/useSpotterVoiceSettings'
import { useVoiceLabRuntime } from '~/composables/useVoiceLabRuntime'
import { resolveLocalRuntimeCapability } from '~/services/auth/localIdentityBridge'
import { composedLapTimeName, composedLapTimePaths, lapTimeParts, lapTimeSentenceText, tenthsFromParts } from '~/services/overlay/lapTimeAnnouncer'
import { playRadioSquelchFile } from '~/services/audio/radioSquelch'
import { createLapTimePrefetcher, LAP_TIME_SENTENCE_SPEED, temporaryAudioUrl } from '~/services/spotter/lapTimePrefetch'
import { playableVoiceAnswer, unknownVoiceAnswerPath, unknownVoiceAnswerText } from '~/services/spotter/voiceAnswerClips'
import { voiceDemo, resetDemo, demoStationary } from '~/services/spotter/voiceDemo'
import { useVoiceQuestions } from '~/composables/useVoiceQuestions'
import { composeWav } from '~/services/audio/wavConcat'
import { createVoicePlaybackQueue, type VoiceCue } from '~/services/audio/voicePlaybackQueue'
import { createVoiceRuntimeDiagnostics } from '~/services/monitoring/voiceRuntimeDiagnostics'
import { filterPlayableTrackVoiceReferences, referenceMatchesContext, type TrackVoiceReference } from '~/services/spotter/trackVoiceReferences'
import { advanceTrackVoiceReferenceRuntime, createTrackVoiceReferenceRuntimeState, forgetMovedReferences, quietZoneWaitMs, referenceDurationEstimateSec, secondsToNextReference, LAP_TIME_SPOKEN_SEC } from '~/services/spotter/trackVoiceReferenceRuntime'
import { subscribeTrackVoiceReferencesChanged } from '~/services/spotter/trackVoiceReferenceChanges'
import { isSpotterFeatureAllowed, resolveSpotterSessionMode, voiceSessionType, isSpotterSessionChange } from '~/services/spotter/spotterSessionPolicy'
import { advancePostCorner, advancePreCorner, createPostCornerState, createPreCornerState, resolveCoachOverride, resolveCoachOverrides, coachMatchesContext } from '~/services/spotter/coachVoiceController'
import { useCoachStatePoller } from '~/composables/useCoachStatePoller'
import { createTargetLapVoiceRuntime } from '~/services/spotter/targetLapVoiceRuntime'
import type { InfoTargetSettings } from '~/utils/infoPresentation'
import { createFinishLineVoiceRuntime } from '~/services/spotter/finishLineVoiceRuntime'
import { createPressureRecommendationVoiceRuntime } from '~/services/spotter/pressureRecommendationVoiceRuntime'
import { createPenaltyPlaybackState, createSidePlaybackState, createSpotterVoiceState, decideSpotterEpisodes, createSpotterDropRecorder, spotterCutsIn, spotterDropReason, spotterIsEnglish, spotterSentenceGate } from '~/services/spotter/spotterRadioVoice'
import { KOKORO_IN_RACE, resolveWholeSentence, wholeSentenceText, type SynthesizeSentence } from '~/services/spotter/spotterWholeSentence'
import { clipEndsClause, composeSpotterSentence } from '~/services/spotter/spotterSentenceAudio'
import spotterRadio from '~/config/spotterRadio.json'

definePageMeta({ layout: false })

useHead({
  htmlAttrs: { class: 'spotter-audio-runtime-document' },
  bodyAttrs: { class: 'spotter-audio-runtime-body' },
})

const { getPublicPath } = usePublicPath()
const {
  selectedVoice, targetLapVoiceEnabled, targetLapSessionModes,
  pressureWarningsEnabled, pressureWarningSessionModes,
  spotterRadioEnabled, spotterGroups, boxProposalsEnabled,
  referencesEnabled, referenceSessionModes, coachEnabled: lapTimeAnnouncementsEnabled, lapTimeSessionModes,
  adaptiveCoachEnabled, adaptiveCoachSessionModes, adaptiveCoachMode, load: loadSpotterVoiceSettings,
} = useSpotterVoiceSettings()
const { canEnterApp, isSecondaryLocalRuntime, isLocalRuntimeAttested } = useFirebaseAuth()
const canRunSpotterAudio = computed(() => resolveLocalRuntimeCapability({
  isSecondaryLocalRuntime: isSecondaryLocalRuntime.value,
  isLocalRuntimeAttested: isLocalRuntimeAttested.value,
  canEnterApp: canEnterApp.value,
}))
const voiceLabRuntime = useVoiceLabRuntime()

const trackVoiceReferences = ref<TrackVoiceReference[]>([])
const trackVoiceReferenceRuntimeState = ref(createTrackVoiceReferenceRuntimeState())
let removeTrackVoiceReferenceChangeListener = () => {}
let removePitStrategyListener: (() => void) | undefined
let removeEngineerStopListener: (() => void) | undefined
let removeVoiceQuestionListener: (() => void) | undefined
let removeSetupCompletionListener: (() => void) | undefined
let cueSequence = 0
const usageVoiceRun = crypto.randomUUID()

const voiceRuntimeDiagnostics = createVoiceRuntimeDiagnostics()
const penaltyPlayback = createPenaltyPlaybackState()
const sidePlayback = createSidePlaybackState()
const boxAskEpisodes = new Set<string>()
// PIP-807 phase 3 (owner 16/12): how long each clip lasts, read once from the file (estimate until known)
const clipDurations = new Map<string, number>()
function clipDurationSec(path: string): Promise<number> {
  const known = clipDurations.get(path)
  if (known !== undefined) return Promise.resolve(known)
  return new Promise<number>(resolve => {
    const fallback = 1.8
    const timer = setTimeout(() => resolve(fallback), 300)
    try {
      const audio = new Audio(getPublicPath(path))
      audio.preload = 'metadata'
      audio.addEventListener('loadedmetadata', () => {
        const d = Number.isFinite(audio.duration) && audio.duration > 0 ? audio.duration : fallback
        clipDurations.set(path, d); clearTimeout(timer); resolve(d)
      }, { once: true })
      audio.addEventListener('error', () => { clearTimeout(timer); resolve(fallback) }, { once: true })
    } catch { clearTimeout(timer); resolve(fallback) }
  })
}
/** Owner 16/12 evening: "box, box", pit exit and heavy damage (rank 2) speak over a reference; side-by-side and the
 * rest wait. The references, the coach's positional cues and the lap time (its own line rule) are never held. */
function quietZoneGate(cue: { source: string, priority?: number, correlationId?: string }, paths: string[]): number | Promise<number> {
  if (cue.source === 'track-reference' || cue.source === 'coach' || cue.source === 'lap-time') return 0
  if ((cue.priority ?? 0) >= 2) return 0
  if (!canRunSpotterAudio.value || !referencesAllowedForSession.value || !fastState.value.trackReferencesEligible) return 0
  const seconds = secondsToNextReference(trackVoiceReferenceRuntimeState.value, fastState.value.normalizedCarPosition,
    matchingReferences.value, {
      lapTimeOn: lapTimesAllowedForSession.value, lapTimeSec: LAP_TIME_SPOKEN_SEC,
      durationSec: point => referenceDurations.get(point.audio_path ?? '') ?? referenceDurationEstimateSec(point),
    })
  if (seconds === null) return 0
  return Promise.all(paths.map(path => clipDurationSec(path))).then(durations =>
    quietZoneWaitMs({ secondsToReference: seconds, durationSec: durations.reduce((a, b) => a + b, 0) }))
}

const voiceQueue = createVoicePlaybackQueue({
  createAudio: path => new Audio(getPublicPath(path)),
  startGate: (cue, paths) => quietZoneGate(cue, paths),
  onEvent: event => {
    if (voiceDemo.active && event.cue.scenarioId === 'demo_stops_left' && voiceDemo.id === event.cue.id) {
      voiceDemo.status = event.kind
    }
    if (event.kind === 'playback_ended' && event.cue.source === 'spotter') {
      sidePlayback.completed(event.cue.scenarioId ?? '')
    }
    // (Sol review P2.1) SARA-SOSTA-04: a stop question the player could not finish was not heard - said at once
    const askId = event.cue.id.endsWith(':sentence') ? event.cue.id.slice(0, -':sentence'.length) : ''
    if (askId && boxAskEpisodes.has(askId) && ['playback_error', 'playback_timeout', 'skipped', 'cancelled'].includes(event.kind)) {
      recordSpotterDrop(askId, 'box_ask', event.kind)
    }
    const feature = ({ 'lap-time': 'voice.laps', 'target-lap': 'voice.target', 'pressure-warning': 'voice.pressure', spotter: 'voice.spotter',
      'track-reference': 'voice.coach', coach: 'voice.coach', 'pit-strategy': 'voice.coach', 'setup-automation': 'voice.coach', 'engineer-stop': 'voice.spotter' } as const)[event.cue.source]
    const phase = event.kind === 'playback_started' ? 'played' : event.kind === 'playback_ended' ? 'completed'
      : ['playback_error', 'playback_timeout'].includes(event.kind) ? 'failed' : null
    if (phase) recordUsage({ feature, event: phase, id: `${usageVoiceRun}:${event.cue.id}` })
    voiceRuntimeDiagnostics.record({
      kind: event.kind, cueId: event.cue.id, correlationId: event.cue.correlationId ?? event.cue.id,
      previousId: event.previousId, waitMs: event.waitMs,
      scenarioId: event.cue.scenarioId, source: event.cue.source,
      outcome: event.kind.startsWith('playback_') ? event.kind.slice('playback_'.length) : undefined,
      reason: event.kind === 'playback_started' && event.cue.source === 'spotter'
        && !sidePlayback.allowed(event.cue.scenarioId ?? '') ? 'orphan_clear' : event.reason,
    })
  },
})

const pressureVoiceRuntime = createPressureRecommendationVoiceRuntime({
  getVoice: () => selectedVoice.value,
  canAnnounce: () => canRunSpotterAudio.value && audioFeatureAvailable(fastState.value, 'pressureRecommendation') && isSpotterFeatureAllowed(
    pressureWarningsEnabled.value, pressureWarningSessionModes.value, audioSessionType.value,
  ),
  enqueue: cue => voiceQueue.enqueue(bindAudioCue(cue, () => fastState.value)),
  onEvent: event => voiceRuntimeDiagnostics.record({
    kind: event.kind,
    cueId: event.cue?.id,
    correlationId: event.correlationId,
    scenarioId: event.cue?.scenarioId,
    source: event.cue?.source,
  }),
})

const getRuntimeApi = useOverlayRegionApi()

const { liveLap, startLiveStatePolling, stopLiveStatePolling } = useLiveStatePoller(getRuntimeApi, true)
const { fastState, startFastStatePolling, stopFastStatePolling } = useFastStatePoller(getRuntimeApi, true)
// PIP-533: the same session type Ctrl+K shows for each alert.
const audioSessionType = computed(() => voiceSessionType(fastState.value))
const matchingReferences = computed(() => trackVoiceReferences.value.filter(point => referenceMatchesContext(
  point, fastState.value.commonLive?.gameId ?? 'acc', fastState.value.context?.track ?? liveLap.value.track,
  fastState.value.commonLive?.identity?.variant ?? null,
)))
// PIP-807: how long each reference really lasts (read from its audio file once), for the "before the line" rule.
const referenceDurations = new Map<string, number>()
watch(matchingReferences, points => {
  for (const point of points) {
    const path = point.audio_path
    if (!path || referenceDurations.has(path)) continue
    referenceDurations.set(path, referenceDurationEstimateSec(point))
    try {
      const audio = new Audio()
      audio.preload = 'metadata'
      audio.addEventListener('loadedmetadata', () => {
        if (Number.isFinite(audio.duration) && audio.duration > 0) referenceDurations.set(path, audio.duration)
      }, { once: true })
      audio.src = getPublicPath(path)
    } catch { /* the estimate stays */ }
  }
}, { immediate: true })
// PIP-256/260: coach adattivo solo se pista coach = pista corrente e la voce "Feedback coach" lo consente
const { coachState, startCoachStatePolling, stopCoachStatePolling } = useCoachStatePoller(getRuntimeApi)
let postCornerState = createPostCornerState()
let preCornerState = createPreCornerState()
const coachAllowedForSession = computed(() => ADAPTIVE_COACH_AVAILABLE && audioFeatureAvailable(fastState.value, 'adaptiveCoach') && isSpotterFeatureAllowed(
  adaptiveCoachEnabled.value, adaptiveCoachSessionModes.value, audioSessionType.value,
))
const coachTrackMatches = computed(() => coachMatchesContext(coachState.value, {
  gameId: fastState.value.commonLive?.gameId ?? 'acc',
  variant: fastState.value.commonLive?.identity?.variant ?? null,
  track: fastState.value.context?.track ?? liveLap.value.track,
  car: fastState.value.context?.car ?? null,
  sessionId: fastState.value.commonLive ? fastState.value.commonLive.sessionId : undefined,
}))
const activeCoachFocus = computed(() => {
  if (!coachAllowedForSession.value || !coachTrackMatches.value) return null
  return coachState.value?.focus ?? null
})
// PIP-260: "tutte le curve" = ogni verdetto persistente sul suo marker; "focus" = solo la curva-focus
const activeCoachAdvices = computed(() => {
  if (!coachAllowedForSession.value || !coachTrackMatches.value) return []
  if (adaptiveCoachMode.value === 'all') return coachState.value?.cornersAdvice ?? []
  return activeCoachFocus.value ? [activeCoachFocus.value] : []
})
const referencesAllowedForSession = computed(() => audioFeatureAvailable(fastState.value, 'trackReferences') && isSpotterFeatureAllowed(
  referencesEnabled.value, referenceSessionModes.value, audioSessionType.value,
))
const lapTimesAllowedForSession = computed(() => audioFeatureAvailable(fastState.value, 'lapAnnouncement') && isSpotterFeatureAllowed(
  lapTimeAnnouncementsEnabled.value, lapTimeSessionModes.value, audioSessionType.value,
))

const usagePressureAllowed = computed(() => audioFeatureAvailable(fastState.value, 'pressureRecommendation') && isSpotterFeatureAllowed(pressureWarningsEnabled.value, pressureWarningSessionModes.value, audioSessionType.value))
const usageTargetAllowed = computed(() => isSpotterFeatureAllowed(targetLapVoiceEnabled.value, targetLapSessionModes.value, audioSessionType.value))
watch([canRunSpotterAudio, coachAllowedForSession, referencesAllowedForSession, lapTimesAllowedForSession, usagePressureAllowed, usageTargetAllowed],
  ([allowed, coach, references, laps, pressure, target]) => {
    for (const [feature, active] of [['voice.coach', coach || references], ['voice.laps', laps], ['voice.pressure', pressure], ['voice.target', target]] as const) {
      recordUsage({ feature, active: allowed && active })
    }
  }, { immediate: true })
onBeforeUnmount(() => { for (const feature of ['voice.coach', 'voice.laps', 'voice.pressure', 'voice.target']) recordUsage({ feature, active: false }) })

function enqueueRuntimeCue(cue: VoiceCue) {
  const { id: cueId, correlationId, scenarioId, source } = cue
  voiceRuntimeDiagnostics.record({ kind: 'cue_created', cueId, correlationId, scenarioId, source })
  voiceQueue.enqueue(bindAudioCue(cue, () => fastState.value))
}

// PIP-807 (owner 16/12): a voice tied to a point on the track goes before whatever waits (lap time, answers); a
// sentence already playing is never cut. Spotter safety calls ranked 2 stay above.
const POSITIONAL_PRIORITY = 1.8

function enqueueAudioPath(path: string, metadata: Partial<Pick<VoiceCue, 'source' | 'id' | 'correlationId' | 'scenarioId'>> = {}, resolvePaths?: () => Promise<string[]>) {
  if (!path || !canRunSpotterAudio.value) return
  const source = metadata.source ?? 'track-reference'
  const cue: VoiceCue = {
    id: metadata.id || `${source}-${++cueSequence}`,
    path,
    resolvePaths,
    source,
    ...(source === 'track-reference' || source === 'coach' ? { priority: POSITIONAL_PRIORITY } : {}),
    correlationId: metadata.correlationId,
    scenarioId: metadata.scenarioId,
  }
  enqueueRuntimeCue(cue)
}

/** PIP-256: prova la correzione coach; se il WAV manca/fallisce suona il
 * riferimento standard (mai un marker muto per colpa del coach). */
function enqueueAudioPathWithFallback(primaryPath: string, fallbackPath: string) {
  if (!canRunSpotterAudio.value) return
  const cue: VoiceCue = {
    id: `coach-${++cueSequence}`,
    path: primaryPath,
    fallbackPath,
    source: 'coach',
    priority: POSITIONAL_PRIORITY,
  }
  enqueueRuntimeCue(cue)
}

function stopSpotterAudio() {
  penaltyPlayback.reset()
  sidePlayback.reset()
  voiceQueue.cancelAll()
}

async function loadTrackVoiceReferences() {
  try {
    const data = await voiceLabRuntime.readVoicePoints<{ points: TrackVoiceReference[] }>()
    const before = trackVoiceReferences.value
    trackVoiceReferences.value = filterPlayableTrackVoiceReferences(Array.isArray(data.points) ? data.points : [], selectedVoice.value)
    trackVoiceReferenceRuntimeState.value = forgetMovedReferences(trackVoiceReferenceRuntimeState.value, before, trackVoiceReferences.value)
  } catch (error) {
    trackVoiceReferences.value = []
    if (import.meta.dev) console.warn('[spotter-audio-runtime] riferimenti non caricati', error)
  }
}

function resetTrackVoiceReferenceLapState() {
  trackVoiceReferenceRuntimeState.value = createTrackVoiceReferenceRuntimeState()
  postCornerState = createPostCornerState()
  preCornerState = createPreCornerState()
}

function disarmTrackVoiceReferences() {
  resetTrackVoiceReferenceLapState()
}

function stopRuntimeAudioForLogout() {
  disarmTrackVoiceReferences()
  finishLineVoiceRuntime.reset()
  targetLapVoiceRuntime.reset()
  stopSpotterAudio()
}

function tickTrackVoiceReferences() {
  if (!canRunSpotterAudio.value || !referencesAllowedForSession.value) return
  const currentPosition = fastState.value.normalizedCarPosition
  const outcome = advanceTrackVoiceReferenceRuntime(trackVoiceReferenceRuntimeState.value, {
    phase: fastState.value.trackReferencePhase,
    eligible: fastState.value.trackReferencesEligible,
    legacyLapsCompleted: liveLap.value.lapsCompleted,
    position: fastState.value.trackReferencesEligible ? currentPosition : null,
    now: Date.now(),
    references: matchingReferences.value,
    // PIP-807 (owner 16/12): with the lap time on, a reference just after the line is said before it if needed.
    lineBudget: {
      lapTimeOn: lapTimesAllowedForSession.value,
      lapTimeSec: LAP_TIME_SPOKEN_SEC,
      durationSec: point => referenceDurations.get(point.audio_path ?? '') ?? referenceDurationEstimateSec(point),
    },
  })
  trackVoiceReferenceRuntimeState.value = outcome.state
  // PIP-256/260: sui marker delle curve con verdetto suona la correzione
  // coach al posto del riferimento standard (una curva in modalita' focus,
  // tutte in modalita' "tutte le curve"); il resto e' invariato.
  const coachOverrides = resolveCoachOverrides(
    activeCoachAdvices.value,
    matchingReferences.value,
    selectedVoice.value,
  )
  for (const reference of outcome.toAnnounce) {
    if (!reference.audio_path) continue
    const coachOverride = coachOverrides.get(reference.id)
    if (coachOverride) {
      enqueueAudioPathWithFallback(coachOverride.correctionPath, coachOverride.fallbackPath)
      if (import.meta.dev) console.debug('[spotter-audio-runtime] correzione coach', reference.label || reference.id)
      continue
    }
    // PIP-807: the point's id in the diary row, so a late cue can be matched to the point that fired it
    enqueueAudioPath(reference.audio_path, { scenarioId: reference.id })
    if (import.meta.dev) console.debug('[spotter-audio-runtime] riferimento vocale', reference.label || reference.id)
  }
  // Fallback pre-curva (QA 2026-07-20): curva-focus senza marker in finestra -> correzione posizionale.
  const focusMarkerOverride = resolveCoachOverride(
    activeCoachFocus.value,
    matchingReferences.value,
    selectedVoice.value,
  )
  const preCorner = advancePreCorner(preCornerState, {
    position: currentPosition,
    focus: activeCoachFocus.value,
    voice: selectedVoice.value,
    hasMarkerOverride: focusMarkerOverride !== null,
  })
  preCornerState = preCorner.state
  if (preCorner.path) {
    enqueueAudioPath(preCorner.path)
    if (import.meta.dev) console.debug('[spotter-audio-runtime] correzione coach (fallback posizionale)')
  }
  // PIP-256: esito post-curva, una sola volta per giro, all'uscita del focus.
  const postCorner = advancePostCorner(postCornerState, {
    position: currentPosition,
    focus: activeCoachFocus.value,
    outcome: coachState.value?.lastLapOutcome ?? null,
    voice: selectedVoice.value,
  })
  postCornerState = postCorner.state
  if (postCorner.path) {
    enqueueAudioPath(postCorner.path)
    if (import.meta.dev) console.debug('[spotter-audio-runtime] esito coach post-curva')
  }
}

const prefetchLapTimeSentences = createLapTimePrefetcher(() => canRunSpotterAudio.value)

function announceLapTime(id: string, timeMs: number, valid: boolean) {
  // PIP-716: one decision per completed lap, whatever it is, so the main process can tell a voice
  // switched off from a voice never produced, and read back the time the chosen WAV says.
  const decide = (outcome: 'announce' | 'off' | 'out_of_range', wav?: string) => voiceRuntimeDiagnostics.record({
    kind: 'lap_decision', correlationId: id, source: 'lap-time', outcome, scenarioId: wav, reason: valid ? 'valid' : 'invalid',
  })
  if (!canRunSpotterAudio.value || !lapTimesAllowedForSession.value) { decide('off'); return }
  // User 28/11: any time is composed from pieces (minutes, seconds, "punto", tenth) and joined into ONE
  // clip; the diary name is read back from the pieces, so PIP-716 still checks the time really said.
  const voice = selectedVoice.value
  const parts = lapTimeParts(timeMs)
  decide(parts ? 'announce' : 'out_of_range', parts ? composedLapTimeName(parts, voice) : undefined)
  const paths = composedLapTimePaths(timeMs, valid, voice)
  if (paths.length === 0) return
  // The cue keeps its place in the queue now (before a pressure warning of the same frame); the
  // pieces are joined when its turn comes. Codex 28/11: if they cannot be joined nothing is said (never
  // half a time); the queue writes playback_error resolve_failed and the main process judges it KO.
  const tenths = parts ? tenthsFromParts(parts) : null
  const language = spotterIsEnglish(voice) ? 'en' : 'it'
  enqueueAudioPath(paths[0]!, { source: 'lap-time', id: `${id}-0`, correlationId: id }, async () => {
    // Prova 01/12: the whole sentence when already on disk (asked now, kept for the next time), else the pieces.
    const text = tenths === null ? null : lapTimeSentenceText(tenths, valid, language)
    const synthesize: SynthesizeSentence | undefined = KOKORO_IN_RACE ? getRuntimeApi()?.kokoroSentence : undefined
    if (text && synthesize) {
      const whole = await resolveWholeSentence({ text, voice, speed: LAP_TIME_SENTENCE_SPEED, urgent: true, synthesize, decode: decodeSpotterAudio })
      voiceRuntimeDiagnostics.record({
        kind: 'spotter_sentence', correlationId: id, source: 'lap-time', scenarioId: voice, outcome: whole.kind,
        reason: whole.kind === 'whole' ? 'cached' : (whole.error ? `${whole.reason}:${whole.error}` : whole.reason),
      })
      // After the line's own synthesis (~2 s), so the spotter keeps its second slot meanwhile.
      if (tenths !== null) setTimeout(() => void prefetchLapTimeSentences(tenths, voice, language, synthesize), 3000)
      if (whole.kind === 'whole') return [temporaryAudioUrl(whole.blob)]
    }
    // user 01/12 evening: 0.3 s of silence at both ends, as the spotter calls
    return [temporaryAudioUrl(await composeWav(paths.map(path => getPublicPath(path)), fetch, 300))]
  })
}

let targetSettings: InfoTargetSettings | null = null
let removeTargetSettingsListener: (() => void) | undefined
let targetSettingsRevision = 0
let targetSettingsDisposed = false
const targetLapVoiceRuntime = createTargetLapVoiceRuntime({
  getTarget: () => targetSettings,
  getVoice: () => selectedVoice.value,
  // PIP-533: sessions decide; an unknown session keeps the old target rule (switch only).
  canAnnounce: () => canRunSpotterAudio.value && targetLapVoiceEnabled.value && audioFeatureAvailable(fastState.value, 'lapAnnouncement')
    && (resolveSpotterSessionMode(audioSessionType.value) === null
      || isSpotterFeatureAllowed(true, targetLapSessionModes.value, audioSessionType.value)),
  enqueue: cue => voiceQueue.enqueue(bindAudioCue(cue, () => fastState.value)),
})

const finishLineVoiceRuntime = createFinishLineVoiceRuntime({
  pressure: pressureVoiceRuntime,
  announceLap: announceLapTime,
})

onMounted(async () => {
  // PIP-716: an outcome sent with a check id gets an answer (announce / none / off): a listener that
  // never ran shows in the diary as voice.missing.
  const answer = (event: unknown, source: 'setup-automation' | 'pit-strategy' | 'engineer-stop', outcome: 'announce' | 'none' | 'off') => {
    const id = (event as { voiceCheckId?: unknown } | null)?.voiceCheckId
    if (typeof id === 'string') voiceRuntimeDiagnostics.record({ kind: 'cue_decision', correlationId: id, source, outcome })
  }
  removeSetupCompletionListener = getRuntimeApi()?.onSetupAutomationCompleted?.((event: unknown) => {
    if (!canRunSpotterAudio.value) { answer(event, 'setup-automation', 'off'); return }
    const cue = setupAutomationCompletedCue(event, selectedVoice.value)
    answer(event, 'setup-automation', cue ? 'announce' : 'none')
    if (cue) voiceQueue.enqueue({ ...cue, canPlay: () => canRunSpotterAudio.value })
  })
  removePitStrategyListener = getRuntimeApi()?.onPitwallOrderOutcome?.((event: unknown) => {
    if (!canRunSpotterAudio.value) { answer(event, 'pit-strategy', 'off'); return }
    const cue = pitStrategyAppliedCue(event, selectedVoice.value)
    answer(event, 'pit-strategy', cue ? 'announce' : 'none')
    if (cue) voiceQueue.enqueue({ ...cue, canPlay: () => canRunSpotterAudio.value })
  })
  // User 01/12 evening: Sara answers the wheel's OK at once ("ricevuto, preparo la sosta", ...).
  removeEngineerStopListener = getRuntimeApi()?.onEngineerStopVoice?.((event: unknown) => {
    const allowed = () => canRunSpotterAudio.value && spotterRadioEnabled.value
    if (!allowed()) { answer(event, 'engineer-stop', 'off'); return }
    const cue = engineerStopVoiceCue(event, selectedVoice.value)
    answer(event, 'engineer-stop', cue ? 'announce' : 'none')
    if (cue) voiceQueue.enqueue({ ...cue, canPlay: allowed })
  })
  // PIP-801 (owner 14/12): "Parla con lo spotter" - the question recorded here, the answer said by the spotter
  removeVoiceQuestionListener = voiceQuestions.attach()
  voiceDemo.available = !!getRuntimeApi()?.onVoiceQuestionPhase
  loadSpotterVoiceSettings()
  const api = getRuntimeApi()
  removeTargetSettingsListener = api?.onInfoTargetSettings?.((next: InfoTargetSettings) => {
    targetSettingsRevision += 1
    targetSettings = next
  })
  const revision = targetSettingsRevision
  try {
    const settings = await api?.infoTargetGetSettings?.()
    if (!targetSettingsDisposed && revision === targetSettingsRevision) targetSettings = settings || null
  } catch { /* No target feedback without the central settings; other audio remains available. */ }
  if (targetSettingsDisposed) return
  await loadTrackVoiceReferences()
  removeTrackVoiceReferenceChangeListener = subscribeTrackVoiceReferencesChanged(async () => {
    await loadTrackVoiceReferences()
    tickTrackVoiceReferences()
  })
  startLiveStatePolling()
  startFastStatePolling()
  startCoachStatePolling()
})

watch(() => audioContextKey(fastState.value), () => stopRuntimeAudioForLogout(), { flush: 'sync' })

const voiceQuestions = useVoiceQuestions({
  radioCue: kind => { if (canRunSpotterAudio.value) { try { playRadioSquelchFile(kind, path => new Audio(getPublicPath(path))) } catch { /* no audio device: silent */ } } },
  api: () => getRuntimeApi(),
  lang: () => spotterIsEnglish(selectedVoice.value) ? 'en' : 'it',
  fast: () => fastState.value,
  session: () => { const c = (fastState.value as { context?: { sessionUid?: unknown, sessionIndex?: unknown } } | null)?.context; return `${c?.sessionUid ?? ""}/${c?.sessionIndex ?? ""}` },
  record: row => voiceRuntimeDiagnostics.record({ ...row, source: 'spotter' }),
  speak: (text, current, trace, refresh, played) => {
    const voice = selectedVoice.value
    // SARA-RISPOSTA-01 (Astra P2-04): what is actually played, told when it ends
    let playing = text, fallback = false
    const initial = playableVoiceAnswer(text, voice)
    const stage = (outcome: string) => voiceRuntimeDiagnostics.record({ kind: 'voice_question', source: 'spotter', ...trace, outcome })
    const demo = trace.scenarioId === 'demo_stops_left'
    if (demo && initial.missing) { stage('missing_phrase'); voiceDemo.status = 'missing_phrase'; return }
    const queued = voiceQueue.enqueue({
      refreshAfterPriority: !!refresh,
      canResolve: () => current('prepare') && canRunSpotterAudio.value && selectedVoice.value === voice,
      id: trace.correlationId, ...trace, source: 'spotter', path: initial.parts[0]!.path,
      canPlay: () => current() && canRunSpotterAudio.value && selectedVoice.value === voice,
      onSentenceEnded: () => played?.(playing, fallback),
      resolvePaths: async () => {
        try {
          const latest = refresh ? await refresh() : text
          playing = latest
          if (latest !== text) stage('answer_updated')
          const { parts, missing } = playableVoiceAnswer(latest, voice)
          if (missing) { stage('missing_phrase'); fallback = true; playing = unknownVoiceAnswerText(voice) }   // (Sol P2.4)
          const audio = await composeSpotterSentence(parts.map(p => getPublicPath(p.path)), parts.map(p => p.endsClause), decodeSpotterAudio)
          return [temporaryAudioUrl(audio)]
        } catch {
          stage('clip_error')
          fallback = true
          playing = unknownVoiceAnswerText(voice)                  // (Sol P2.4: the words of the clip played)
          return demo || initial.missing ? [] : [getPublicPath(unknownVoiceAnswerPath(voice))]
        }
      },
    })
    stage(queued ? 'queued' : 'queue_rejected')
  },
})
watch(() => voiceDemo.generation, () => voiceQuestions.cancelDemo(), { flush: 'sync' })
watch(() => demoStationary(fastState.value), stationary => {
  if (!stationary && voiceDemo.active) resetDemo()
}, { flush: 'sync' })
function decodeSpotterAudio(buffer: ArrayBuffer) {
  return new OfflineAudioContext(1, 1, 24000).decodeAudioData(buffer)
}

// PIP-773/774: every spotter decision of the logger is consumed once and recorded, spoken or not.
const spotterVoiceState = createSpotterVoiceState()
const recordDropRow = createSpotterDropRecorder(row => voiceRuntimeDiagnostics.record(row))
// SARA-SOSTA-04 (Astra review P2-01): a stop question this window drops is reported at once - the logger asks it once
// more as soon as possible instead of waiting for its two-minute watch to end
const recordSpotterDrop: typeof recordDropRow = (id, kind, reason) => {
  if (kind === 'box_ask' && id) {
    boxAskEpisodes.delete(id)
    const api = getRuntimeApi() as { spotterAskDropped?: (id: string) => Promise<unknown> } | null
    void api?.spotterAskDropped?.(id)?.catch?.(() => {})
  }
  return recordDropRow(id, kind, reason)
}
function handleSpotterEpisodes(frame: typeof fastState.value) {
  // 08/12: a call the logger decided to say and this window cannot (see refusedSpotterEpisodes) leaves its line.
  for (const refused of frame.spotterRefused ?? []) recordSpotterDrop(refused.id, refused.kind, 'malformed')
  const decisions = decideSpotterEpisodes(spotterVoiceState, frame.spotterEpisodes, {
    enabled: spotterRadioEnabled.value, canRun: canRunSpotterAudio.value, nowSec: Date.now() / 1000, voice: selectedVoice.value,
    kindEnabled: kind => spotterKindEnabled(kind, spotterGroups.value, boxProposalsEnabled.value) })
  for (const decision of decisions) {
    const { episode } = decision
    voiceRuntimeDiagnostics.record({ kind: 'spotter_decision', correlationId: episode.id, source: 'spotter',
      scenarioId: episode.kind, outcome: decision.outcome, reason: episode.reason })
    // Switched off, logged out, too old by now, or gone with what it was about (new set, new
    // session) while it waits in the queue: each clip is skipped, not played late (Codex 25/11).
    // User 28-29/11: sentences heard cut ("Gara di…" without "15 minuti", Monza 28/11 20:50). The checks
    // decide whether a call starts; once its first clip is heard, the rest of the sentence follows.
    // Owner 05/12 (flow X3): never dropped by age (the logger withdraws); every refusal leaves a diary row for R2.
    // (Sol 14/12: a group switched off while the call waits in the queue silences it too)
    const sentence = spotterSentenceGate(() => spotterRadioEnabled.value && canRunSpotterAudio.value
      && spotterKindEnabled(episode.kind, spotterGroups.value, boxProposalsEnabled.value), () => {
      const reason = spotterDropReason(episode, Date.now() / 1000, fastState.value.spotterEpisodes ?? [], fastState.value.spotterWithdrawn ?? [])
      if (reason) recordSpotterDrop(episode.id, episode.kind, reason)
      return reason === null
    })
    // Iniziativa 29/11: the whole call is ONE clip (pieces decoded, edge silence trimmed, fixed joins).
    // Played piece by piece each <audio> added 0-950 ms of start-up delay: the voice came "a tratti".
    // If joining fails, the pieces are played one by one as before: never a silent call.
    const first = decision.cues[0]
    if (!first) {
      if (episode.kind === 'box_ask') recordSpotterDrop(episode.id, episode.kind, 'no_audio')   // (Sol P2.1)
      continue
    }
    const pieces = decision.cues.map(cue => getPublicPath(cue.path))
    // Prova 01/12 evening: 13 of 20 sentences fell back to pieces (Kokoro takes 1.7-2.2 s, the synthesis was asked
    // only when the call reached the head of the queue). Asked now, at the decision: while the call waits its
    // turn the sentence is being made; resolvePaths below takes this same answer (one synthesis per call).
    const radioTable = spotterRadio as { clips: Record<string, string>, clipsEn?: Record<string, string>, speed?: number }
    const earlyText = wholeSentenceText(episode.parts, spotterIsEnglish(decision.voice) ? radioTable.clipsEn : radioTable.clips)
    const kokoroSentence: SynthesizeSentence | undefined = KOKORO_IN_RACE ? getRuntimeApi()?.kokoroSentence : undefined
    const early = earlyText && kokoroSentence && episode.parts.length > 1
      ? kokoroSentence({ text: earlyText, voice: decision.voice, speed: radioTable.speed ?? 1.15 }).catch(() => ({ ok: false, error: 'ipc' }))
      : null
    if (episode.kind === 'box_ask') boxAskEpisodes.add(episode.id)
    voiceQueue.enqueue(bindAudioCue({
      ...first,
      id: `${episode.id}:sentence`,
      // (Astra 16/12) the stop question waits for the reference like the rest, but is never dropped by the wait
      noHoldExpiry: episode.kind === 'box_ask' ? true : undefined,
      onSentenceEnded: episode.kind === 'penalty' ? () => penaltyPlayback.completed(episode.id)
        // PIP-807 phase 3 (Astra/Sol 16/12): the stop question counts as heard only once the WHOLE sentence played -
        // never its first clip (the reason) nor a play that was refused; main starts its 25 s then
        : episode.kind === 'box_ask' ? () => {
          boxAskEpisodes.delete(episode.id)
          const api = getRuntimeApi() as { spotterAskHeard?: (id: string) => Promise<unknown> } | null
          void api?.spotterAskHeard?.(episode.id)?.catch?.(() => {})
        } : undefined,
      canPlay: () => {
        if (!sentence(0) || !penaltyPlayback.allowed(episode.previousPenaltyId)) return false
        if (episode.kind !== 'side_by_side' || sidePlayback.allowed(episode.parts[0] ?? '')) return true
        recordSpotterDrop(episode.id, episode.kind, 'unheard')
        return false
      },
      resolvePaths: async () => {
        const radio = spotterRadio as { clips: Record<string, string>, clipsEn?: Record<string, string>, speed?: number }
        const table = spotterIsEnglish(decision.voice) ? radio.clipsEn : radio.clips
        // Iniziativa 29/11, fase 3: the whole sentence first (spotterWholeSentence.ts); the clips otherwise.
        const text = wholeSentenceText(episode.parts, table)
        // One clip is already a whole sentence (box box, pit exit): no synthesis, the clip plays at once.
        const synthesize: SynthesizeSentence | undefined = early ? () => early : undefined
        if (text && synthesize) {
          const whole = await resolveWholeSentence({
            text, voice: decision.voice, speed: radio.speed ?? 1.15, urgent: spotterCutsIn(episode), synthesize,
            decode: decodeSpotterAudio,
          })
          voiceRuntimeDiagnostics.record({
            kind: 'spotter_sentence', correlationId: episode.id, source: 'spotter', scenarioId: decision.voice,
            outcome: whole.kind,
            reason: whole.kind === 'whole' ? (whole.cached ? 'cached' : 'fresh') : (whole.error ? `${whole.reason}:${whole.error}` : whole.reason),
          })
          if (whole.kind === 'whole') {
            const url = URL.createObjectURL(whole.blob)
            setTimeout(() => URL.revokeObjectURL(url), 5 * 60_000)
            return [url]
          }
        }
        try {
          const clips = table ?? radio.clips
          const whole = new Set((spotterRadio as { whole?: string[] }).whole ?? [])
          const blob = await composeSpotterSentence(pieces, episode.parts.map(clip => clipEndsClause(clips[clip])), decodeSpotterAudio,
            fetch, episode.parts.map(clip => whole.has(clip)))
          const url = URL.createObjectURL(blob)
          setTimeout(() => URL.revokeObjectURL(url), 5 * 60_000)
          return [url]
        } catch {
          return decision.cues.map(cue => cue.path)
        }
      },
    }, () => fastState.value))
  }
}

// Iniziativa 29/11, fase 3: the shipped Kokoro service speaks the whole sentences; started with the spotter
// (it takes a few seconds; until then the clips play). A start that fails leaves the clips, never silence.
watch(() => spotterRadioEnabled.value && canRunSpotterAudio.value, (on) => {
  if (on && KOKORO_IN_RACE) void Promise.resolve(getRuntimeApi()?.kokoroStart?.()).catch(() => {})
}, { immediate: true })

watch(fastState, frame => {
  handleSpotterEpisodes(frame)
  if (canRunSpotterAudio.value) {
    finishLineVoiceRuntime.update(frame)
    targetLapVoiceRuntime.update(frame)
  }
})

watch(() => selectedVoice.value, async () => {
  await loadTrackVoiceReferences()
  resetTrackVoiceReferenceLapState()
})

watch(referencesAllowedForSession, (enabled) => {
  if (!enabled) {
    disarmTrackVoiceReferences()
    return
  }
  tickTrackVoiceReferences()
})

watch(canRunSpotterAudio, (canRun) => {
  voiceRuntimeDiagnostics.record({
    kind: canRun ? 'runtime_authorized' : 'runtime_denied',
    reason: canRun ? 'local_runtime_capability_granted' : 'local_runtime_capability_revoked',
  })
  if (!canRun) {
    stopRuntimeAudioForLogout()
    return
  }
  resetTrackVoiceReferenceLapState()
  finishLineVoiceRuntime.reset()
  targetLapVoiceRuntime.reset()
  tickTrackVoiceReferences()
}, { immediate: true })   // PIP-716: the main process learns the state at start, not only on a change

watch(() => fastState.value.trackReferencePhase, async (phase, previousPhase) => {
  if (phase !== 'active' || previousPhase === 'active') return
  await loadTrackVoiceReferences()
  tickTrackVoiceReferences()
})

watch(() => fastState.value.sessionType, (sessionType, previousSessionType) => {
  if (isSpotterSessionChange(previousSessionType, sessionType)) {
    // Una nuova sessione e' un nuovo ciclo di riferimenti anche quando
    // entrambe le modalita' sono abilitate e ACC passa active -> active.
    // La FIFO audio resta intatta: si azzera solo lo stato per-giro.
    resetTrackVoiceReferenceLapState()
  }
  tickTrackVoiceReferences()
})

watch(
  () => [
    fastState.value.normalizedCarPosition, fastState.value.trackReferencePhase,
    fastState.value.trackReferencesEligible, liveLap.value.track,
  ],
  () => tickTrackVoiceReferences(),
)

onBeforeUnmount(() => {
  removePitStrategyListener?.()
  removeEngineerStopListener?.()
  voiceDemo.available = false
  if (voiceDemo.active) resetDemo()
  removeVoiceQuestionListener?.()
  removeSetupCompletionListener?.()
  targetSettingsDisposed = true
  removeTargetSettingsListener?.()
  removeTrackVoiceReferenceChangeListener()
  stopLiveStatePolling()
  stopFastStatePolling()
  stopCoachStatePolling()
  stopSpotterAudio()
})
</script>

<template>
  <main class="spotter-audio-runtime" aria-hidden="true"></main>
</template>

<style scoped>
.spotter-audio-runtime {
  width: 1px; height: 1px; overflow: hidden; background: transparent;
}
</style>
