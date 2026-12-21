// PIP-801 (owner 14/12): push-to-talk in the spotter's audio window - press: record; release: the desktop app turns the
// recording into a question (local Whisper); the answer is built from the race data here and spoken by the spotter.
// Sol 14/12: one question at a time; the standings are read at the question and again at playback (the hidden window pauses their feed);
// the microphone always closes (release, time cap, page closed).
import { answerQuestion, answerWithReason, BOX_COMMANDS, boxCommandAnswer, CTRLK_COMMANDS, ctrlkCommandAnswer, type AnswerData, type AnswerLang, type BoxOutcome, type CtrlKOutcome, type RivalView } from '~/services/spotter/voiceAnswers'
import type { TyreEngineerViewModel } from '~/services/overlay/tyreEngineerViewModel'
import { voiceDemo, demoStationary } from '~/services/spotter/voiceDemo'
import { pcmToBase64, startMicRecording, type MicRecording } from '~/services/audio/micCapture'

interface QuestionPhase { phase?: string, id?: string, at?: number }
interface QuestionTrace { correlationId: string, scenarioId?: string }
export interface VoiceQuestionApi {
  onVoiceQuestionPhase?: (cb: (payload: QuestionPhase) => void) => () => void
  voiceQuestionTranscribe?: (payload: { pcmBase64: string, lang: AnswerLang, id?: string, demo?: boolean }) => Promise<{ ok: boolean, intent?: string | null, error?: string, box?: BoxOutcome, ctrlk?: CtrlKOutcome }>
  getStandingsState?: () => Promise<{ status?: string, snapshot?: unknown } | null>
}

const MIN_SPEECH_SAMPLES = 16000 * 0.3          // a press shorter than 0.3 s is not a question

const num = (v: unknown): number | null => typeof v === 'number' && Number.isFinite(v) ? v : null

/** fast state + standings snapshot -> what the answers need. Me = the local car (never the car on camera). */
type QuestionCar = Record<string, unknown> & { last_lap?: Record<string, unknown> }
export function answerDataFrom(frame: unknown, snapshot: unknown, nowMs: number = Date.now()): AnswerData {
  let fast = frame as Record<string, unknown> | null
  const standings = snapshot as { session?: Record<string, unknown>, cars?: QuestionCar[] } | null
  const gameStale = fast?.isFresh === false
  if (gameStale) fast = null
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
    stale: gameStale,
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
    box: boxData(fast?.tyreEngineer),
    damage: damageData(fast?.damage),
    rain: { now: rainLevel(fast?.rainIntensity), in10: rainLevel(fast?.rainIntensity10Min), in30: rainLevel(fast?.rainIntensity30Min) },
  }
}

/** SARA-RISPOSTA-02: the worst body zone and suspension corner (fast state's damage block), null when not read. */
function damageData(raw: unknown): AnswerData['damage'] {
  const d = raw as { body?: Record<string, { percentage?: unknown }>, suspension?: Record<string, { percentage?: unknown }> } | null
  if (!d || typeof d !== 'object') return null
  const worst = (zones: Record<string, { percentage?: unknown }> | undefined, ids: string[]) => {
    const values = ids.map(id => num(zones?.[id]?.percentage)).filter((v): v is number => v !== null)
    return values.length === ids.length ? Math.max(...values) : null
  }
  return { body: worst(d.body, ['front', 'rear', 'left', 'right']), suspension: worst(d.suspension, ['FL', 'FR', 'RL', 'RR']) }
}

/** ACC rain level 0-5; anything else is not known (never "dry"). */
function rainLevel(v: unknown): number | null {
  return typeof v === 'number' && Number.isInteger(v) && v >= 0 && v <= 5 ? v : null
}

/** PIP-807: Box for the spoken answers, from the fast state's tyre engineer (tyreEngineerViewModel). */
function boxData(raw: unknown): AnswerData['box'] {
  const e = raw as TyreEngineerViewModel | null | undefined
  if (!e || typeof e !== 'object') return null
  const plan = e.activePlan
  let nextStopInMin: number | null = null
  if (plan && plan.elapsed !== null && plan.nextIndex < plan.stops.length) {
    const left = plan.stops[plan.nextIndex]! * 60 - plan.elapsed
    if (left > 0) nextStopInMin = Math.ceil(left / 60)
  }
  return {
    stop: e.stop ? { fuelAddL: e.stop.fuelAddL, tyres: e.stop.tyres, repair: e.stop.repair } : null,
    stopSet: e.stopSet === true,
    stopWritten: e.stopWritten === true,
    applied: e.applied ? { fuelL: e.applied.fuelL, tyres: e.applied.tyres, repair: e.applied.repair } : null,
    nextStopInMin,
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
  speak: (text: string, current: (phase?: 'prepare') => boolean, trace: QuestionTrace, refresh?: () => Promise<string>,
    /** SARA-RISPOSTA-01 (Astra P2-04): told once the answer PLAYED - its words, and whether it was a fallback clip */
    played?: (said: string, fallback: boolean) => void) => void | Promise<void>
  record?: (row: QuestionTrace & { kind: 'voice_question', outcome: string, reason?: string, answer?: string }) => void
  startRecording?: () => Promise<MicRecording>
  /** PIP-807 (owner 16/12): radio squelch when the microphone is really open, and when it closes on release. */
  radioCue?: (kind: 'open' | 'close') => void
}) {
  let recording: { pending: Promise<MicRecording | null>, ready: boolean, opened?: boolean } | null = null
  const discard = (capture: typeof recording) => {
    void capture?.pending.then(mic => mic?.stop()).catch(() => {})
  }
  let askedIn: unknown = undefined                   // the session when the button was pressed (Sol 14/12)
  let answering = false
  let last: { lang: AnswerLang, intent: string } | null = null
  let demo: number | null = null
  const demoCurrent = (token: number) => voiceDemo.active && token === voiceDemo.generation &&
    demoStationary((opts.fast() ?? {}) as Parameters<typeof demoStationary>[0])
  let correlationId = ''
  const stage = (outcome: string, scenarioId?: string) =>
    {
      if (demo !== null && demoCurrent(demo)) {
        voiceDemo.status = outcome
        voiceDemo.level = 0
      }
      opts.record?.({ kind: 'voice_question', correlationId, scenarioId, outcome })
    }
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
      demo = voiceDemo.active ? voiceDemo.generation : null
      const token = demo, id = correlationId
      if (token !== null) {
        if (!demoCurrent(token)) { stage('demo_moving'); return }
        voiceDemo.id = id
        stage('demo_start')
      }
      const opening = opts.startRecording ? opts.startRecording() : startMicRecording(15, token === null ? undefined : level => {
        if (demoCurrent(token) && recording && correlationId === id) voiceDemo.level = level
      })
      const capture = { pending: opening.catch(() => null), ready: false, opened: false }
      recording = capture
      const settled = () => { capture.ready = true }
      void opening.then(mic => {
        settled()
        // The squelch says "speak now": only when the microphone is open and this press is still held.
        if (mic && !disposed && recording === capture && correlationId === id) { capture.opened = true; opts.radioCue?.('open'); opts.record?.({ kind: 'voice_question', correlationId: id, outcome: 'squelch_open' }) }
      }, settled)
      return
    }
    if (payload.id && payload.id !== correlationId) return
    if (payload?.phase === 'cancel') {                // (Sol 14/12: button unassigned, reader or wheel gone: never sent)
      const pending = recording
      recording = null
      discard(pending)
      if (pending && demo !== null) stage('demo_retry')
      return
    }
    if (payload?.phase !== 'stop' || !recording) return
    const capture = recording
    recording = null
    // PIP-807: the squelch counted in the diary (how often the radio is opened and closed)
    if (capture.opened) { opts.radioCue?.('close'); opts.record?.({ kind: 'voice_question', correlationId, outcome: 'squelch_close' }) }
    // Never hold the next press hostage to an unanswered device request. Allow
    // an already fulfilled promise to settle even for a same-turn press/release.
    if (!capture.ready) {
      const releasedId = correlationId
      await Promise.resolve()
      if (!capture.ready || disposed || recording || releasedId !== correlationId) {
        discard(capture)
        if (!disposed && releasedId === correlationId) stage('mic_open_pending')
        else if (!disposed) opts.record?.({ kind: 'voice_question', correlationId: releasedId, outcome: 'mic_open_pending' })
        return
      }
    }
    answering = true
    try {
      const mic = await capture.pending
      if (!mic) {
        stage('mic_unavailable')
        if (demo === null && !disposed && askedIn === opts.session()) await opts.speak(opts.lang() === 'it' ? 'Microfono non disponibile.' : 'Microphone not available.', () => !disposed, { correlationId })
        return
      }
      const pcm = await mic.stop()
      if (disposed) return
      if (demo !== null && !demoCurrent(demo)) { stage('demo_cancelled'); return }
      if (pcm.length < MIN_SPEECH_SAMPLES) { stage('too_short'); return }
      stage('captured')
      const lang = opts.lang(), session = opts.session()
      if (session !== askedIn) { stage('session_changed'); return }                   // asked in one session, released in the next: not answered
      if (lastSession !== session) { last = null; lastSession = session }   // "ripeti" never repeats another session
      // PIP-807 (Codex Sol 16/12): the demo never acts on Box - main is told, and acts only after a real press
      const res = await api?.voiceQuestionTranscribe?.({ pcmBase64: pcmToBase64(pcm), lang, id: correlationId, demo: demo !== null }).catch(() => null)
      if (disposed || opts.session() !== session) { last = null; return }  // another session: the answer is not true any more
      const scenarioId = res?.intent ?? undefined
      stage(res?.ok ? (scenarioId ? 'recognized' : 'unrecognized') : res?.error ?? 'failed', scenarioId)
      if (demo !== null) {
        const token = demo, id = correlationId
        const current = () => demoCurrent(token) && voiceDemo.id === id && opts.session() === session && opts.lang() === lang
        if (!current()) { stage('demo_cancelled'); return }
        if (!res?.ok || res.intent !== 'stops_left') { stage('demo_retry'); return }
        const fixed = answerQuestion('stops_left', answerDataFrom({ missingMandatoryPits: 2 }, null), lang)
        await opts.speak(fixed, current, { correlationId, scenarioId: 'demo_stops_left' })
        return
      }
      // SARA-RISPOSTA-01 (owner 16/12 night): the diary keeps the sentence said and, for "ancora non lo so", the datum
      // that was missing - recorded when it PLAYED (Astra P2-04: a prepared answer can still be replaced or dropped)
      const answered = (said: string, why: string) => opts.record?.({ kind: 'voice_question', correlationId,
        scenarioId, outcome: 'answered', reason: why, answer: said })
      // PIP-801 (owner 20/12): a Ctrl+K order was run by main exactly as its button; it never becomes a question or a
      // "ripeti" (Sol 21/12). Owner 21/12: Sara says its outcome in one sentence (silent when it was not the driver's press)
      if (res?.ok && res.intent && CTRLK_COMMANDS.has(res.intent)) {
        const said = ctrlkCommandAnswer(res.intent, res.ctrlk, lang)
        const reason = `ctrlk:${res.ctrlk?.outcome ?? 'none'}${res.ctrlk?.code ? `:${res.ctrlk.code}` : ''}`
        if (!said) { opts.record?.({ kind: 'voice_question', correlationId, scenarioId, outcome: 'ctrlk', reason }); return }
        await opts.speak(said, () => !disposed && opts.session() === session, { correlationId, scenarioId }, undefined,
          (spoken, fallback) => answered(spoken, fallback ? 'clip_error' : reason))
        return
      }
      // PIP-807: a Box command was run by main; the answer is its outcome, said once ("ripeti" never runs it again)
      if (res?.ok && res.intent && BOX_COMMANDS.has(res.intent)) {
        const said = boxCommandAnswer(res.box, lang)
        if (said) await opts.speak(said, () => !disposed && opts.session() === session, { correlationId, scenarioId }, undefined,
          (spoken, fallback) => answered(spoken, fallback ? 'clip_error' : `box:${res.box?.outcome ?? 'none'}`))
        return
      }
      const intent = res?.intent === 'repeat' ? (last?.lang === lang ? last.intent : null) : res?.intent
      let standings: unknown = null
      const sameSession = () => !disposed && opts.session() === session && opts.lang() === lang
      let missing: string | null = null
      const answer = () => {
        const out = answerWithReason(intent ?? null, answerDataFrom(opts.fast(), standings), lang)
        missing = out.missing
        return out.text
      }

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
      } : undefined, (spoken, fallback) => answered(spoken, fallback ? 'clip_error'
        : !live ? (res?.ok ? 'not_understood' : `failed:${res?.error ?? 'unknown'}`)
          : missing && spoken === text ? `unknown:${missing}` : 'ok'))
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

  function cancelDemo() {
    if (demo === null || !recording) return
    discard(recording)
    recording = null
    stage('demo_cancelled')
  }
  return { attach, onPhase, cancelDemo }
}
