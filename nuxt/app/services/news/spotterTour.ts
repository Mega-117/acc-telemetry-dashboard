// The walk of the small Ctrl+K in the window "Novità" (components/news/SpotterSettingsTour.vue): which view, which of its
// buttons is selected, which of the three steps is lit and for how long. The selection goes button by button, as the
// wheel's "next" does, and the settings stay on screen the longest (owner 22/12).
export type TourView = 'main' | 'alerts' | 'settings'
export interface TourFrame { step: 0 | 1 | 2, view: TourView, sel: number, ms: number, switched?: boolean }

export const ALERTS_BUTTON = 7               // Avvisi: the eighth button of the first view
export const SETTINGS_BUTTON = 5             // Impostazioni spotter: after the five alerts
const MOVE_MS = 260

const walk = (step: 1 | 2, view: TourView, to: number): TourFrame[] =>
  Array.from({ length: to + 1 }, (_, sel) => ({ step, view, sel, ms: sel === to ? 1300 : MOVE_MS }))

export const TOUR: readonly TourFrame[] = [
  { step: 0, view: 'main', sel: -1, ms: 1500 },
  ...walk(1, 'main', ALERTS_BUTTON),
  { step: 1, view: 'alerts', sel: 0, ms: 900 },
  ...walk(2, 'alerts', SETTINGS_BUTTON).slice(1),
  { step: 2, view: 'settings', sel: 0, ms: 1600 },
  { step: 2, view: 'settings', sel: 0, ms: 6000, switched: true },
]
/** Where each step lands when it is pressed: Ctrl+K open, Avvisi open, the settings. */
export const TOUR_STEP_START: readonly number[] = [
  0,
  TOUR.findIndex(f => f.view === 'alerts'),
  TOUR.findIndex(f => f.view === 'settings'),
]
