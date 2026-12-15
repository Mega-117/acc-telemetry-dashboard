import { afterEach, expect, it, vi } from 'vitest'

const store = vi.hoisted(() => ({ readVoicePoints: vi.fn(), writeVoicePoints: vi.fn() }))
vi.mock('../../server/utils/devVoicePoints', () => store)
afterEach(() => vi.unstubAllGlobals())

it('keeps half seconds and historical offsets on the dev endpoint', async () => {
  const values = [-8, -5, -0.5, 0, 0.5, 5, 8]
  const points = values.map((timing_offset_sec, n) => ({ id: String(n), track: 'spa', timing_offset_sec }))
  store.readVoicePoints.mockResolvedValue({ points: points.map(({ id, track }) => ({ id, track })) })
  vi.stubGlobal('defineEventHandler', (handler: unknown) => handler)
  vi.stubGlobal('readBody', async () => ({ points }))
  const handler = (await import('../../server/api/dev/track-voice-points.post')).default
  await handler({} as never)
  expect(store.writeVoicePoints.mock.calls[0][0].points.map((p: any) => p.timing_offset_sec)).toEqual(values)
})
