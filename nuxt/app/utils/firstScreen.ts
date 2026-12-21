// PIP-728 (owner 21/12: "the spinner, then the Panoramica - never the spinner gone and nothing drawn"; reported on the
// installed app 08/12: the logo disappears, the black background with the red embers stays for seconds, then the
// page). The loading screen sits over the dashboard while it fades in, and was removed after its 700 ms fade whether
// the page was there or not: a page still preparing (async setup, fonts, code on a cold start) left the empty
// backdrop on screen. Now the loading screen holds its logo until Nuxt says the page finished rendering
// (`page:finish`), then fades: the hole cannot happen by construction. A start that never finished is recorded.

/** Longer than a page's own preparation limit (12 s, pagePreparation.ts), which then shows its error page. */
export const FIRST_PAGE_WAIT_MS = 15_000

/** One signal per app load: the first page finished rendering (set once, awaited with a limit). */
type Timers = { set: (fn: () => void, ms: number) => unknown, clear: (id: unknown) => void }
// plain functions, never `timers.set(...)`: Chromium refuses setTimeout called as a method of another object
// ("Illegal invocation"), which kept the loading screen up for ever in the first live test (21/12)
const browserTimers: Timers = { set: (fn, ms) => setTimeout(fn, ms), clear: id => clearTimeout(id as ReturnType<typeof setTimeout>) }
export function createFirstPageSignal(timers: Timers = browserTimers) {
  let finished = false
  const waiting = new Set<(value: boolean) => void>()
  return {
    get finished() { return finished },
    mark() {
      if (finished) return
      finished = true
      for (const resolve of waiting) resolve(true)
      waiting.clear()
    },
    /** The entry ended before its page (logout, lost session): who waits goes on at once, with false. */
    abandon() {
      for (const resolve of waiting) resolve(false)
      waiting.clear()
    },
    /** true when the page finished, false when the limit came first or the entry was abandoned. */
    wait(limitMs = FIRST_PAGE_WAIT_MS): Promise<boolean> {
      if (finished) return Promise.resolve(true)
      return new Promise((resolve) => {
        const { set, clear } = timers
        const done = (value: boolean) => { clear(timer); waiting.delete(done); resolve(value) }
        const timer = set(() => done(false), limitMs)
        waiting.add(done)
      })
    },
  }
}

/** The page is on screen: the dashboard viewport holds an element with a size, and nothing above it is transparent. */
export function firstPageVisible(doc: Document = document): boolean {
  const page = doc.querySelector('.dashboard-viewport')?.firstElementChild as HTMLElement | null
  if (!page || page.getBoundingClientRect().height <= 0) return false
  for (let el: HTMLElement | null = page; el; el = el.parentElement) {
    const style = doc.defaultView?.getComputedStyle(el)
    if (style && (style.visibility === 'hidden' || style.display === 'none' || Number(style.opacity) < 0.05)) return false
  }
  return true
}

/** Longest transition of an element (duration + delay), to end a CSS leave that a JS hook took over. */
export function transitionMs(el: Element): number {
  const style = el.ownerDocument.defaultView?.getComputedStyle(el)
  if (!style) return 0
  const list = (value: string) => value.split(',').map(v => (v.trim().endsWith('ms') ? parseFloat(v) : parseFloat(v) * 1000) || 0)
  const durations = list(style.transitionDuration), delays = list(style.transitionDelay)
  return Math.max(0, ...durations.map((d, i) => d + (delays[i % delays.length] ?? 0)))
}

/** Resolves true as soon as `check()` holds, false after `limitMs` (polled with timers: frames may not run hidden). */
export function waitUntil(check: () => boolean, limitMs: number, stepMs = 50): Promise<boolean> {
  return new Promise((resolve) => {
    const started = Date.now()
    const tick = () => {
      let ok = false
      try { ok = check() } catch { ok = false }
      if (ok) return resolve(true)
      if (Date.now() - started >= limitMs) return resolve(false)
      setTimeout(tick, stepMs)
    }
    tick()
  })
}
