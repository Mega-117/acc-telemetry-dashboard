// @vitest-environment jsdom
// PIP-823 (rule T5): on a phone the list of sessions grows while scrolling and is found again when going back.
import { flushPromises, mount } from '@vue/test-utils'
import { ref } from 'vue'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { setLocale } from '~/i18n'
import SessioniPage from '~/components/pages/SessioniPage.vue'
import ScrollArea from '~/components/ui/ScrollArea.vue'
import { useGameContext } from '~/composables/useGameContext'

setLocale('it')
const fake = vi.hoisted(() => ({ gateway: null as any, uid: null as any }))
vi.mock('~/composables/useTelemetryGateway', () => ({ useTelemetryGateway: () => fake.gateway }))
vi.mock('~/composables/usePilotContext', () => ({ usePilotContext: () => fake.uid }))

const row = (id: string) => ({ sessionId: id, meta: { date_start: now(), session_type: 2, car: 'ferrari_296_gt3', track: 'imola' }, summary: { laps: 4, lapsValid: 4, stintCount: 1 } })
const now = () => new Date(Date.now()).toISOString()
const PAGES: Record<string, string[][]> = { pilot: [['a1', 'a2'], ['a2', 'a3'], ['a4']], other: [['b1'], ['b2']] }
let seen: ((entries: unknown[]) => void)[] = []
let fail = false
const wrappers: ReturnType<typeof mount>[] = []
const ids = (w: ReturnType<typeof mount>) => w.findAll('.session-row').length
// jsdom has no layout: the list's own area is made to scroll, as in the browser.
let sized = false
const scrolls = (w: ReturnType<typeof mount>, top: number) => {
  sized = true
  Object.defineProperty(w.get('.sessions-scroll').element, 'scrollTop', { value: top, configurable: true })
}
vi.stubGlobal('scrollTo', () => {})
Object.defineProperty(HTMLElement.prototype, 'scrollHeight', { configurable: true, get(this: HTMLElement) { return sized && this.classList.contains('sessions-scroll') ? 2000 : 0 } })
const css = window.getComputedStyle.bind(window)
vi.spyOn(window, 'getComputedStyle').mockImplementation((el, pseudo) => el.classList.contains('sessions-scroll') ? { ...css(el, pseudo), overflowY: 'auto' } as CSSStyleDeclaration : css(el, pseudo))
const reachEnd = async () => { seen.at(-1)!([{ isIntersecting: true }]); await flushPromises() }

async function render() {
  const w = mount(SessioniPage, { attachTo: document.body, global: { components: { UiScrollArea: ScrollArea }, stubs: { UiPaginationControls: { template: '<i class="pager" />' }, LayoutPageContainer: { template: '<main><slot /></main>' } } } })
  wrappers.push(w); await flushPromises()
  return w
}
beforeEach(() => {
  seen = []; fail = false; sized = false
  vi.stubGlobal('useRuntimeConfig', () => ({ app: { baseURL: '/' } }))
  vi.stubGlobal('matchMedia', () => ({ matches: true, addEventListener: () => {}, removeEventListener: () => {} }))
  vi.stubGlobal('IntersectionObserver', class { constructor(cb: (e: unknown[]) => void) { seen.push(cb) } observe() {} disconnect() {} })
  HTMLElement.prototype.scrollTo = vi.fn() as never
  window.history.replaceState({}, '')
  useGameContext().selectGame('acc')
  fake.uid = ref('pilot')
  fake.gateway = {
    pagerSessions: ref([]), pagerIsOnline: ref(true), pagerError: ref(null),
    pagerState: ref({ loading: false, currentPage: 1, totalItems: 4, hasNext: true }),
    getSessionsPage: vi.fn(async (uid: string, _filters, page: number) => {
      if (fail) { fake.gateway.pagerError.value = 'offline'; return }
      fake.gateway.pagerError.value = null
      fake.gateway.pagerSessions.value = PAGES[uid]![page - 1]!.map(row)
      fake.gateway.pagerState.value = { ...fake.gateway.pagerState.value, currentPage: page, hasNext: page < PAGES[uid]!.length }
    }),
  }
})
afterEach(() => { wrappers.splice(0).forEach(w => w.unmount()); vi.unstubAllGlobals() })

describe('sessions on a phone', () => {
  it('resets the active session type without leaving the list', async () => {
    const w = await render()
    expect(w.find('.filters-reset').exists()).toBe(false)
    await w.get('.filters-toggle').trigger('click')
    expect(w.get('.session-filters').classes()).toContain('is-open')
    expect(w.get('.racing-filter-selects').classes()).toContain('is-open')
    expect(w.findAll('.racing-filter-tabs button').map(b => b.text())).toEqual(['Tutto', 'PROVE LIBERE', 'QUALIFICA', 'GARA'])
    await w.findAll('.racing-filter-tabs button')[3]!.trigger('click')
    await flushPromises()
    expect(w.get('.filters-toggle__count').text()).toBe('1')
    ;(w.get('.filters-reset').element as HTMLButtonElement).focus()
    await w.get('.filters-reset').trigger('click')
    await flushPromises()
    expect(w.findAll('.racing-filter-tabs button')[0]!.attributes('aria-pressed')).toBe('true')
    expect(w.find('.filters-reset').exists()).toBe(false)
    expect(document.activeElement).toBe(w.get('.racing-filter-tabs button').element)
    expect(ids(w)).toBe(2)
  })
  it('adds the next pages at the end of the list, each session once, and has no page numbers', async () => {
    const w = await render()
    expect(w.find('.pager').exists()).toBe(false)
    expect(ids(w)).toBe(2)
    await reachEnd()
    expect(ids(w)).toBe(3)
    expect(fake.gateway.getSessionsPage).toHaveBeenLastCalledWith('pilot', expect.anything(), 2, 25, false)
    await reachEnd()
    expect(ids(w)).toBe(4)
    expect(w.text()).toContain('4 di 4 sessioni')
    expect(w.find('.sessions-more button').exists()).toBe(false)
  })
  it('keeps the rows after an error and asks for the same page again', async () => {
    const w = await render(); fail = true
    await reachEnd()
    expect(ids(w)).toBe(2)
    const calls = fake.gateway.getSessionsPage.mock.calls.length
    await reachEnd()
    expect(fake.gateway.getSessionsPage).toHaveBeenCalledTimes(calls)
    fail = false
    await w.get('.sessions-more button').trigger('click'); await flushPromises()
    expect(fake.gateway.getSessionsPage).toHaveBeenLastCalledWith('pilot', expect.anything(), 2, 25, false)
    expect(ids(w)).toBe(3)
  })
  it('never mixes two pilots or two filters', async () => {
    const w = await render(); await reachEnd()
    expect(ids(w)).toBe(3)
    scrolls(w, 640)
    fake.uid.value = 'other'; await flushPromises()
    expect(ids(w)).toBe(1)
    expect(HTMLElement.prototype.scrollTo).toHaveBeenCalledWith({ top: 0, behavior: 'instant' })
    await reachEnd()
    expect(ids(w)).toBe(2)
    await w.findAll('.racing-filter-tabs button')[3]!.trigger('click'); await flushPromises()
    expect(ids(w)).toBe(1)
  })
  it('page 2 of "today" is the same list: the time of the click does not change', async () => {
    vi.useFakeTimers({ toFake: ['Date'], now: new Date('2026-12-26T10:00:00Z') })
    try {
      const w = await render()
      const period = w.findAll('.racing-filter-selects select').at(-1)!
      await period.setValue('today'); await flushPromises()
      const first = fake.gateway.getSessionsPage.mock.calls.at(-1)![1]
      expect(first.toDateIso).toBeTruthy()
      vi.setSystemTime(new Date('2026-12-26T10:05:00Z'))
      await w.get('.sessions-more button').trigger('click'); await flushPromises()
      const [, filters, page] = fake.gateway.getSessionsPage.mock.calls.at(-1)!
      expect(page).toBe(2)
      expect(filters).toEqual(first)
    } finally { vi.useRealTimers() }
  })
  it('does not show the rows of the pilot before while the new list is loading or failed', async () => {
    const w = await render(); fail = true
    fake.uid.value = 'other'; await flushPromises()
    expect(ids(w)).toBe(0)
  })
  it('going back from a session finds filters, rows and position again; any other way in starts from the top', async () => {
    const w = await render()
    await w.findAll('.racing-filter-tabs button')[3]!.trigger('click'); await flushPromises()
    await reachEnd()
    scrolls(w, 640)
    await w.findAll('.session-row')[2]!.trigger('click')
    w.unmount(); wrappers.length = 0
    window.history.replaceState({ forward: '/sessioni/a3?tab=telemetria' }, '')
    sized = true
    const back = await render()
    expect(ids(back)).toBe(3)
    expect(back.findAll('.racing-filter-tabs button')[3]!.attributes('aria-pressed')).toBe('true')
    expect(HTMLElement.prototype.scrollTo).toHaveBeenCalledWith({ top: 640, behavior: 'instant' })
    await back.findAll('.session-row')[2]!.trigger('click')
    back.unmount(); wrappers.length = 0
    window.history.replaceState({ forward: null }, '')
    const fresh = await render()
    expect(ids(fresh)).toBe(2)
    expect(fresh.findAll('.racing-filter-tabs button')[0]!.attributes('aria-pressed')).toBe('true')
  })
  // The coach's page on a phone: no area of its own scrolls, the document does.
  it('keeps and restores the position also when the whole page is what scrolls', async () => {
    const page = document.documentElement
    Object.defineProperty(document, 'scrollingElement', { configurable: true, value: page })
    Object.defineProperty(page, 'scrollTop', { configurable: true, value: 900 })
    const moved: unknown[] = []
    HTMLElement.prototype.scrollTo = vi.fn(function (this: HTMLElement, to: unknown) { if (this === page) moved.push(to) }) as never
    const w = await render()
    await w.findAll('.session-row')[1]!.trigger('click')
    w.unmount(); wrappers.length = 0; moved.length = 0
    window.history.replaceState({ forward: '/sessioni/a2' }, '')
    await render()
    expect(moved).toEqual([{ top: 900, behavior: 'instant' }])
  })
  it('"retry" starts again from the first page when the list found again could not be read', async () => {
    const w = await render(); await reachEnd(); await reachEnd()
    await w.findAll('.session-row')[3]!.trigger('click')
    w.unmount(); wrappers.length = 0
    window.history.replaceState({ forward: '/sessioni/a4' }, '')
    // Meanwhile the pager has started another list: page 1, nothing after it.
    fake.gateway.pagerState.value = { ...fake.gateway.pagerState.value, currentPage: 1, hasNext: false }
    fail = true
    const back = await render(); fail = false
    await back.get('.sessions-notice--error button').trigger('click'); await flushPromises()
    expect(fake.gateway.getSessionsPage).toHaveBeenLastCalledWith('pilot', expect.anything(), 1, 25, true)
    expect(ids(back)).toBe(2)
  })
})
