// PIP-728 (owner 21/12): a lap file on the PC is read once per app run; a failed read is tried again.
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { clearLapReadCache, readLapTraceCached } from '~/services/telemetry/lapReadCache'

beforeEach(() => clearLapReadCache())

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
})
