import type { VoiceCue } from '~/services/audio/voicePlaybackQueue'
import { composeSpotterSentence } from '~/services/spotter/spotterSentenceAudio'
import { temporaryAudioUrl } from '~/services/spotter/lapTimePrefetch'
import { playableVoiceAnswer, unknownVoiceAnswerPath, unknownVoiceAnswerText } from '~/services/spotter/voiceAnswerClips'

// Sara's spoken answer to a voice question, moved out of spotter-audio-runtime.vue (file size, 17/12) unchanged:
// its clips are joined into one sentence at the head of the queue, and what really played
// told when it ends (SARA-RISPOSTA-01); a missing phrase or a clip error plays "ancora non lo so" (Sol P2.4).
/** PIP-816 (rule V8): what Sara answers to an order goes before track references (1.8) and lap times, never before the
 * safety calls and "box, box" (2 and more). */
export const ANSWER_PRIORITY = 1.9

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
  return (text: string, current: () => boolean, trace: Trace,
    played?: (said: string, fallback: boolean) => void) => {
    const voice = deps.voice()
    let playing = text, fallback = false
    const initial = playableVoiceAnswer(text, voice)
    const stage = (outcome: string) => deps.record({ kind: 'voice_question', source: 'spotter', ...trace, outcome })
    const demo = trace.scenarioId === 'demo_order'
    if (demo && initial.missing) { stage('missing_phrase'); deps.demoMissing(); return }
    const queued = deps.enqueue({
      id: trace.correlationId, ...trace, source: 'spotter', priority: ANSWER_PRIORITY, path: initial.parts[0]!.path,
      canPlay: () => current() && deps.canRun() && deps.voice() === voice,
      onSentenceEnded: () => played?.(playing, fallback),
      resolvePaths: async () => {
        try {
          const { parts, missing } = initial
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
