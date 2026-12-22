import spotterRadio from '~/config/spotterRadio.json'
import { resolveWholeSentence, wholeSentenceText, type SentenceAnswer, type SynthesizeSentence } from '~/services/spotter/spotterWholeSentence'
import { clipEndsClause, composeSpotterSentence, GRID_JOIN, SENTENCE_JOIN } from '~/services/spotter/spotterSentenceAudio'
import { isGridRecap, spotterIsEnglish } from '~/services/spotter/spotterRadioVoice'

// The audio of one spotter call, moved out of spotter-audio-runtime.vue (file size, 17/12) unchanged:
// Iniziativa 29/11, fase 3 - the whole sentence first (Kokoro, asked at the decision), the joined clips otherwise,
// the pieces one by one as the last resort (never a silent call).
type RadioTable = { clips: Record<string, string>, clipsEn?: Record<string, string>, speed?: number, whole?: string[] }
const radio = spotterRadio as RadioTable

export function spotterClipTable(voice: string): Record<string, string> | undefined {
  return spotterIsEnglish(voice) ? radio.clipsEn : radio.clips
}

/** Prova 01/12 evening: the synthesis asked at the decision - while the call waits its turn the sentence is being made. */
export function earlySentence(parts: readonly string[], voice: string, synthesize: SynthesizeSentence | undefined): Promise<SentenceAnswer> | null {
  const text = wholeSentenceText(parts, spotterClipTable(voice))
  return text && synthesize && parts.length > 1
    ? synthesize({ text, voice, speed: radio.speed ?? 1.15 }).catch(() => ({ ok: false, error: 'ipc' }))
    : null
}

export interface SentencePathsRequest {
  kind?: string
  parts: readonly string[]
  voice: string
  urgent: boolean
  pieces: string[]
  fallback: string[]
  early: Promise<SentenceAnswer> | null
  decode: (buffer: ArrayBuffer) => Promise<AudioBuffer>
  record: (outcome: string, reason: string) => void
}

export async function resolveSpotterSentencePaths(req: SentencePathsRequest): Promise<string[]> {
  const table = spotterClipTable(req.voice)
  const text = wholeSentenceText(req.parts, table)
  // One clip is already a whole sentence (box box, pit exit): no synthesis, the clip plays at once.
  const early = req.early
  if (text && early) {
    const whole = await resolveWholeSentence({ text, voice: req.voice, speed: radio.speed ?? 1.15, urgent: req.urgent,
      synthesize: () => early, decode: req.decode })
    req.record(whole.kind, whole.kind === 'whole' ? (whole.cached ? 'cached' : 'fresh') : (whole.error ? `${whole.reason}:${whole.error}` : whole.reason))
    if (whole.kind === 'whole') return [temporaryUrl(whole.blob)]
  }
  try {
    const clips = table ?? radio.clips
    const whole = new Set(radio.whole ?? [])
    const blob = await composeSpotterSentence(req.pieces, req.parts.map(clip => clipEndsClause(clips[clip])), req.decode,
      fetch, req.parts.map(clip => whole.has(clip)), isGridRecap(req.kind) ? GRID_JOIN : SENTENCE_JOIN)
    return [temporaryUrl(blob)]
  } catch {
    return req.fallback
  }
}

function temporaryUrl(blob: Blob): string {
  const url = URL.createObjectURL(blob)
  setTimeout(() => URL.revokeObjectURL(url), 5 * 60_000)
  return url
}

export interface LapTimePathsRequest {
  text: string | null
  voice: string
  speed: number
  synthesize: SynthesizeSentence | undefined
  decode: (buffer: ArrayBuffer) => Promise<AudioBuffer>
  record: (outcome: string, reason: string) => void
  /** the next times prefetched after the line's own synthesis (~2 s), so the spotter keeps its slot meanwhile */
  prefetch: (synthesize: SynthesizeSentence) => void
  pieces: () => Promise<string[]>
}

/** Prova 01/12: the lap time's whole sentence when already on disk (asked now, kept for the next time), else the pieces. */
export async function resolveLapTimePaths(req: LapTimePathsRequest): Promise<string[]> {
  if (req.text && req.synthesize) {
    const synthesize = req.synthesize
    const whole = await resolveWholeSentence({ text: req.text, voice: req.voice, speed: req.speed, urgent: true, synthesize, decode: req.decode })
    req.record(whole.kind, whole.kind === 'whole' ? 'cached' : (whole.error ? `${whole.reason}:${whole.error}` : whole.reason))
    setTimeout(() => req.prefetch(synthesize), 3000)
    if (whole.kind === 'whole') return [temporaryUrl(whole.blob)]
  }
  return req.pieces()
}
