// @vitest-environment jsdom
// PIP-728 (owner 21/12): the loading screen waits for the page; a start that never finished is told apart.
import { describe, expect, it, vi } from 'vitest'
import { createFirstPageSignal, firstPageVisible, transitionMs } from '~/utils/firstScreen'

describe('first page signal', () => {
  it('waits until the page finished; true at once when it already had', async () => {
    const signal = createFirstPageSignal()
    let got: boolean | null = null
    void signal.wait(1000).then(v => { got = v })
    await Promise.resolve()
    expect(got).toBeNull()
    signal.mark()
    await Promise.resolve(); await Promise.resolve()
    expect(got).toBe(true)
    await expect(signal.wait(1000)).resolves.toBe(true)
  })
  it('the limit says false (a start that never finished), and later marks do not throw', async () => {
    vi.useFakeTimers()
    const signal = createFirstPageSignal()
    const waiting = signal.wait(15_000)
    vi.advanceTimersByTime(15_000)
    await expect(waiting).resolves.toBe(false)
    expect(() => signal.mark()).not.toThrow()
    vi.useRealTimers()
  })
})

// review 21/12 evening (Astra): in the browser the session can end before the first page: the logo never stays on the login
it('an entry abandoned before its page frees who waits, at once', async () => {
  const signal = createFirstPageSignal()
  const waiting = signal.wait(15_000)
  signal.abandon()
  await expect(waiting).resolves.toBe(false)
  const { readFileSync } = await import('node:fs')
  expect(readFileSync(`${process.cwd()}/app/app.vue`, 'utf8')).toMatch(/if \(state !== 'dashboard'\) \{ leftDashboard\?\.\(\); firstPage\.abandon\(\) \}/)
})

describe('first page visible', () => {
  const setup = (html: string) => { document.body.innerHTML = html }
  it('no page, an empty viewport or a transparent ancestor is not visible', () => {
    setup('<main class="dashboard-viewport"></main>')
    expect(firstPageVisible()).toBe(false)
    setup('<div style="opacity:0"><main class="dashboard-viewport"><section>x</section></main></div>')
    vi.spyOn(HTMLElement.prototype, 'getBoundingClientRect').mockReturnValue({ height: 500 } as DOMRect)
    expect(firstPageVisible()).toBe(false)
  })
  it('a page with a size and nothing transparent above is visible', () => {
    setup('<main class="dashboard-viewport"><section>x</section></main>')
    vi.spyOn(HTMLElement.prototype, 'getBoundingClientRect').mockReturnValue({ height: 500 } as DOMRect)
    expect(firstPageVisible()).toBe(true)
  })
})

it('transition length is duration plus delay, the longest wins', () => {
  document.body.innerHTML = '<div id="t" style="transition-duration: 700ms, .2s; transition-delay: 200ms, 0s"></div>'
  expect(transitionMs(document.getElementById('t')!)).toBe(900)
})

it('app.vue holds the loading screen until the page finished and reports the start once', async () => {
  const { readFileSync } = await import('node:fs')
  const { join } = await import('node:path')
  const src = readFileSync(join(process.cwd(), 'app', 'app.vue'), 'utf8')
  expect(src).toMatch(/@leave="onShellLeave"/)
  expect(src).toMatch(/hook\('page:finish'/)
  expect(src).toMatch(/is-holding\.shell-motion-leave-active \.rc-boot__inner \{ opacity: 1; \}/)
  expect(src).toMatch(/reportFirstScreen\?\.\(\{ screen: 'dashboard', pageFinished: outcome === true, pageVisible: firstPageVisible\(\)/)
})

it('the timers are called as plain functions (Chromium refuses setTimeout called as a method: the loader stayed up)', async () => {
  const strict = {
    set(this: unknown, fn: () => void, ms: number) { if (this !== undefined) throw new TypeError('Illegal invocation'); return setTimeout(fn, ms) },
    clear(this: unknown, id: unknown) { if (this !== undefined) throw new TypeError('Illegal invocation'); clearTimeout(id as ReturnType<typeof setTimeout>) },
  }
  const signal = createFirstPageSignal(strict)
  const waiting = signal.wait(10)
  await expect(waiting).resolves.toBe(false)
})

it('waitUntil: true as soon as the check holds, false at the limit, a throwing check counts as not yet', async () => {
  const { waitUntil } = await import('~/utils/firstScreen')
  let n = 0
  await expect(waitUntil(() => ++n >= 3, 1000, 1)).resolves.toBe(true)
  await expect(waitUntil(() => { throw new Error('x') }, 20, 5)).resolves.toBe(false)
})

it('app.vue: an abandoned entry releases the hold at once and never reports; the browser loader waits for the page', async () => {
  const { readFileSync } = await import('node:fs')
  const { join } = await import('node:path')
  const src = readFileSync(join(process.cwd(), 'app', 'app.vue'), 'utf8')
  expect(src).toMatch(/if \(state !== 'dashboard'\) \{ leftDashboard\?\.\(\)/)
  expect(src).toMatch(/if \(outcome === 'left' \|\| signal !== firstPage \|\| firstScreenReported\) return/)
  expect(src).toMatch(/waitUntil\(\(\) => firstPageVisible\(\), 1500\)/)
  expect(src).toMatch(/firstPage\.wait\(\)\.catch\(\(\) => false\)\.then\(\(\) => dismissBootScreen\(\)\)/)
})
