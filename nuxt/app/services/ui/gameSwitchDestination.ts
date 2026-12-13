// PIP-793/794: each game shows only its own sections (declared by its module in the simulator registry).
import { ALL_SECTIONS } from '~/simulators/contracts'
import { simulatorById } from '~/simulators/registry'

const sectionOf = (path: string) => path.split('/')[1] ?? ''
const limited = (gameId: string | null) => {
  const m = simulatorById(gameId)
  return m && m.sections.length < ALL_SECTIONS.length ? m : null
}

/** The tabs a game shows: those of its module; a game with every section (ACC, EVO) or unknown keeps them all. */
export function tabsForGame<T extends { id: string }>(tabs: T[], gameId: string | null): T[] {
  const m = limited(gameId)
  return m ? tabs.filter(tab => (m.sections as readonly string[]).includes(tab.id)) : tabs
}

/** Detail identities belong to one simulator; keep list sections, never map IDs. */
export function gameSwitchDestination(path: string, gameId: string | null = null): string | null {
  // Switching to a game from a section it does not have lands on Sessioni.
  const m = limited(gameId)
  if (m && !(m.sections as readonly string[]).includes(sectionOf(path))) return '/sessioni'
  if (/^\/sessioni\/[^/]+\/?$/.test(path)) return '/sessioni'
  if (/^\/piste\/[^/]+\/?$/.test(path)) return '/piste'
  return null
}
