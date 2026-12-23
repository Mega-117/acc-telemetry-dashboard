// Developer tools never ship in the installed desktop bundle (Engineering
// Principle 4). The Voice Lab does (owner 23/12, PIP-817): drivers make their references there; its other tools are for admins only.
export const DESKTOP_KEPT_DEV_ROUTES: string[] = ['/dev-voice-lab']

export function isDesktopExcludedRoute(path: string): boolean {
  if (DESKTOP_KEPT_DEV_ROUTES.includes(path)) return false
  return path === '/dev' || path.startsWith('/dev-') || path.startsWith('/dev/')
}

// Pages that exist only while Nuxt runs in development on this machine (owner 06/12, PIP-786): not in the installer,
// not on the online site, not in any build - the Box panel gallery with fake data. The Voice Lab is missing only online,
// where nothing could be saved.
export const DEV_SERVER_ONLY_ROUTES = ['/dev-box-panel', '/dev-voice-lab']

export function removeDevServerOnlyPages<T extends { path: string }>(pages: T[], desktopBundle = false): void {
  for (let index = pages.length - 1; index >= 0; index -= 1) {
    const { path } = pages[index]!
    if (DEV_SERVER_ONLY_ROUTES.includes(path) && !(desktopBundle && DESKTOP_KEPT_DEV_ROUTES.includes(path))) pages.splice(index, 1)
  }
}

export function removeDesktopExcludedPages<T extends { path: string }>(pages: T[]): void {
  for (let index = pages.length - 1; index >= 0; index -= 1) {
    if (isDesktopExcludedRoute(pages[index]!.path)) pages.splice(index, 1)
  }
}
