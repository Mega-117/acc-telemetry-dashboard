// PIP-806 (owner 20/12): the queue of "I saved this race" signals for the assistants' relay - intention before the
// commit, sent after, a crash recovered at the next start-up, failures kept, never throwing, bounded.
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import {
  bindAssistantSignalUser, flushAssistantSignals, prepareAssistantSignal, resetAssistantSignalsForTests
} from '~/services/assistant/assistantSignals'

class MemoryStorage {
  map = new Map<string, string>()
  broken = false
  get length() { return this.map.size }
  key(i: number) { return [...this.map.keys()][i] ?? null }
  getItem(k: string) { return this.map.get(k) ?? null }
  setItem(k: string, v: string) { if (this.broken) throw new Error('QuotaExceededError'); this.map.set(k, v) }
  removeItem(k: string) { this.map.delete(k) }
}
let storage: MemoryStorage
let calls: Array<{ url: string, body: any, auth: string }>
let status: number[]
const user = (uid = 'u1') => ({ uid, getIdToken: vi.fn(async (force?: boolean) => (force ? `fresh-${uid}` : `tok-${uid}`)) })
const queued = () => [...storage.map.values()].map(v => JSON.parse(v))
/** Sign in and wait for the start-up reconciliation signal, then forget it. */
async function start(u: ReturnType<typeof user>) {
  bindAssistantSignalUser(u)
  await vi.waitFor(() => expect(calls.some(c => c.body.sync)).toBe(true))
  calls.length = 0
}

beforeEach(() => {
  storage = new MemoryStorage()
  vi.stubGlobal('localStorage', storage)
  calls = []; status = []
  vi.stubGlobal('fetch', vi.fn(async (url: string, init: any) => {
    calls.push({ url, body: JSON.parse(init.body), auth: init.headers.Authorization })
    return new Response(null, { status: status.shift() ?? 202 })
  }))
  resetAssistantSignalsForTests('https://relay.test')
})
afterEach(() => { vi.unstubAllGlobals(); vi.useRealTimers() })

describe('assistantSignals', () => {
  it('the intention is on disk before the save; sent only after it succeeded; nothing left', async () => {
    await start(user())
    const handle = prepareAssistantSignal('calendar', 'u1', ['race1'], 'u1')
    expect(queued()).toMatchObject([{ state: 'prepared', pilotUid: 'u1', raceIds: ['race1'] }])
    expect(calls).toHaveLength(0)
    handle.committed(); await flushAssistantSignals()
    expect(calls).toEqual([{ url: 'https://relay.test/signal', auth: 'Bearer tok-u1',
      body: expect.objectContaining({ v: 1, kind: 'calendar', pilotUid: 'u1', raceIds: ['race1'] }) }])
    expect(queued()).toHaveLength(0)
  })

  it('a failed save signals nothing', async () => {
    await start(user())
    prepareAssistantSignal('calendar', 'u1', ['r'], 'u1').failed()
    await flushAssistantSignals()
    expect(calls).toHaveLength(0)
    expect(queued()).toHaveLength(0)
  })

  it('a crash between save and send: the unsure intention is sent at the next start-up', async () => {
    vi.useFakeTimers(); vi.setSystemTime(new Date('2026-12-20T12:00:00Z'))
    prepareAssistantSignal('calendar', 'u1', ['crashed'], 'u1')              // the app died here
    vi.setSystemTime(new Date('2026-12-20T13:00:00Z'))
    resetAssistantSignalsForTests('https://relay.test')
    bindAssistantSignalUser(user()); await flushAssistantSignals(); await vi.waitFor(() => expect(calls.length).toBeGreaterThanOrEqual(2))
    expect(calls[0]!.body.raceIds).toEqual(['crashed'])
    expect(calls[1]!.body).toMatchObject({ sync: true, raceIds: [] })        // and one reconciliation per start
    expect(queued()).toHaveLength(0)
  })

  it('relay down or offline: everything kept for later; an expired token is refreshed once', async () => {
    await start(user())
    status = [503]
    prepareAssistantSignal('calendar', 'u1', ['r1'], 'u1').committed(); await flushAssistantSignals()
    expect(queued()).toHaveLength(1)
    status = [401, 202]
    await flushAssistantSignals()
    expect(calls.slice(-2).map(c => c.auth)).toEqual(['Bearer tok-u1', 'Bearer fresh-u1'])
    expect(queued()).toHaveLength(0)
    vi.stubGlobal('fetch', vi.fn(async () => { throw new TypeError('Failed to fetch') }))
    prepareAssistantSignal('calendar', 'u1', ['r2'], 'u1').committed(); await flushAssistantSignals()
    expect(queued()).toHaveLength(1)
  })

  it("another account's queue waits for that account (a coach's saves are sent by the coach)", async () => {
    await start(user('coach'))
    prepareAssistantSignal('calendar', 'pilot', ['r'], 'coach').committed()
    prepareAssistantSignal('calendar', 'pilot', ['x'], 'someone-else').committed()
    await flushAssistantSignals()
    expect(calls.map(c => [c.body.pilotUid, c.body.raceIds[0], c.auth])).toEqual([['pilot', 'r', 'Bearer tok-coach']])
    expect(queued().map(e => e.by)).toEqual(['someone-else'])
  })

  it('never throws (storage full or blocked) and never sends without a user, an id or races', async () => {
    storage.broken = true
    expect(() => prepareAssistantSignal('calendar', 'u1', ['r'], 'u1').committed()).not.toThrow()
    storage.broken = false
    prepareAssistantSignal('calendar', 'u1', [], 'u1').committed()
    prepareAssistantSignal('calendar', 'u1', ['r'], null).committed()
    await flushAssistantSignals()
    expect(calls).toHaveLength(0)
  })

  it('bounded: at most 200 kept, the oldest go first; older than 7 days dropped', async () => {
    vi.useFakeTimers(); vi.setSystemTime(new Date('2026-12-01T00:00:00Z'))
    for (let i = 0; i < 205; i += 1) prepareAssistantSignal('calendar', 'u1', [`r${i}`], 'u1')
    expect(queued()).toHaveLength(200)
    vi.setSystemTime(new Date('2026-12-20T00:00:00Z'))
    bindAssistantSignalUser(user()); await flushAssistantSignals()
    expect(queued()).toHaveLength(0)
    expect(calls.filter(c => !c.body.sync)).toHaveLength(0)
  })
})

describe('assistantSignals - review 20/12', () => {
  it('a save arriving while a send is in flight gets its own pass right after', async () => {
    await start(user())
    let release: () => void = () => {}
    const gate = new Promise<void>(r => { release = r })
    vi.stubGlobal('fetch', vi.fn(async (url: string, init: any) => {
      calls.push({ url, body: JSON.parse(init.body), auth: init.headers.Authorization })
      if (calls.length === 1) await gate
      return new Response(null, { status: 202 })
    }))
    prepareAssistantSignal('calendar', 'u1', ['A'], 'u1').committed()
    await vi.waitFor(() => expect(calls).toHaveLength(1))
    prepareAssistantSignal('calendar', 'u1', ['B'], 'u1').committed()      // arrives during A's send
    release()
    await vi.waitFor(() => expect(calls.map(c => c.body.raceIds[0])).toEqual(['A', 'B']))
    expect(queued()).toHaveLength(0)
  })

  it('relay down: retried by itself later (no new save needed), then the queue is empty', async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true })
    await start(user())
    status = [503]
    prepareAssistantSignal('calendar', 'u1', ['r'], 'u1').committed()
    await vi.waitFor(() => expect(calls).toHaveLength(1))
    expect(queued()).toHaveLength(1)
    await vi.advanceTimersByTimeAsync(31_000)
    await vi.waitFor(() => expect(queued()).toHaveLength(0))
    expect(calls).toHaveLength(2)
  })
})

describe('assistantSignals - review 21/12', () => {
  it('account switched during a failing send: the new account is flushed at once', async () => {
    await start(user('A'))
    // B already has a ready signal from an earlier run
    storage.setItem('rc-assistant-signal:b1', JSON.stringify({ v: 1, opId: 'b1', kind: 'calendar', pilotUid: 'B', raceIds: ['rb'], by: 'B', state: 'ready', at: Date.now() }))
    let release: () => void = () => {}
    const gate = new Promise<void>(r => { release = r })
    vi.stubGlobal('fetch', vi.fn(async (url: string, init: any) => {
      calls.push({ url, body: JSON.parse(init.body), auth: init.headers.Authorization })
      if (calls.length === 1) { await gate; return new Response(null, { status: 503 }) }   // A's send fails
      return new Response(null, { status: 202 })
    }))
    prepareAssistantSignal('calendar', 'A', ['ra'], 'A').committed()
    await vi.waitFor(() => expect(calls).toHaveLength(1))
    bindAssistantSignalUser(user('B'))                                       // switch while A's send is in flight
    release()
    await vi.waitFor(() => expect(calls.some(c => c.auth === 'Bearer tok-B' && c.body.raceIds?.[0] === 'rb')).toBe(true))
    expect(queued().map(e => e.by)).toEqual(['A'])                          // A's signal waits for A
  })

  it('the start-up check is asked again when the relay was down at start-up', async () => {
    status = [503]
    bindAssistantSignalUser(user())
    await vi.waitFor(() => expect(calls.filter(c => c.body.sync)).toHaveLength(1))
    await flushAssistantSignals()                                            // next chance (back online, window shown)
    await vi.waitFor(() => expect(calls.filter(c => c.body.sync)).toHaveLength(2))
    await flushAssistantSignals()                                            // went through: never asked again
    expect(calls.filter(c => c.body.sync)).toHaveLength(2)
  })
})
