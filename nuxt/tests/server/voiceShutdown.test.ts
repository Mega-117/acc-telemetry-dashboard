import { expect, it, vi } from 'vitest'
import { useKokoroVoiceLabLifecycle } from '~/composables/useKokoroVoiceLabLifecycle'
import { useAppNotifications } from '~/composables/useAppNotifications'

const stop = vi.hoisted(() => vi.fn(async () => ({ status: 'stopped' })))
vi.mock('~/composables/useVoiceLabRuntime', () => ({ useVoiceLabRuntime: () => ({ kokoroStop: stop }) }))
vi.mock('~/i18n', () => ({ useI18n: () => ({ t: (key: string) => key }) }))

it('announces one shutdown for route change and unmount and cancels the notice on return', async () => {
  vi.useFakeTimers()
  const states = new Map()
  vi.stubGlobal('useState', (key: string, init: () => unknown) => {
    if (!states.has(key)) states.set(key, { value: init() })
    return states.get(key)
  })
  const route = useKokoroVoiceLabLifecycle()
  const page = useKokoroVoiceLabLifecycle()
  const { notifications } = useAppNotifications()
  try {
    page.enterVoiceLab()
    route.leaveVoiceLab()
    await vi.advanceTimersByTimeAsync(250)
    page.leaveVoiceLab()
    expect(notifications.value.map(n => n.text)).toEqual(['refsEditor.engine.closing'])
    page.enterVoiceLab()
    expect(notifications.value).toHaveLength(0)
    await vi.advanceTimersByTimeAsync(10000)
    expect(stop).not.toHaveBeenCalled()
    route.leaveVoiceLab()
    await vi.advanceTimersByTimeAsync(250)
    page.leaveVoiceLab()
    await vi.advanceTimersByTimeAsync(9750)
    expect(stop).toHaveBeenCalledTimes(1)
    expect(notifications.value.map(n => n.text)).toEqual(['refsEditor.engine.closed'])
  } finally {
    route.cancelShutdown()
    vi.useRealTimers()
    vi.unstubAllGlobals()
  }
})
