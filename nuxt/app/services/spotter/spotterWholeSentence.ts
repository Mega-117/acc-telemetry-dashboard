// Iniziativa 29/11, fase 3: the spotter speaks whole sentences. Measured on 125 real calls (measure_voice.py):
// a sentence generated whole sounds more natural than the joined clips in 123 (UTMOS 2.67 -> 3.40), fewer
// misheard words (26% -> 18%), half the pause between words. The shipped Kokoro service generates it and the
// main process keeps it on disk (desktop-app/runtime/voiceSentenceCache.js).
//
// Codex 29/11 ("how would you break it"): an urgent call (stopped car, pit exit, grave damage) never waits for
// a synthesis - it plays a sentence already on disk or the clips at once, and asks for the sentence for next
// time; any other call waits at most WHOLE_DEADLINE_MS. A late, broken or undecodable answer is never played:
// the clips are. The voice is the one of the call, fixed when it was decided.

// Prova 01/12 evening: at 900 ms 13 of 20 sentences fell back to pieces (Kokoro 1.7-2.2 s). The synthesis now
// starts at the decision (spotter-audio-runtime.vue), so by the time the call plays most of it is done; the
// queue gives a cue RESOLVE_TIMEOUT_MS (4.5 s) to resolve, the clips keep their share of it.
export const WHOLE_DEADLINE_MS = 2600
export const URGENT_PEEK_MS = 60          // a sentence already on disk answers in a few ms

export interface SentenceAnswer { ok: boolean, dataBase64?: string, cached?: boolean, error?: string }
export type SynthesizeSentence = (payload: { text: string, voice: string, speed: number }) => Promise<SentenceAnswer>

/** The words of the call in the voice's language, joined as one sentence; null if a part has no text. */
export function wholeSentenceText(parts: readonly string[], clips: Record<string, string> | undefined): string | null {
  if (!clips || !parts.length) return null
  const texts: string[] = []
  for (const part of parts) {
    const text = clips[part]?.trim()
    if (!text) return null
    texts.push(text)
  }
  const joined = texts.join(' ').replace(/\s+/g, ' ')
  // A capital after each full stop and at the start: Kokoro then reads a new sentence, not a list.
  return joined.replace(/(^|[.!?]\s+)([a-zà-ù])/g, (_m, lead: string, letter: string) => lead + letter.toUpperCase())
}

function base64ToBytes(data: string): Uint8Array {
  const raw = atob(data)
  const bytes = new Uint8Array(raw.length)
  for (let i = 0; i < raw.length; i++) bytes[i] = raw.charCodeAt(i)
  return bytes
}

function withDeadline<T>(promise: Promise<T>, ms: number): Promise<T | null> {
  return new Promise((resolve) => {
    const timer = setTimeout(() => resolve(null), ms)
    promise.then((value) => { clearTimeout(timer); resolve(value) }, () => { clearTimeout(timer); resolve(null) })
  })
}

export interface WholeSentenceRequest {
  text: string
  voice: string
  speed: number
  urgent: boolean
  synthesize: SynthesizeSentence
  /** Proves the audio is playable before it is chosen (the page decodes it). */
  decode: (bytes: ArrayBuffer) => Promise<unknown>
}

export type WholeSentenceOutcome =
  | { kind: 'whole', blob: Blob, cached: boolean }
  | { kind: 'pieces', reason: 'urgent-not-ready' | 'timeout' | 'error' | 'undecodable', error?: string }

// Prova 01/12: 42/42 sentences failed with only "error" in the diary. The service's short code goes with it
// ('not-allowed', 'busy', 'voice'...); a free-text message becomes 'service' (never text in the diary).
function errorCode(error: unknown): string {
  const text = String(error ?? '').trim()
  return /^[a-z][a-z-]{1,30}$/.test(text) ? text : (text ? 'service' : 'no-data')
}

/** The whole sentence as a playable WAV, or why the clips play instead. Never throws. */
export async function resolveWholeSentence(req: WholeSentenceRequest): Promise<WholeSentenceOutcome> {
  const pending: Promise<SentenceAnswer> = req.synthesize({ text: req.text, voice: req.voice, speed: req.speed })
    .catch(() => ({ ok: false, error: 'ipc' }))
  const answer = await withDeadline(pending, req.urgent ? URGENT_PEEK_MS : WHOLE_DEADLINE_MS)
  if (!answer) return { kind: 'pieces', reason: req.urgent ? 'urgent-not-ready' : 'timeout' }
  if (!answer.ok || !answer.dataBase64) return { kind: 'pieces', reason: 'error', error: errorCode(answer.error) }
  // An urgent call only takes what was already on disk: a fresh synthesis that happened to be fast is kept
  // for next time, the clips already had their turn.
  if (req.urgent && !answer.cached) return { kind: 'pieces', reason: 'urgent-not-ready' }
  const bytes = base64ToBytes(answer.dataBase64)
  try {
    await req.decode(bytes.slice().buffer)
  } catch {
    return { kind: 'pieces', reason: 'undecodable' }
  }
  return { kind: 'whole', blob: new Blob([bytes.slice().buffer as ArrayBuffer], { type: 'audio/wav' }), cached: Boolean(answer.cached) }
}

// User 01/12 evening (decision 2 of the Box/Sara plan): in the race every call is played from the pre-recorded clips,
// joined with fixed pauses and 0.3 s of silence at both ends (spotterSentenceAudio.joinSentence) - no Kokoro started,
// no synthesis, no wait. The whole-sentence path above stays for the voice lab and a later decision.
export const KOKORO_IN_RACE = false
