import { useAppNotifications } from './useAppNotifications'
import { useI18n } from '~/i18n'
import { PRODUCT } from '../../shared/productIdentity'
import { useVoiceLabRuntime } from './useVoiceLabRuntime'

const VOICE_LAB_PATH = '/dev-voice-lab'
const VOICE_LAB_MARKER = 'kokoro-voice-lab-active'
const KOKORO_IDLE_SHUTDOWN_MS = 10_000

let idleShutdownHandle: ReturnType<typeof setTimeout> | null = null

let closingNotice: number | null = null

function isVoiceLabPathActive() {
  if (typeof window === 'undefined') return false
  return window.location.pathname.replace(/\/+$/, '') === VOICE_LAB_PATH
}

export function useKokoroVoiceLabLifecycle() {
  const isVoiceLabActive = useState('kokoro-voice-lab-active', () => false)
  const workCount = useState('kokoro-voice-lab-work-count', () => 0)
  const { push, dismiss } = useAppNotifications()
  const { t } = useI18n()
  const voiceLabRuntime = useVoiceLabRuntime()

  function cancelShutdown() {
    if (closingNotice !== null) {
      dismiss(closingNotice)
      closingNotice = null
    }
    if (idleShutdownHandle !== null) {
      clearTimeout(idleShutdownHandle)
      idleShutdownHandle = null
    }
  }

  function isWorking() {
    return workCount.value > 0
  }

  function enterVoiceLab() {
    isVoiceLabActive.value = true
    if (typeof window !== 'undefined') sessionStorage.setItem(VOICE_LAB_MARKER, '1')
    cancelShutdown()
  }

  function scheduleShutdown(_reason = 'idle') {
    if (isVoiceLabActive.value || isVoiceLabPathActive() || isWorking()) return

    // The route watcher and the outgoing page can both report the same exit.
    if (idleShutdownHandle !== null) return
    closingNotice = push(t('refsEditor.engine.closing'), 'info')
    idleShutdownHandle = setTimeout(async () => {
      idleShutdownHandle = null
      closingNotice = null
      if (isVoiceLabActive.value || isVoiceLabPathActive() || isWorking()) return
      try {
        const result = await voiceLabRuntime.kokoroStop() as { status: string; message?: string }
        if (result.status === 'stopped' || result.status === 'already-stopped' || result.status === 'offline') {
          push(t('refsEditor.engine.closed'), 'success')
          return
        }
        if (result.status === 'skipped') {
          push(result.message || t('refsEditor.engine.kept', { app: PRODUCT.displayName }), 'info')
        }
      } catch (error: any) {
        push(t('refsEditor.engine.notClosed', { why: error?.data?.statusMessage || error?.message || t('refsEditor.error') }), 'error')
      }
    }, KOKORO_IDLE_SHUTDOWN_MS)
  }

  function leaveVoiceLab() {
    isVoiceLabActive.value = false
    if (typeof window !== 'undefined') sessionStorage.removeItem(VOICE_LAB_MARKER)
    if (isWorking()) return
    scheduleShutdown('leave')
  }

  function resumePendingLeaveIfNeeded() {
    if (typeof window === 'undefined') return
    if (isVoiceLabPathActive()) return
    if (sessionStorage.getItem(VOICE_LAB_MARKER) !== '1') return
    sessionStorage.removeItem(VOICE_LAB_MARKER)
    isVoiceLabActive.value = false
    scheduleShutdown('resume-leave')
  }

  function beginWork() {
    workCount.value += 1
    cancelShutdown()
  }

  function endWork() {
    workCount.value = Math.max(0, workCount.value - 1)
    if (!isVoiceLabActive.value && !isVoiceLabPathActive()) scheduleShutdown('work-complete')
  }

  return {
    beginWork,
    cancelShutdown,
    endWork,
    enterVoiceLab,
    leaveVoiceLab,
    resumePendingLeaveIfNeeded,
    scheduleShutdown,
  }
}
