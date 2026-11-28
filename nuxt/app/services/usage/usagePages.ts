// PIP-778: which page of the app was opened, by name. Closed list, the same as the desktop
// collector and the Worker (usageCore TALLIES.page): any other route is not counted.
const PAGES: ReadonlyArray<[RegExp, string]> = [
  [/^\/(panoramica)?$/, 'panoramica'],
  [/^\/sessioni$/, 'sessioni'],
  [/^\/sessioni\/[^/]+$/, 'sessione'],
  [/^\/piste$/, 'piste'],
  [/^\/piste\/[^/]+$/, 'pista'],
  [/^\/statistiche$/, 'statistiche'],
  [/^\/dati$/, 'dati'],
  [/^\/giro$/, 'giro'],
  [/^\/hud$/, 'hud'],
  [/^\/pitwall$/, 'pitwall'],
  [/^\/spotter$/, 'spotter'],
  [/^\/profilo$/, 'profilo'],
  [/^\/impostazioni$/, 'impostazioni'],
  [/^\/piloti(\/[^/]+)?$/, 'piloti'],
]

export function usagePageName(path: string): string | null {
  const clean = (path.split(/[?#]/)[0] || '/').replace(/\/+$/, '') || '/'
  return PAGES.find(([pattern]) => pattern.test(clean))?.[1] ?? null
}
