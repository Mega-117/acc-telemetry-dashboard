/** PIP-793 (owner 13/12): iRacing has only Panoramica and Sessioni; its other sections are hidden. */
export const IRACING_SECTIONS = ['panoramica', 'sessioni'] as const
const sectionOf = (path: string) => path.split('/')[1] ?? ''
/** The tabs a game shows: all of them, iRacing only its sections. */
export function tabsForGame<T extends { id: string }>(tabs: T[], gameId: string | null): T[] {
  return gameId === 'iracing' ? tabs.filter(tab => (IRACING_SECTIONS as readonly string[]).includes(tab.id)) : tabs
}

/** Detail identities belong to one simulator; keep list sections, never map IDs. */
export function gameSwitchDestination(path: string, gameId: string | null = null): string | null {
  // Switching to iRacing from a section it does not have lands on Sessioni.
  if (gameId === 'iracing' && !(IRACING_SECTIONS as readonly string[]).includes(sectionOf(path))) return '/sessioni'
  if (/^\/sessioni\/[^/]+\/?$/.test(path)) return '/sessioni'
  if (/^\/piste\/[^/]+\/?$/.test(path)) return '/piste'
  return null
}
