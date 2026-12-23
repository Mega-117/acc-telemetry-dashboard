// PIP-801 (owner 14/12), PIP-813 (owner 21/12): push-to-talk in the spotter's audio window - press: record; release: the
// desktop app turns the recording into one of the fixed orders (local Whisper) and runs it; Sara says its outcome.
// Sol 14/12: the microphone always closes (release, time cap, page closed). Astra + Fable 21/12: a second order may be
// said while the first is still being written - each press keeps its own id and session, the desktop app runs them in turn.
import { failureAnswer, orderAnswer, type AnswerLang, type OrderOutcome } from '~/services/spotter/voiceAnswers'
import { FIXED } from '~/services/spotter/answerPieces'
import { voiceDemo, demoAnswer, demoMoving, demoPitwall, type HeardOrder } from '~/services/spotter/voiceDemo'
import { pcmToBase64, startMicRecording, type MicRecording } from '~/services/audio/micCapture'

interface QuestionPhase { phase?: string, id?: string, at?: number }
interface QuestionTrace { correlationId: string, scenarioId?: string }
export interface VoiceQuestionApi {
  onVoiceQuestionPhase?: (cb: (payload: QuestionPhase) => void) => () => void
  /** PIP-817: the question held open now is dropped, its button too. */
  voiceQuestionCancel?: (id: string) => Promise<boolean>
  voiceQuestionTranscribe?: (payload: { pcmBase64: string, lang: AnswerLang, id?: string, demo?: boolean }) => Promise<{ ok: boolean, intent?: string | null, bare?: boolean, litres?: number, minutes?: number, reason?: string | null, error?: string, box?: OrderOutcome, ctrlk?: OrderOutcome }>
}

const MIN_SPEECH_SAMPLES = 16000 * 0.3          // a press shorter than 0.3 s is not a question

export function useVoiceQuestions(opts: {
  api: () => VoiceQuestionApi | null | undefined
  lang: () => AnswerLang
  fast: () => unknown
  session: () => unknown
  speak: (text: string, current: () => boolean, trace: QuestionTrace,
    /** told once the answer PLAYED - its words, and whether it was a fallback clip */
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
  let demoAnswering = false                          // the Voice Lab demo shows one press at a time
  let demo: number | null = null
  const demoCurrent = (token: number) => voiceDemo.active && token === voiceDemo.generation &&
    !demoMoving((opts.fast() ?? {}) as Parameters<typeof demoMoving>[0])
  let correlationId = ''
  const stage = (outcome: string, scenarioId?: string, press: { id: string, demo: number | null } = { id: correlationId, demo }) =>
    {
      if (press.demo !== null && demoCurrent(press.demo)) {
        voiceDemo.status = outcome
        voiceDemo.level = 0
      }
      opts.record?.({ kind: 'voice_question', correlationId: press.id, scenarioId, outcome })
    }
  // with "press to open, press to close" the button stays open until told: the next press must be a new question
  const letGo = (id: string | undefined) => { if (id) void opts.api()?.voiceQuestionCancel?.(id)?.catch(() => false) }
  let disposed = false
  // PIP-816: the orders being done - "Ricevuto, applico." belongs to its press and is dropped once the outcome is there
  const running = new Map<string, { current: () => boolean, ackHeard: boolean }>()
  function acknowledge(id: string) {
    const order = running.get(id)
    if (!order || order.ackHeard) return
    void opts.speak(FIXED[opts.lang()].accepted, () => running.get(id) === order && !order.ackHeard && order.current(),
      { correlationId: `${id}:ack${++acks}`, scenarioId: 'order_accepted' }, () => {
        order.ackHeard = true
        opts.record?.({ kind: 'voice_question', correlationId: id, scenarioId: 'order_accepted', outcome: 'acknowledged' })
      })
  }
  let acks = 0

  async function onPhase(payload: QuestionPhase) {
    if (disposed || !payload?.phase) return
    if (payload.phase === 'accepted') { if (payload.id) acknowledge(payload.id); return }
    if (!['start', 'stop', 'cancel'].includes(payload.phase)) return
    opts.record?.({ kind: 'voice_question', correlationId: payload.id ?? correlationId, outcome: payload.phase })
    const api = opts.api()
    if (payload?.phase === 'start') {
      if (demoAnswering && voiceDemo.active) {
        opts.record?.({ kind: 'voice_question', correlationId: payload.id ?? correlationId, outcome: 'busy' })
        letGo(payload.id)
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
        if (!demoCurrent(token)) { stage('demo_moving'); letGo(id); return }
        voiceDemo.id = id
        voiceDemo.heard = null
        voiceDemo.said = ''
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
    // this press's own facts: the next one may start before its order is written
    const press = { id: correlationId, demo }, pressedIn = askedIn
    const tell = (outcome: string, scenarioId?: string) => stage(outcome, scenarioId, press)
    if (press.demo !== null) demoAnswering = true
    try {
      const mic = await capture.pending
      if (!mic) {
        tell('mic_unavailable')
        if (press.demo === null && !disposed && pressedIn === opts.session()) await opts.speak(FIXED[opts.lang()].mic, () => !disposed, { correlationId: press.id })
        return
      }
      const pcm = await mic.stop()
      if (disposed) return
      if (press.demo !== null && !demoCurrent(press.demo)) { tell('demo_cancelled'); return }
      if (pcm.length < MIN_SPEECH_SAMPLES) { tell('too_short'); return }
      tell('captured')
      const lang = opts.lang(), session = opts.session()
      // a rehearsal is of no session: the game may start or close meanwhile (Astra 23/12)
      const sameSession = () => press.demo !== null || opts.session() === session
      if (press.demo === null && session !== pressedIn) { tell('session_changed'); return }                   // asked in one session, released in the next: not answered
      running.set(press.id, { ackHeard: false, current: () => !disposed && opts.session() === session && opts.lang() === lang })
      // PIP-807 (Codex Sol 16/12): the demo never acts on Box - main is told, and acts only after a real press
      const res = await api?.voiceQuestionTranscribe?.({ pcmBase64: pcmToBase64(pcm), lang, id: press.id, demo: press.demo !== null }).catch(() => null)
        .finally(() => running.delete(press.id))
      if (disposed || !sameSession()) return  // another session: the answer is not true any more
      const scenarioId = res?.intent ?? undefined
      tell(res?.ok ? (scenarioId ? 'recognized' : 'unrecognized') : res?.error ?? 'failed', scenarioId)
      const current = () => !disposed && sameSession() && opts.lang() === lang
      if (press.demo !== null) {
        const token = press.demo, id = press.id
        const demoNow = () => demoCurrent(token) && voiceDemo.id === id && current()
        if (!demoNow()) { tell('demo_cancelled'); return }
        // PIP-817 (N5): any sentence of the lists gets the answer of an order done; nothing is written, main ran nothing
        if (res && !res.ok && (res.error === 'loading' || res.error === 'unavailable')) return        // its status is told above
        if (res?.ok && res.reason === 'silence') { tell('demo_silent'); return }
        const order: HeardOrder | null = res?.ok && res.intent ? { intent: demoPitwall(res.intent, res.bare === true), value: res.litres ?? res.minutes ?? null } : null
        const said = order ? demoAnswer(order, lang) : ''
        if (!said) { tell('demo_retry'); return }
        voiceDemo.heard = order
        voiceDemo.said = said
        if (order!.intent === 'ck_pitwall_open' || order!.intent === 'ck_pitwall_close') voiceDemo.pitwallOpen = order!.intent === 'ck_pitwall_open'
        await opts.speak(said, demoNow, { correlationId: press.id, scenarioId: 'demo_order' })
        return
      }
      // PIP-816 (owner 22/12): the key pressed by mistake, a breath, a noise - nobody spoke, so nobody answers
      if (res?.ok && res.reason === 'silence') { opts.record?.({ kind: 'voice_question', correlationId: press.id, outcome: 'silent', reason: 'nothing_said' }); return }
      const order = res?.box ?? res?.ctrlk
      // the same order said again while it is being done: a word only if the first "ricevuto" was never heard
      if (order?.outcome === 'repeated' && order.of) acknowledge(order.of)
      const understood = !!res?.ok && !!res.intent
      const said = res?.ok && res.intent ? orderAnswer(res.intent, order, lang) : failureAnswer(res?.error, lang)
      const reason = understood ? `${res?.ctrlk ? 'ctrlk' : 'box'}:${order?.outcome ?? 'none'}${order?.code ? `:${order.code}` : ''}`
        : res?.ok ? 'not_understood' : `failed:${res?.error ?? 'unknown'}`
      if (!said) { opts.record?.({ kind: 'voice_question', correlationId: press.id, scenarioId, outcome: 'silent', reason }); return }
      // recorded when it PLAYED (Astra P2-04 16/12: a prepared answer can still be replaced or dropped)
      const id = press.id
      await opts.speak(said, current, { correlationId: id, scenarioId }, (spoken, fallback) => opts.record?.({ kind: 'voice_question',
        correlationId: id, scenarioId, outcome: 'answered', reason: fallback ? 'clip_error' : reason, answer: spoken }))
    } catch {
      tell('failed')
    } finally {
      if (press.demo !== null) demoAnswering = false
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
    letGo(correlationId)
  }
  return { attach, onPhase, cancelDemo }
}
