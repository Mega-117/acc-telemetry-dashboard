// Developer tools never ship in the installed desktop bundle (Engineering
// Principle 4). Driver playback uses shipped clips independently.
export const DESKTOP_KEPT_DEV_ROUTES: string[] = []

export function isDesktopExcludedRoute(path: string): boolean {
  if (DESKTOP_KEPT_DEV_ROUTES.includes(path)) return false
  return path === '/dev' || path.startsWith('/dev-') || path.startsWith('/dev/')
}

// Pages that exist only while Nuxt runs in development on this machine (owner 06/12, PIP-786): not in the installer,
// not on the online site, not in any build - the Box panel gallery with fake data.
export const DEV_SERVER_ONLY_ROUTES = ['/dev-box-panel', '/dev-voice-lab']

export function removeDevServerOnlyPages<T extends { path: string }>(pages: T[]): void {
  for (let index = pages.length - 1; index >= 0; index -= 1) {
    if (DEV_SERVER_ONLY_ROUTES.includes(pages[index]!.path)) pages.splice(index, 1)
  }
}

export function removeDesktopExcludedPages<T extends { path: string }>(pages: T[]): void {
  for (let index = pages.length - 1; index >= 0; index -= 1) {
    if (isDesktopExcludedRoute(pages[index]!.path)) pages.splice(index, 1)
  }
}
