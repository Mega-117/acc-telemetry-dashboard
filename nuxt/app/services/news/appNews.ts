// Window "Novità" (owner 21-22/12, approved draft): what is new in one version, shown once after the update.
// For the next version: change APP_NEWS_VERSION, the content of components/news/AppNews.vue and the texts in i18n (news.*).
/** The base version the texts talk about: 0.5.5-dev.8, 0.5.5-dev.9 and 0.5.5 are the same news. */
export const APP_NEWS_VERSION = '0.5.5'
/** One key per version: going back to an older one does not forget what was closed in the newer. */
export const APP_NEWS_SEEN_KEY = `rc:news-seen:${APP_NEWS_VERSION}`

/** PIP-817: "Nascondi" - the two buttons (Ctrl+K and top bar) go away until the news of another version. */
export const APP_NEWS_HIDDEN_KEY = `rc:news-hidden:${APP_NEWS_VERSION}`
export const APP_NEWS_NOTICED_KEY = `rc:news-noticed:${APP_NEWS_VERSION}`

export interface SuiteVersion { suite?: string | null, baseVersion?: string | null }

/** 0.5.5-dev.9 -> 0.5.5; null when it cannot be read or the two disagree (then the window never opens by itself). */
export function baseVersion(version: SuiteVersion | null | undefined): string | null {
  const installed = /^(\d+\.\d+\.\d+)(?:-dev(?:\.\d+)?)?$/.exec(String(version?.suite ?? ''))?.[1] ?? null
  return version?.baseVersion && version.baseVersion !== installed ? null : installed
}

/** Whether the window opens by itself: these news are of the installed version and this PC has not closed them yet. */
export function newsToShow(version: SuiteVersion | null | undefined, seen: boolean): boolean {
  return baseVersion(version) === APP_NEWS_VERSION && !seen
}
