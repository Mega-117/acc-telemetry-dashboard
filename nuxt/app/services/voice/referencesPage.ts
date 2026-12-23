// PIP-817 (rules N8-N10): the references page belongs to every driver - on this machine's dev server and in the
// installed program, never on the online site, where nothing could be saved.
export const REFERENCES_DEMO_LINK = '/dev-voice-lab?section=references&demo=1'
/** The page already open keeps its track, its open reference and the text being written: only the demonstration is asked. */
export function referencesDemoLink(route: { path: string, query: Record<string, unknown> }) {
  return route.path.replace(/\/+$/, '').endsWith('/dev-voice-lab') ? { path: route.path, query: { ...route.query, demo: '1' } } : REFERENCES_DEMO_LINK
}
/** The key of a page in the program's window: everything in its address, but the demonstration asked - never a new page for it. */
export function pageKey(route: { fullPath: string }): string {
  return route.fullPath.replace(/([?&])demo=1(&|$)/, (_, before, after) => after ? before : '')
}
export function hasReferencesPage(): boolean {
  return import.meta.env.DEV || useRuntimeConfig().public.desktopUiContract === 1
}
