// PIP-801 (owner 14/12): push-to-talk in the spotter's audio window - press: record; release: the desktop app turns the
// recording into a question (local Whisper); the answer is built from the race data here and spoken by the spotter.
// Sol 14/12: one question at a time; the standings are read at the question and again at playback (the hidden window pauses their feed);
// the microphone always closes (release, time cap, page closed).
import { answerQuestion, type AnswerData, type AnswerLang, type RivalView } from '~/services/spotter/voiceAnswers'
import { pcmToBase64, startMicRecording, type MicRecording } from '~/services/audio/micCapture'

interface QuestionPhase { phase?: string, id?: string, at?: number }
interface QuestionTrace { correlationId: string, scenarioId?: string }
export interface VoiceQuestionApi {
  onVoiceQuestionPhase?: (cb: (payload: QuestionPhase) => void) => () => void
  voiceQuestionTranscribe?: (payload: { pcmBase64: string, lang: AnswerLang }) => Promise<{ ok: boolean, intent?: string | null, error?: string }>
  getStandingsState?: () => Promise<{ status?: string, snapshot?: unknown } | null>
}

const MIN_SPEECH_SAMPLES = 16000 * 0.3          // a press shorter than 0.3 s is not a question

const num = (v: unknown): number | null => typeof v === 'number' && Number.isFinite(v) ? v : null

/** fast state + standings snapshot -> what the answers need. Me = the local car (never the car on camera). */
type QuestionCar = Record<string, unknown> & { last_lap?: Record<string, unknown> }
export function answerDataFrom(frame: unknown, snapshot: unknown, nowMs: number = Date.now()): AnswerData {
  let fast = frame as Record<string, unknown> | null
  const standings = snapshot as { session?: Record<string, unknown>, cars?: QuestionCar[] } | null
  if (fast?.isFresh === false) fast = null
  const cars: QuestionCar[] = Array.isArray(standings?.cars) ? standings.cars : []
  const local = num(standings?.session?.local_car_index)
  // (Astra 14/12: a car silent for more than 5 s - like the logger's freshness - keeps its place in the standings but
  // its lap and gap are not known any more: a driver already gone is never "caught")
  // (Sol 14/12: measured against now - the logger stamps each car with this PC's clock - never against another car
  // or the session packet, which can be seconds old themselves)
  const latest = nowMs
  const stale = (c: QuestionCar) => {
    const at = num(c?.realtime_updated_at_ms)
    return at === null || at > latest || latest - at > 5000
  }
  const view = (c: QuestionCar): RivalView | null => {
    const position = num(c?.position), laps = num(c?.laps), spline = num(c?.spline_position)
    if (position === null || laps === null || spline === null || position <= 0) return null
    const last = num(c?.last_lap?.time_ms) ?? num(c?.last_lap_ms)
    const valid = c?.last_lap?.is_invalid !== true && c?.last_lap?.is_valid_for_best !== false
    const kind = c?.relative_gap_kind
    if (stale(c)) return { position, laps, spline, lastLapMs: null, inPit: num(c?.car_location) !== 1, gapMs: null, gapLaps: null, gapEstimated: false, stale: true }
    const at = num(c?.realtime_updated_at_ms)
    return {
      position, laps, spline, lastLapMs: last && last > 0 && valid ? last : null, inPit: num(c?.car_location) !== 1,
      gapMs: kind === 'time' ? num(c?.relative_gap_ms) : null,
      gapLaps: kind === 'laps' ? num(c?.relative_gap_laps) : null,
      gapEstimated: c?.relative_gap_reason === 'estimated-distance',
      ageMs: at === null ? null : Math.max(0, latest - at),
    }
  }
  const meCar = local === null ? undefined : cars.find(c => num(c?.car_index) === local)
  const me = meCar && !stale(meCar) ? view(meCar) : null
  const others = cars.filter(c => c !== meCar).map(view).filter((c): c is RivalView => c !== null)
  return {
    me, cars: others, carCount: cars.length || null,
    leaderFinished: typeof standings?.session?.leader_finished === 'boolean' ? standings.session.leader_finished : null,
    isRace: num(standings?.session?.session_type) === null ? null : num(standings?.session?.session_type) === 10,   // ACC broadcasting: 10 = race
    // (Sol 14/12: the fast state's own names - bestLapTimeMs, normalizedCarPosition - so the answers work without standings)
    myLapMs: me?.lastLapMs ?? num(fast?.bestLapTimeMs) ?? null,
    lapFraction: num(fast?.normalizedCarPosition) ?? me?.spline ?? null,
    lapsLeft: num(fast?.sessionLapsRemaining),
    timeLeftMs: num(fast?.sessionTimeLeftMs),
    fuelLapsLeft: num(fast?.fuelLapsRemaining),
    tyres: Array.isArray(fast?.tyres) ? fast.tyres : [],
    penalty: num(fast?.penalty),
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
  fast: () => unknown
  session: () => unknown
  /** Resolve the answer at the head of the queue, then recheck eligibility before playback. */
  speak: (text: string, current: (phase?: 'prepare') => boolean, trace: QuestionTrace, refresh?: () => Promise<string>) => void | Promise<void>
  record?: (row: QuestionTrace & { kind: 'voice_question', outcome: string }) => void
  startRecording?: () => Promise<MicRecording>
}) {
  let recording: { pending: Promise<MicRecording | null>, ready: boolean } | null = null
  const discard = (capture: typeof recording) => {
    void capture?.pending.then(mic => mic?.stop()).catch(() => {})
  }
  let askedIn: unknown = undefined                   // the session when the button was pressed (Sol 14/12)
  let answering = false
  let last: { lang: AnswerLang, intent: string } | null = null
  let correlationId = ''
  const stage = (outcome: string, scenarioId?: string) =>
    opts.record?.({ kind: 'voice_question', correlationId, scenarioId, outcome })
  let disposed = false
  let lastSession: unknown = undefined

  async function onPhase(payload: QuestionPhase) {
    if (disposed || !payload?.phase || !['start', 'stop', 'cancel'].includes(payload.phase)) return
    opts.record?.({ kind: 'voice_question', correlationId: payload.id ?? correlationId, outcome: payload.phase })
    const api = opts.api()
    if (payload?.phase === 'start') {
      if (answering) {
        opts.record?.({ kind: 'voice_question', correlationId: payload.id ?? correlationId, outcome: 'busy' })
        return
      }
      if (recording) {
        // A missing release must not permanently disable every later question.
        if (!payload.id || payload.id === correlationId) return
        discard(recording)
      }
      correlationId = payload.id ?? 'question-' + Date.now()
      askedIn = opts.session()
      const opening = (opts.startRecording ?? startMicRecording)()
      const capture = { pending: opening.catch(() => null), ready: false }
      recording = capture
      const settled = () => { capture.ready = true }
      void opening.then(settled, settled)
      return
    }
    if (payload.id && payload.id !== correlationId) return
    if (payload?.phase === 'cancel') {                // (Sol 14/12: button unassigned, reader or wheel gone: never sent)
      const pending = recording
      recording = null
      discard(pending)
      return
    }
    if (payload?.phase !== 'stop' || !recording) return
    const capture = recording
    recording = null
    // Never hold the next press hostage to an unanswered device request. Allow
    // an already fulfilled promise to settle even for a same-turn press/release.
    if (!capture.ready) {
      const releasedId = correlationId
      await Promise.resolve()
      if (!capture.ready || disposed || recording || releasedId !== correlationId) {
        discard(capture)
        if (!disposed) opts.record?.({ kind: 'voice_question', correlationId: releasedId, outcome: 'mic_open_pending' })
        return
      }
    }
    answering = true
    try {
      const mic = await capture.pending
      if (!mic) {
        stage('mic_unavailable')
        if (!disposed && askedIn === opts.session()) await opts.speak(opts.lang() === 'it' ? 'Microfono non disponibile.' : 'Microphone not available.', () => !disposed, { correlationId })
        return
      }
      const pcm = await mic.stop()
      if (disposed) return
      if (pcm.length < MIN_SPEECH_SAMPLES) { stage('too_short'); return }
      stage('captured')
      const lang = opts.lang(), session = opts.session()
      if (session !== askedIn) { stage('session_changed'); return }                   // asked in one session, released in the next: not answered
      if (lastSession !== session) { last = null; lastSession = session }   // "ripeti" never repeats another session
      const res = await api?.voiceQuestionTranscribe?.({ pcmBase64: pcmToBase64(pcm), lang }).catch(() => null)
      if (disposed || opts.session() !== session) { last = null; return }  // another session: the answer is not true any more
      const scenarioId = res?.intent ?? undefined
      stage(res?.ok ? (scenarioId ? 'recognized' : 'unrecognized') : res?.error ?? 'failed', scenarioId)
      const intent = res?.intent === 'repeat' ? (last?.lang === lang ? last.intent : null) : res?.intent
      let standings: unknown = null
      const sameSession = () => !disposed && opts.session() === session && opts.lang() === lang
      const answer = () => answerQuestion(intent ?? null, answerDataFrom(opts.fast(), standings), lang)
      const refresh = async () => {
        const envelope = await api?.getStandingsState?.().catch(() => null)
        standings = envelope?.status === 'available' ? envelope.snapshot : null
        return answer()
      }
      const live = res?.ok && !!intent
      let text = live ? await refresh() : failureAnswer(res?.error, lang)
      if (!sameSession()) return
      if (live && intent) last = { lang, intent }
      // Queue admission only tests the session. Refresh when selected, then veto a stale decode.
      let resolved = false
      const traceId = correlationId
      const current = (phase?: 'prepare') => {
        if (!sameSession()) return false
        if (phase === 'prepare' || !resolved || answer() === text) return true
        opts.record?.({ kind: 'voice_question', correlationId: traceId, scenarioId, outcome: 'answer_stale' })
        return false
      }
      await opts.speak(text, current, { correlationId, scenarioId }, live ? async () => {
        text = await refresh()
        resolved = true
        return text
      } : undefined)
    } catch {
      stage('failed')
    } finally {
      answering = false
    }
  }

  function attach(): () => void {
    const off = opts.api()?.onVoiceQuestionPhase?.(payload => { void onPhase(payload) }) ?? (() => {})
    return () => {
      off()
      disposed = true
      const pending = recording
      recording = null
      discard(pending)   // the page closes: the microphone too
    }
  }

  return { attach, onPhase }
}
