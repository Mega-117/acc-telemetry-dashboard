// Owner 21/12: the pressure question is said only while stopped; main is told once it was really said (Astra 21/12).
import { describe, expect, it, vi } from 'vitest'
import { attachPressureAsk } from '~/services/spotter/pressureAskVoice'

function harness(canPlay = true) {
  let listener: ((e: unknown) => void) | null = null
  const api = { onPressureAsk: (cb: (e: unknown) => void) => { listener = cb; return () => { listener = null } }, pressureAskHeard: vi.fn(async () => ({ ok: true })) }
  const said: string[] = []
  let played: ((s: string, f: boolean) => void) | undefined
  const speak = vi.fn((text: string, _c: () => boolean, _ids: unknown, p?: (s: string, f: boolean) => void) => { said.push(text); played = p })
  const stop = attachPressureAsk(api, speak, () => canPlay, () => 'it')
  return { api, said, fire: (e: unknown) => listener?.(e), play: (fallback = false) => played?.('x', fallback), stop }
}

describe('pressure question', () => {
  it('said while stopped; heard reported only after a real clip', () => {
    const h = harness()
    h.fire({ planId: 'p1' })
    expect(h.said).toEqual(['La correzione pressioni è pronta. Vuoi che la applichi, sì o no?'])
    h.play(true)
    expect(h.api.pressureAskHeard).not.toHaveBeenCalled()
    h.play(false)
    expect(h.api.pressureAskHeard).toHaveBeenCalledWith('p1')
  })
  it('not said while moving or with a malformed event', () => {
    const h = harness(false)
    h.fire({ planId: 'p1' })
    h.fire({})
    expect(h.said).toEqual([])
  })
})
