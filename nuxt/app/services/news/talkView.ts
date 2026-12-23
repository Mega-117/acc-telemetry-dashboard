// PIP-817 (rules N4-N6, approved states of 23/12): what the card "Parla con lo spotter" shows. Pure: the key as the desktop
// app tells it, the rehearsal as the audio window tells it, and whether the car is stopped.
export interface TalkKey {
  binding: { deviceLabel?: string, key?: string, number?: number } | null
  /** press to open, press to close (a keyboard key always works so) */
  toggle: boolean
  wheel: boolean
  waiting: boolean
  last: { outcome: string, reason?: string } | null
}
export type TalkState = 'empty' | 'noWheel' | 'taken' | 'notSaved' | 'wait' | 'hold' | 'listen' | 'think' | 'answer' | 'again'
  | 'off' | 'unheard' | 'unknown' | 'mic' | 'loading' | 'broken' | 'moving' | 'noGame'
export type TalkTone = 'red' | 'yellow' | 'green' | 'grey'
export type TalkButton = 'set' | 'cancel' | 'change' | null

const REHEARSAL: Record<string, TalkState> = {
  demo_start: 'listen', captured: 'think', recognized: 'think', playback_ended: 'again',
  too_short: 'unheard', demo_silent: 'unheard', mic_open_pending: 'unheard', cancelled: 'unheard',
  demo_retry: 'unknown', unrecognized: 'unknown', mic_unavailable: 'mic', loading: 'loading',
  unavailable: 'broken', failed: 'broken', playback_error: 'broken', playback_timeout: 'broken', missing_phrase: 'broken', skipped: 'broken',
}
const LOOK: Record<TalkState, [TalkTone, TalkButton]> = {
  empty: ['red', 'set'], noWheel: ['red', 'set'], taken: ['yellow', 'change'], notSaved: ['red', 'change'], wait: ['yellow', 'cancel'],
  hold: ['yellow', 'change'], listen: ['yellow', null], think: ['yellow', null], answer: ['green', null], again: ['yellow', 'change'],
  unheard: ['yellow', 'change'], unknown: ['yellow', 'change'], mic: ['red', 'change'], loading: ['yellow', 'change'], broken: ['red', 'change'],
  off: ['grey', 'change'], moving: ['grey', 'change'], noGame: ['grey', 'change'],
}

export function talkView(key: TalkKey, rehearsal: { status: string, said: string, available: boolean }, car: { fresh: boolean, stationary: boolean }) {
  const look = (state: TalkState) => {
    const [tone, button] = LOOK[state]
    return { state, tone, button: button === 'change' && !key.binding ? 'set' as const : button }
  }
  if (key.waiting) return look('wait')
  // once the key is pressed for a rehearsal, or the car moves, what went wrong while choosing is past
  const state = REHEARSAL[rehearsal.status]
  const failed = !state && !rehearsal.said && (car.stationary || !key.binding) && key.last?.outcome === 'failed' ? key.last.reason : null
  if (failed === 'binding_conflict' || failed === 'capture_ambiguous') return look('taken')
  if (failed === 'settings_write_failed') return look('notSaved')
  if (!key.binding) return look(key.wheel ? 'empty' : 'noWheel')
  if (!car.stationary) return look(car.fresh ? 'moving' : 'noGame')
  // the voice does not listen here: a press would be a real order, so none is asked for
  if (!rehearsal.available) return look('off')
  // said but not finished yet: whatever step the voice is at
  if (rehearsal.said && state !== 'again' && state !== 'broken') return look('answer')
  return look(state ?? 'hold')
}

/** What the card asks the program. */
export interface TalkKeyApi {
  overlayTalkKeyGet?: () => Promise<TalkKey | null>
  overlayTalkKeyBegin?: () => Promise<TalkKey | null>
  overlayTalkKeyEnd?: (reason?: string) => Promise<TalkKey | null>
  onOverlayTalkKey?: (callback: (key: TalkKey) => void) => () => void
}
