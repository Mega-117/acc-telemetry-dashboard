// Window "Novità" (owner 21-22/12, approved draft): what is new in one version, shown once after the update.
// For the next version: change APP_NEWS_VERSION and the texts in i18n (news.*); nothing else.
import type { TranslationKey } from '~/i18n'

/** The base version the texts talk about: 0.5.5-dev.8, 0.5.5-dev.9 and 0.5.5 are the same news. */
export const APP_NEWS_VERSION = '0.5.5'
export const APP_NEWS_SEEN_KEY = 'rc:news-seen'

export interface NewsItem { lead: TranslationKey, text?: TranslationKey }
export const APP_NEWS: readonly { title: TranslationKey, items: readonly NewsItem[] }[] = [
  { title: 'news.sara.title', items: [
    { lead: 'news.sara.warnLead', text: 'news.sara.warn' },
    { lead: 'news.sara.stopLead', text: 'news.sara.stop' },
    { lead: 'news.sara.sideLead', text: 'news.sara.side' },
    { lead: 'news.sara.talkLead', text: 'news.sara.talk' },
  ] },
  { title: 'news.box.title', items: [
    { lead: 'news.box.gridLead', text: 'news.box.grid' },
    { lead: 'news.box.raceLead', text: 'news.box.race' },
    { lead: 'news.box.nowLead', text: 'news.box.now' },
  ] },
  { title: 'news.tyres.title', items: [
    { lead: 'news.tyres.pressureLead', text: 'news.tyres.pressure' },
    { lead: 'news.tyres.fuelLead', text: 'news.tyres.fuel' },
  ] },
  { title: 'news.program.title', items: [
    { lead: 'news.program.updateLead', text: 'news.program.update' },
    { lead: 'news.program.fastLead' },
    { lead: 'news.program.evoLead', text: 'news.program.evo' },
    { lead: 'news.program.overlayLead', text: 'news.program.overlay' },
  ] },
]

export interface SuiteVersion { suite?: string | null, baseVersion?: string | null }

/** 0.5.5-dev.9 -> 0.5.5; null when it cannot be read (then the window never opens by itself). */
export function baseVersion(version: SuiteVersion | null | undefined): string | null {
  return /^\d+\.\d+\.\d+/.exec(String(version?.baseVersion || version?.suite || ''))?.[0] ?? null
}

/** Whether the window opens by itself: these news are of the installed version and this PC has not closed them yet. */
export function newsToShow(version: SuiteVersion | null | undefined, seen: string | null): boolean {
  return baseVersion(version) === APP_NEWS_VERSION && seen !== APP_NEWS_VERSION
}
