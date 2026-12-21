// PIP-728 (owner 21/12): a lap file on the PC is read once per app run; a failed read is tried again.
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { clearLapReadCache, noteLapFiles, readLapTraceCached } from '~/services/telemetry/lapReadCache'
import { setCacheOwnerUid } from '~/services/cache/cachePolicy'

beforeEach(() => { clearLapReadCache(); setCacheOwnerUid('A') })

describe('lap read cache', () => {
  it('the same lap twice: one read through the program', async () => {
    const bridge = { readLapTrace: vi.fn(async (id: string) => ({ id })) }
    expect(await readLapTraceCached(bridge, 'a')).toEqual({ id: 'a' })
    expect(await readLapTraceCached(bridge, 'a')).toEqual({ id: 'a' })
    await readLapTraceCached(bridge, 'b')
    expect(bridge.readLapTrace).toHaveBeenCalledTimes(2)
  })
  it('a failed read is not kept', async () => {
    const bridge = { readLapTrace: vi.fn().mockRejectedValueOnce(new Error('busy')).mockResolvedValue('ok') }
    await expect(readLapTraceCached(bridge, 'a')).rejects.toThrow('busy')
    expect(await readLapTraceCached(bridge, 'a')).toBe('ok')
  })
  it('another bridge is another memory', async () => {
    const one = { readLapTrace: vi.fn(async () => 1) }, two = { readLapTrace: vi.fn(async () => 2) }
    expect(await readLapTraceCached(one, 'x')).toBe(1)
    expect(await readLapTraceCached(two, 'x')).toBe(2)
  })
  it('keeps the newest 80 laps', async () => {
    const bridge = { readLapTrace: vi.fn(async (id: string) => id) }
    for (let i = 0; i < 81; i++) await readLapTraceCached(bridge, `l${i}`)
    await readLapTraceCached(bridge, 'l0')
    expect(bridge.readLapTrace).toHaveBeenCalledTimes(82)
  })
  // review 21/12 (A4): the memory is per account; after sign-out nothing is kept
  it('another account never gets a lap read under the previous one', async () => {
    const bridge = { readLapTrace: vi.fn(async (id: string) => `${id}-read-${bridge.readLapTrace.mock.calls.length}`) }
    expect(await readLapTraceCached(bridge, 'x')).toBe('x-read-1')
    setCacheOwnerUid('B')
    expect(await readLapTraceCached(bridge, 'x')).toBe('x-read-2')
  })
  it('signed out (no owner): read through the program, nothing kept', async () => {
    setCacheOwnerUid(null)
    const bridge = { readLapTrace: vi.fn(async () => 'v') }
    await readLapTraceCached(bridge, 'x'); await readLapTraceCached(bridge, 'x')
    expect(bridge.readLapTrace).toHaveBeenCalledTimes(2)
    setCacheOwnerUid('B')
    await readLapTraceCached(bridge, 'x')
    expect(bridge.readLapTrace).toHaveBeenCalledTimes(3)
  })
  // review 21/12 evening (Fable): the logger repairs a short lap in place (same name, new content) while the app is open
  it('a lap repaired since it was read is read again; an unchanged one is not', async () => {
    let content = 'short'
    const bridge = { readLapTrace: vi.fn(async (id: string) => `${id}-${content}`) }
    noteLapFiles(bridge, [{ id: 'x', version: 'v1' }, { id: 'y', version: 'w1' }])
    await readLapTraceCached(bridge, 'x'); await readLapTraceCached(bridge, 'y')
    noteLapFiles(bridge, [{ id: 'x', version: 'v1' }, { id: 'y', version: 'w1' }])
    expect(await readLapTraceCached(bridge, 'x')).toBe('x-short')
    expect(bridge.readLapTrace).toHaveBeenCalledTimes(2)
    content = 'whole'
    noteLapFiles(bridge, [{ id: 'x', version: 'v2' }, { id: 'y', version: 'w1' }])
    expect(await readLapTraceCached(bridge, 'x')).toBe('x-whole')
    expect(await readLapTraceCached(bridge, 'y')).toBe('y-short')
    expect(bridge.readLapTrace).toHaveBeenCalledTimes(3)
  })
  it('a program that does not tell the version (older Suite) keeps the memory as before', async () => {
    const bridge = { readLapTrace: vi.fn(async () => 1) }
    await readLapTraceCached(bridge, 'x'); noteLapFiles(bridge, [{ id: 'x' }]); await readLapTraceCached(bridge, 'x')
    expect(bridge.readLapTrace).toHaveBeenCalledTimes(1)
  })
})
