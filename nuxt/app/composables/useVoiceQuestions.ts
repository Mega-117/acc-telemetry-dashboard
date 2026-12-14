// PIP-801 (owner 14/12): push-to-talk in the spotter's audio window - press: record; release: the desktop app turns the
// recording into a question (local Whisper); the answer is built from the race data here and spoken by the spotter.
import { answerQuestion, type AnswerData, type AnswerLang, type RivalView } from '~/services/spotter/voiceAnswers'
import { pcmToBase64, startMicRecording, type MicRecording } from '~/services/audio/micCapture'

export interface VoiceQuestionApi {
  onVoiceQuestionPhase?: (cb: (payload: { phase?: string }) => void) => () => void
  voiceQuestionTranscribe?: (payload: { pcmBase64: string, lang: AnswerLang }) => Promise<{ ok: boolean, intent?: string | null, error?: string }>
  kokoroStart?: () => Promise<unknown>
}

const MIN_SPEECH_SAMPLES = 16000 * 0.3          // a press shorter than 0.3 s is not a question

const num = (v: unknown): number | null => typeof v === 'number' && Number.isFinite(v) ? v : null

/** fast state + standings snapshot -> what the answers need. */
export function answerDataFrom(fast: any, standings: any): AnswerData {
  const cars: any[] = Array.isArray(standings?.cars) ? standings.cars : []
  const focus = num(standings?.session?.focused_car_index)
  const view = (c: any): RivalView | null => {
    const position = num(c?.position), laps = num(c?.laps), spline = num(c?.spline_position)
    if (position === null || laps === null || spline === null) return null
    const last = num(c?.last_lap?.time_ms) ?? num(c?.last_lap_ms)
    const valid = c?.last_lap?.is_invalid !== true
    return { position, laps, spline, lastLapMs: last && last > 0 && valid ? last : null, inPit: num(c?.car_location) !== 1 }
  }
  const meCar = cars.find(c => num(c?.car_index) === focus)
  const me = meCar ? view(meCar) : null
  const others = cars.filter(c => c !== meCar).map(view).filter((c): c is RivalView => c !== null)
  return {
    me, cars: others,
    myLapMs: me?.lastLapMs ?? num(fast?.bestLapMs) ?? null,
    lapsLeft: num(fast?.sessionLapsRemaining),
    timeLeftMs: num(fast?.sessionTimeLeftMs),
    fuelLapsLeft: num(fast?.fuelLapsRemaining),
    tyres: Array.isArray(fast?.tyres) ? fast.tyres : [],
    penalty: num(fast?.penalty) ?? 0,
    missingStops: num(fast?.missingMandatoryPits),
  }
}

export function failureAnswer(error: string | undefined, lang: AnswerLang): string {
  if (error === 'loading') return lang === 'it' ? "Un attimo, sto preparando l'ascolto." : 'One moment, listening is starting.'
  if (error === 'unavailable') return lang === 'it' ? 'I comandi vocali non sono disponibili su questo PC.' : 'Voice commands are not available on this PC.'
  return lang === 'it' ? 'Non ho capito, ripeti.' : "Didn't catch that, say again."
}

export function useVoiceQuestions(opts: {
  api: () => VoiceQuestionApi | null | undefined
  lang: () => AnswerLang
  data: () => AnswerData
  speak: (text: string) => void
  record?: (row: Record<string, unknown>) => void
  startRecording?: () => Promise<MicRecording>
}) {
  let recording: Promise<MicRecording | null> | null = null
  let lastAnswer: string | null = null
  let started = false

  async function onPhase(payload: { phase?: string }) {
    const api = opts.api()
    if (payload?.phase === 'start') {
      if (!started) { started = true; void api?.kokoroStart?.().catch(() => {}) }
      recording = (opts.startRecording ?? startMicRecording)().catch(() => null)
      return
    }
    if (payload?.phase !== 'stop' || !recording) return
    const pending = recording
    recording = null
    const mic = await pending
    if (!mic) { opts.speak(opts.lang() === 'it' ? 'Microfono non disponibile.' : 'Microphone not available.'); return }
    const pcm = await mic.stop()
    if (pcm.length < MIN_SPEECH_SAMPLES) return
    const lang = opts.lang()
    const res = await api?.voiceQuestionTranscribe?.({ pcmBase64: pcmToBase64(pcm), lang }).catch(() => null)
    let text: string
    if (!res?.ok) text = failureAnswer(res?.error, lang)
    else if (res.intent === 'repeat') text = lastAnswer ?? failureAnswer(undefined, lang)
    else text = answerQuestion(res.intent ?? null, opts.data(), lang)
    if (res?.ok && res.intent && res.intent !== 'repeat') lastAnswer = text
    opts.record?.({ kind: 'voice_question', intent: res?.intent ?? null, outcome: res?.ok ? 'answered' : res?.error ?? 'failed' })
    opts.speak(text)
  }

  function attach(): () => void {
    return opts.api()?.onVoiceQuestionPhase?.(payload => { void onPhase(payload) }) ?? (() => {})
  }

  return { attach, onPhase }
}
