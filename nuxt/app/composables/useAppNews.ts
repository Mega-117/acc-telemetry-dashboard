// The window "Novità": opens by itself once per PC after the update, and from Impostazioni at any time.
// Seen = closed: a program closed with the window still open shows it again at the next start. The dot of the two buttons
// goes as soon as it opens in front of the driver (PIP-817 N1).
import { APP_NEWS_HIDDEN_KEY, APP_NEWS_NOTICED_KEY, APP_NEWS_SEEN_KEY, APP_NEWS_VERSION, baseVersion, newsToShow, type SuiteVersion } from '~/services/news/appNews'
import { computed, onBeforeUnmount, onMounted } from 'vue'
import { noteFeatureUse } from '~/services/usage/featureUseNote'

type Bridge = { localIdentityRole?: string, getSuiteVersion?: () => Promise<SuiteVersion | null> }

/** The buttons "Novità" of Ctrl+K and of the desktop's top bar (PIP-817, rules N1-N2): two windows of one program, so what
 * is seen or hidden in one is told to the other by the browser's own storage event. */
export function useAppNewsButton() {
  const flag = (key: string) => { try { return window.localStorage.getItem(key) === '1' } catch { return false } }
  const { seen, noticed, markSeen } = useAppNews()
  const current = useState<boolean>('app-news-current', () => false)
  const hidden = useState<boolean>('app-news-hidden', () => flag(APP_NEWS_HIDDEN_KEY))
  const heard = (event: StorageEvent) => {
    if (event.newValue !== '1') return
    if (event.key === APP_NEWS_SEEN_KEY) seen.value = true
    if (event.key === APP_NEWS_NOTICED_KEY) noticed.value = true
    if (event.key === APP_NEWS_HIDDEN_KEY) hidden.value = true
  }
  onMounted(() => {
    window.addEventListener('storage', heard)
    const api = (window as Window & { electronAPI?: Bridge }).electronAPI
    void Promise.resolve(api?.getSuiteVersion?.()).then(v => { current.value = baseVersion(v) === APP_NEWS_VERSION }).catch(() => {})
  })
  onBeforeUnmount(() => window.removeEventListener('storage', heard))
  const hide = () => {
    markSeen()
    hidden.value = true
    try { window.localStorage.setItem(APP_NEWS_HIDDEN_KEY, '1') } catch { /* this session remembers */ }
  }
  // rule R1 (owner 23/12): the desktop's button is always there; "Nascondi" is only of Ctrl+K
  return { current, shown: computed(() => current.value && !hidden.value), dot: computed(() => !seen.value && !noticed.value), markSeen, hide }
}

export function useAppNews() {
  const visible = useState<boolean>('app-news-visible', () => false)
  // This session's copy: the rule holds even when localStorage refuses every write.
  const seen = useState<boolean>('app-news-seen', () => {
    try { return window.localStorage.getItem(APP_NEWS_SEEN_KEY) === '1' } catch { return false }
  })

  const markSeen = () => {
    seen.value = true
    try { window.localStorage.setItem(APP_NEWS_SEEN_KEY, '1') } catch { /* this session remembers */ }
  }

  const noticed = useState<boolean>('app-news-noticed', () => { try { return window.localStorage.getItem(APP_NEWS_NOTICED_KEY) === '1' } catch { return false } })
  const notice = () => {
    if (!visible.value) return
    if (document.visibilityState === 'hidden') { document.addEventListener('visibilitychange', notice, { once: true }); return }   // started in the tray
    noticed.value = true
    try { window.localStorage.setItem(APP_NEWS_NOTICED_KEY, '1') } catch { /* this session remembers */ }
  }

  /** Main window of the desktop program only. `free`: still nothing else open when the version has been read. */
  const showIfNew = async (free: () => boolean = () => true): Promise<boolean> => {
    const api = (window as Window & { electronAPI?: Bridge }).electronAPI
    if (visible.value || seen.value || api?.localIdentityRole !== 'primary' || !api.getSuiteVersion) return false
    const version = await api.getSuiteVersion().catch(() => null)
    if (visible.value || !free() || !newsToShow(version, seen.value)) return false
    visible.value = true
    notice()
    noteFeatureUse({ event: 'news.opened', reason: 1 })
    return true
  }

  const open = () => { visible.value = true; notice(); noteFeatureUse({ event: 'news.opened', reason: 2 }) }
  const close = () => { visible.value = false; markSeen() }
  /** Goes away without counting as seen: the account left, or the introduction takes its place. */
  const drop = () => { visible.value = false }

  return { visible, seen, noticed, showIfNew, open, close, drop, markSeen }
}
