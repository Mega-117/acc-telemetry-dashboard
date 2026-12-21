// PIP-728 (owner 21/12): the shared library is asked once per track and car while fresh, its laps once ever.
import { beforeEach, describe, expect, it, vi } from 'vitest'

const listLibrary = vi.fn()
const fetchLibraryLap = vi.fn()
vi.mock('~/services/telemetry/lapsArchiveClient', () => ({ listLibrary: (...a: unknown[]) => listLibrary(...a), fetchLibraryLap: (...a: unknown[]) => fetchLibraryLap(...a) }))
const { cachedFetchLibraryLap, cachedListLibrary, clearLibraryCache } = await import('~/services/telemetry/libraryCache')

const where = { game: 'acc', track: 'donington', car: 'ferrari_296_gt3', variant: null }
const deps = {} as never
beforeEach(() => { clearLibraryCache(); listLibrary.mockReset(); fetchLibraryLap.mockReset() })

describe('library cache', () => {
  it('the list: one request for two asks at once, then answered from memory while fresh', async () => {
    listLibrary.mockResolvedValue([{ libId: 'a' }])
    let t = 0
    const [a, b] = await Promise.all([cachedListLibrary(where, deps, () => t), cachedListLibrary(where, deps, () => t)])
    expect(a).toEqual([{ libId: 'a' }]); expect(b).toBe(a)
    t = 9 * 60_000
    expect(await cachedListLibrary(where, deps, () => t)).toBe(a)
    expect(listLibrary).toHaveBeenCalledTimes(1)
  })
  it('a list older than 10 minutes is never shown: the next open waits for the server (review 21/12)', async () => {
    listLibrary.mockResolvedValueOnce([{ libId: 'old' }]).mockResolvedValueOnce([{ libId: 'new' }])
    let t = 0
    await cachedListLibrary(where, deps, () => t)
    t = 10 * 60_000
    expect(await cachedListLibrary(where, deps, () => t)).toEqual([{ libId: 'old' }]) // exactly 10 min: still fresh
    t = 10 * 60_000 + 1
    expect(await cachedListLibrary(where, deps, () => t)).toEqual([{ libId: 'new' }])
    expect(listLibrary).toHaveBeenCalledTimes(2)
  })
  it('a failed refresh never falls back to the old list', async () => {
    listLibrary.mockResolvedValueOnce([{ libId: 'old' }]).mockRejectedValueOnce(new Error('offline')).mockResolvedValueOnce([{ libId: 'n' }])
    let t = 0
    await cachedListLibrary(where, deps, () => t)
    t = 11 * 60_000
    await expect(cachedListLibrary(where, deps, () => t)).rejects.toThrow('offline')
    expect(await cachedListLibrary(where, deps, () => t)).toEqual([{ libId: 'n' }])
  })
  it('another track or car is another list; a failed list is asked again', async () => {
    listLibrary.mockRejectedValueOnce(new Error('offline')).mockResolvedValue([])
    await expect(cachedListLibrary(where, deps)).rejects.toThrow('offline')
    await cachedListLibrary(where, deps)
    await cachedListLibrary({ ...where, car: 'bmw_m4_gt3' }, deps)
    expect(listLibrary).toHaveBeenCalledTimes(3)
  })
  it('a lap offered by a fresh list is fetched once; a failed lap is fetched again', async () => {
    listLibrary.mockResolvedValue([{ libId: 'l1' }])
    await cachedListLibrary(where, deps)
    fetchLibraryLap.mockRejectedValueOnce(new Error('x')).mockResolvedValue({ trace: 1, meta: {} })
    await expect(cachedFetchLibraryLap('l1', deps)).rejects.toThrow()
    await cachedFetchLibraryLap('l1', deps)
    await cachedFetchLibraryLap('l1', deps)
    expect(fetchLibraryLap).toHaveBeenCalledTimes(2)
  })
  it('a lap no longer offered (withdrawn or replaced) is asked to the server again, never served from memory', async () => {
    let t = 0
    listLibrary.mockResolvedValueOnce([{ libId: 'x' }]).mockResolvedValueOnce([{ libId: 'y' }])
    await cachedListLibrary(where, deps, () => t)
    fetchLibraryLap.mockResolvedValue({ trace: 1, meta: {} })
    await cachedFetchLibraryLap('x', deps, () => t)
    t = 11 * 60_000
    await cachedListLibrary(where, deps, () => t)                         // the fresh list has y, not x
    fetchLibraryLap.mockRejectedValueOnce(new Error('not-found'))
    await expect(cachedFetchLibraryLap('x', deps, () => t)).rejects.toThrow('not-found')
  })
  it('a lap whose list went stale is not served from memory', async () => {
    let t = 0
    listLibrary.mockResolvedValue([{ libId: 'x' }])
    await cachedListLibrary(where, deps, () => t)
    fetchLibraryLap.mockResolvedValue({ trace: 1, meta: {} })
    await cachedFetchLibraryLap('x', deps, () => t)
    t = 11 * 60_000
    await cachedFetchLibraryLap('x', deps, () => t)
    expect(fetchLibraryLap).toHaveBeenCalledTimes(2)
  })
  it('account change: an answer asked before it never fills the memory of the new account', async () => {
    let resolveOld: (v: unknown) => void = () => {}
    listLibrary.mockImplementationOnce(() => new Promise(r => { resolveOld = r })).mockResolvedValueOnce([{ libId: 'B' }])
    const old = cachedListLibrary(where, deps)
    clearLibraryCache()                                                    // sign-out / another account
    const mine = cachedListLibrary(where, deps)                            // the new account asks: its own request
    resolveOld([{ libId: 'A' }]); await old
    expect(await mine).toEqual([{ libId: 'B' }])
    expect(await cachedListLibrary(where, deps)).toEqual([{ libId: 'B' }])
    expect(listLibrary).toHaveBeenCalledTimes(2)
  })
  it('at most 32 lists: the least used go first', async () => {
    listLibrary.mockResolvedValue([])
    for (let i = 0; i < 33; i++) await cachedListLibrary({ ...where, car: `c${i}` }, deps)
    await cachedListLibrary({ ...where, car: 'c32' }, deps)
    expect(listLibrary).toHaveBeenCalledTimes(33)
    await cachedListLibrary({ ...where, car: 'c0' }, deps)              // evicted: asked again
    expect(listLibrary).toHaveBeenCalledTimes(34)
  })
})
