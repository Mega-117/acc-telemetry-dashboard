// PIP-816 (rule S3, owner 22/12): Sara's stop question is said when the stop is on the screen; when the panel cannot show
// it (no pressures, Ctrl+K not there) it is said anyway after 3 s. Only one stop question is open at a time.
export const STOP_ASK_WAIT_MS = 3000
/** The panel and this window read the same call at slightly different moments: shown just before counts too. */
export const STOP_SHOWN_FRESH_MS = 1500

interface Clock { now: () => number, setTimer: (run: () => void, ms: number) => unknown, clearTimer: (timer: unknown) => void }
const realClock: Clock = { now: () => Date.now(), setTimer: (run, ms) => setTimeout(run, ms), clearTimer: timer => clearTimeout(timer as number) }

export function createStopAskWait(clock: Clock = realClock) {
  let shownAt = -Infinity
  const waiting = new Map<object, (how: 'on-screen') => void>()
  return {
    shown() {
      shownAt = clock.now()
      for (const release of [...waiting.values()]) release('on-screen')
    },
    say(run: (how: 'on-screen' | 'not-shown') => void) {
      if (clock.now() - shownAt <= STOP_SHOWN_FRESH_MS) { shownAt = -Infinity; run('on-screen'); return }
      const key = {}
      const go = (how: 'on-screen' | 'not-shown') => {
        if (!waiting.delete(key)) return
        clock.clearTimer(timer)
        if (how === 'on-screen') shownAt = -Infinity
        run(how)
      }
      waiting.set(key, go)
      const timer = clock.setTimer(() => go('not-shown'), STOP_ASK_WAIT_MS)
    },
  }
}
