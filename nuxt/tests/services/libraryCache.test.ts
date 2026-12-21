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
  it('a stale list answers at once and is refreshed behind for the next open', async () => {
    listLibrary.mockResolvedValueOnce([{ libId: 'old' }]).mockResolvedValueOnce([{ libId: 'new' }])
    let t = 0
    await cachedListLibrary(where, deps, () => t)
    t = 11 * 60_000
    expect(await cachedListLibrary(where, deps, () => t)).toEqual([{ libId: 'old' }])
    await vi.waitFor(() => expect(listLibrary).toHaveBeenCalledTimes(2))
    await new Promise((r) => setTimeout(r, 0))
    expect(await cachedListLibrary(where, deps, () => t)).toEqual([{ libId: 'new' }])
  })
  it('another track or car is another list; a failed list is asked again', async () => {
    listLibrary.mockRejectedValueOnce(new Error('offline')).mockResolvedValue([])
    await expect(cachedListLibrary(where, deps)).rejects.toThrow('offline')
    await cachedListLibrary(where, deps)
    await cachedListLibrary({ ...where, car: 'bmw_m4_gt3' }, deps)
    expect(listLibrary).toHaveBeenCalledTimes(3)
  })
  it('a lap is fetched once; a failed lap is fetched again', async () => {
    fetchLibraryLap.mockRejectedValueOnce(new Error('x')).mockResolvedValue({ trace: 1, meta: {} })
    await expect(cachedFetchLibraryLap('l1', deps)).rejects.toThrow()
    await cachedFetchLibraryLap('l1', deps)
    await cachedFetchLibraryLap('l1', deps)
    expect(fetchLibraryLap).toHaveBeenCalledTimes(2)
  })
})
