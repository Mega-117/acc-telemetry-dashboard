import type { VoiceCue } from '~/services/audio/voicePlaybackQueue'
import { composeSpotterSentence } from '~/services/spotter/spotterSentenceAudio'
import { temporaryAudioUrl } from '~/services/spotter/lapTimePrefetch'
import { playableVoiceAnswer, unknownVoiceAnswerPath, unknownVoiceAnswerText } from '~/services/spotter/voiceAnswerClips'

// Sara's spoken answer to a voice question, moved out of spotter-audio-runtime.vue (file size, 17/12) unchanged:
// the answer is resolved at the head of the queue (refresh), its clips joined into one sentence, and what really played
// told when it ends (SARA-RISPOSTA-01); a missing phrase or a clip error plays "ancora non lo so" (Sol P2.4).
interface Trace { correlationId: string, scenarioId?: string }
export interface VoiceAnswerSpeakerDeps {
  voice: () => string
  canRun: () => boolean
  enqueue: (cue: VoiceCue) => boolean
  record: (row: Trace & { kind: 'voice_question', source: 'spotter', outcome: string }) => void
  publicPath: (path: string) => string
  decode: (buffer: ArrayBuffer) => Promise<AudioBuffer>
  /** the Voice Lab demo with a phrase missing: its status, nothing played */
  demoMissing: () => void
}

export function createVoiceAnswerSpeaker(deps: VoiceAnswerSpeakerDeps) {
  return (text: string, current: (phase?: 'prepare') => boolean, trace: Trace, refresh?: () => Promise<string>,
    played?: (said: string, fallback: boolean) => void) => {
    const voice = deps.voice()
    let playing = text, fallback = false
    const initial = playableVoiceAnswer(text, voice)
    const stage = (outcome: string) => deps.record({ kind: 'voice_question', source: 'spotter', ...trace, outcome })
    const demo = trace.scenarioId === 'demo_stops_left'
    if (demo && initial.missing) { stage('missing_phrase'); deps.demoMissing(); return }
    const queued = deps.enqueue({
      refreshAfterPriority: !!refresh,
      canResolve: () => current('prepare') && deps.canRun() && deps.voice() === voice,
      id: trace.correlationId, ...trace, source: 'spotter', path: initial.parts[0]!.path,
      canPlay: () => current() && deps.canRun() && deps.voice() === voice,
      onSentenceEnded: () => played?.(playing, fallback),
      resolvePaths: async () => {
        try {
          const latest = refresh ? await refresh() : text
          playing = latest
          if (latest !== text) stage('answer_updated')
          const { parts, missing } = playableVoiceAnswer(latest, voice)
          if (missing) { stage('missing_phrase'); fallback = true; playing = unknownVoiceAnswerText(voice) }
          const audio = await composeSpotterSentence(parts.map(p => deps.publicPath(p.path)), parts.map(p => p.endsClause), deps.decode)
          return [temporaryAudioUrl(audio)]
        } catch {
          stage('clip_error')
          fallback = true
          playing = unknownVoiceAnswerText(voice)
          return demo || initial.missing ? [] : [deps.publicPath(unknownVoiceAnswerPath(voice))]
        }
      },
    })
    stage(queued ? 'queued' : 'queue_rejected')
  }
}
