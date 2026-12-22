// The window "Novità": opens by itself once per PC after the update, and from Impostazioni at any time.
// Seen = closed: a program closed with the window still open shows it again at the next start.
import { APP_NEWS_SEEN_KEY, APP_NEWS_VERSION, newsToShow, type SuiteVersion } from '~/services/news/appNews'
import { noteFeatureUse } from '~/services/usage/featureUseNote'

type Bridge = { localIdentityRole?: string, getSuiteVersion?: () => Promise<SuiteVersion | null> }

export function useAppNews() {
  const visible = useState<boolean>('app-news-visible', () => false)
  // This session's copy: the rule holds even when localStorage refuses every write.
  const seen = useState<string | null>('app-news-seen', () => {
    try { return window.localStorage.getItem(APP_NEWS_SEEN_KEY) } catch { return null }
  })

  const markSeen = () => {
    seen.value = APP_NEWS_VERSION
    try { window.localStorage.setItem(APP_NEWS_SEEN_KEY, APP_NEWS_VERSION) } catch { /* this session remembers */ }
  }

  /** Main window of the desktop program only. `free`: still nothing else open when the version has been read. */
  const showIfNew = async (free: () => boolean = () => true): Promise<boolean> => {
    const api = (window as Window & { electronAPI?: Bridge }).electronAPI
    if (visible.value || seen.value === APP_NEWS_VERSION || api?.localIdentityRole !== 'primary' || !api.getSuiteVersion) return false
    const version = await api.getSuiteVersion().catch(() => null)
    if (visible.value || !free() || !newsToShow(version, seen.value)) return false
    visible.value = true
    noteFeatureUse({ event: 'news.opened', reason: 1 })
    return true
  }

  const open = () => { visible.value = true; noteFeatureUse({ event: 'news.opened', reason: 2 }) }
  const close = () => { visible.value = false; markSeen() }

  return { visible, showIfNew, open, close, markSeen }
}
