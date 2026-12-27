// @vitest-environment jsdom
// List 18/12 point 9 (19/12) and Astra's review: the Dati page comes back on its last view at once, keeps what the pilot
// picks on a later reload, and never lets an older detail answer take the laps back.
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { flushPromises, mount } from '@vue/test-utils'
import { ref } from 'vue'

const mocks = vi.hoisted(() => ({ loadSessions: vi.fn(), detail: vi.fn(), local: vi.fn(), ready: null as any }))

vi.mock('~/composables/useFirebaseAuth', async () => {
  const { ref: r } = await import('vue')
  mocks.ready = r(true)
  return { useFirebaseAuth: () => ({ profileUser: r({ uid: 'u1' }), cloudSessionReady: mocks.ready }) }
})
vi.mock('~/composables/useTelemetryGateway', () => ({
  useTelemetryGateway: () => ({ loadSessions: mocks.loadSessions, getSessionDetail: mocks.detail, error: ref('') }),
}))
vi.mock('~/composables/useSessionLoader', () => ({ useSessionLoader: () => ({ loadFromLocalFiles: mocks.local }) }))

import DatiPage from '~/pages/dati.vue'
import { forgetDatiView } from '~/services/session-detail/datiPageMemory'

const meta = { date_start: '2026-12-19T10:00:00Z', track: 'donington', car: 'ferrari_296_gt3', session_type: 2, gameId: 'acc' }
const session = { sessionId: 's1', meta, summary: {} } as any
const lap = (n: number) => ({ lap_number: n, lap_time_ms: 90000 + n, valid: true })
const full = (laps: number) => ({ sessionId: 's1', meta, session_info: { avg_clean_lap: null }, stints: [{ stint_number: 1, summary: { best: null, avg_clean_lap: null }, laps: Array.from({ length: laps }, (_, i) => lap(i + 1)) }] })
const deferred = () => { let resolve!: (v: any) => void; const promise = new Promise(r => { resolve = r }); return { promise, resolve } }

beforeEach(() => {
  vi.stubGlobal('definePageMeta', vi.fn())
  vi.useFakeTimers({ toFake: ['setInterval', 'clearInterval'] })
  localStorage.clear()
  forgetDatiView()
  mocks.loadSessions.mockReset().mockResolvedValue([session])
  mocks.detail.mockReset()
  mocks.local.mockReset().mockResolvedValue([])
})
afterEach(() => { vi.useRealTimers(); vi.unstubAllGlobals() })

const opts = { global: { stubs: { NuxtLink: true, ClientOnly: true } } }

describe('Dati page memory', () => {
  it('opens the lap view even with a legacy Box preference and supports arrow keys', async () => {
    localStorage.setItem('rc:dati:tab', 'box')
    mocks.detail.mockResolvedValue(full(3))
    const page = mount(DatiPage, opts)
    try {
      await flushPromises()
      expect(page.find('[role="tablist"], [role="tab"]').exists()).toBe(false)
      expect(page.findAll('.tele-lap')).toHaveLength(3)
      window.dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowUp' }))
      await flushPromises()
      expect(page.get('.tele-lap.selected').element).toBe(page.findAll('.tele-lap')[1]!.element)
    } finally {
      page.unmount()
    }
  })

  it('shows refresh without a phantom historic session or empty stint', async () => {
    mocks.loadSessions.mockResolvedValue([])
    const page = mount(DatiPage, opts)
    await flushPromises()
    expect(page.find('.data-refresh').exists()).toBe(true)
    expect(page.find('.data-meta').exists()).toBe(false)
    expect(page.find('.data-stint').exists()).toBe(false)
    page.unmount()
  })

  it('comes back on its last view at once, before the detail is read again', async () => {
    mocks.detail.mockResolvedValueOnce(full(3))
    const first = mount(DatiPage, opts)
    await flushPromises()
    expect((first.vm as any).full?.stints[0].laps).toHaveLength(3)
    first.unmount()
    const pending = deferred()
    mocks.detail.mockReturnValueOnce(pending.promise)
    const again = mount(DatiPage, opts)
    expect((again.vm as any).full?.stints[0].laps).toHaveLength(3)       // the cached view, before any answer
    expect((again.vm as any).busy).toBe(false)
    pending.resolve(full(4))
    await flushPromises()
    expect((again.vm as any).full?.stints[0].laps).toHaveLength(4)       // refreshed in place
    again.unmount()
  })

  it('a later reload keeps the lap the pilot picked (Astra P1)', async () => {
    mocks.detail.mockResolvedValue(full(8))
    const first = mount(DatiPage, opts)
    await flushPromises()
    ;(first.vm as any).lapNumber = 5
    first.unmount()
    const again = mount(DatiPage, opts)
    await flushPromises()
    ;(again.vm as any).lapNumber = 8
    mocks.ready.value = false; await flushPromises()
    mocks.ready.value = true; await flushPromises()                       // the account-ready reload
    expect((again.vm as any).lapNumber).toBe(8)
    again.unmount()
  })

  it('the 10 s poll and the background refresh never put an older answer over a newer one (Astra P1)', async () => {
    mocks.detail.mockResolvedValueOnce(full(20))
    const first = mount(DatiPage, opts)
    await flushPromises()
    first.unmount()
    mocks.local.mockResolvedValue([session])                               // s1 is a local session: the poll reads it
    const slow = deferred()
    mocks.detail.mockReturnValueOnce(slow.promise)                         // the refresh on coming back: slow
    mocks.detail.mockResolvedValue(full(21))                               // any later read: newer
    const again = mount(DatiPage, opts)
    await flushPromises()
    const seen: number[] = []
    await vi.advanceTimersByTimeAsync(10_000)                              // the poll
    await flushPromises()
    seen.push((again.vm as any).full?.stints[0].laps.length)
    slow.resolve(full(20))
    await flushPromises()
    seen.push((again.vm as any).full?.stints[0].laps.length)
    await vi.advanceTimersByTimeAsync(10_000)
    await flushPromises()
    seen.push((again.vm as any).full?.stints[0].laps.length)
    // never back: once 21 laps are shown, never 20 again
    expect(seen.findIndex((n, k) => k > 0 && n < seen[k - 1])).toBe(-1)
    expect(seen.at(-1)).toBe(21)
    again.unmount()
  })
})
