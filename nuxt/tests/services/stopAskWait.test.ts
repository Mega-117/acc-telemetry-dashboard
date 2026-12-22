import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { createStopAskWait, STOP_ASK_WAIT_MS } from '~/services/spotter/stopAskWait'

// PIP-816 (rule S3, owner 22/12): "La confermi?" is said with the stop on the screen, or after 3 s without it.
describe('createStopAskWait', () => {
  beforeEach(() => { vi.useFakeTimers() })
  afterEach(() => { vi.useRealTimers() })
  it('says it once, when the panel shows the stop', () => {
    const wait = createStopAskWait(); const said = vi.fn()
    wait.say(said)
    vi.advanceTimersByTime(800)
    expect(said).not.toHaveBeenCalled()
    wait.shown()
    vi.advanceTimersByTime(10_000)
    expect(said.mock.calls).toEqual([['on-screen']])
  })
  it('says it anyway after 3 s, and a panel arriving later says nothing more', () => {
    const wait = createStopAskWait(); const said = vi.fn()
    wait.say(said)
    vi.advanceTimersByTime(STOP_ASK_WAIT_MS)
    wait.shown()
    expect(said.mock.calls).toEqual([['not-shown']])
  })
  it('a panel seen just before the call counts, for one question only; an old one does not', () => {
    const wait = createStopAskWait(); const first = vi.fn(); const second = vi.fn()
    wait.shown()
    vi.advanceTimersByTime(500)
    wait.say(first)
    wait.say(second)
    expect(first).toHaveBeenCalledWith('on-screen')
    expect(second).not.toHaveBeenCalled()
    vi.advanceTimersByTime(STOP_ASK_WAIT_MS)
    wait.shown()
    vi.advanceTimersByTime(5000)
    const third = vi.fn()
    wait.say(third)
    expect(third).not.toHaveBeenCalled()
  })
})
