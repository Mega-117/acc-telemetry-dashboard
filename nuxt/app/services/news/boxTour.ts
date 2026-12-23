// What the small Box panel of the window "Novità" shows (components/news/BoxTour.vue), in the three moments of a race:
// the strategy proposed on the grid, the plan followed in the race (Ctrl+K → Box), the stop proposed and answered.
export type BoxTourView = 'grid' | 'main' | 'plan' | 'stop' | 'stopSet'
export interface BoxTourFrame {
  step: 0 | 1 | 2, view: BoxTourView, ms: number
  /** the selected button: a cell of Ctrl+K, or the panel's main button (0) */
  sel?: number
  /** Box is writing: the veil with the spinner */
  busy?: boolean
  done?: boolean
  /** minute of the race, on the plan's line */
  minute?: number
  says?: 'window' | 'ask' | 'yes' | 'set' | 'pit'
}
export const BOX_BUTTON = 5
export const STOP_MINUTE = 22
const WINDOW_SOON = 4, RACE = [2, WINDOW_SOON, 10, 15, 20]

export const BOX_TOUR: readonly BoxTourFrame[] = [
  { step: 0, view: 'grid', ms: 2600 },
  { step: 0, view: 'grid', sel: 0, ms: 1000 },
  { step: 0, view: 'grid', busy: true, ms: 1300 },
  { step: 0, view: 'grid', done: true, ms: 2000 },
  ...Array.from({ length: BOX_BUTTON + 1 }, (_, sel) => ({ step: 1 as const, view: 'main' as const, sel, ms: sel === BOX_BUTTON ? 1000 : 240 })),
  ...RACE.map((minute, i) => ({ step: 1 as const, view: 'plan' as const, minute, ms: minute === WINDOW_SOON ? 2600 : i === RACE.length - 1 ? 1600 : 800, ...(minute === WINDOW_SOON ? { says: 'window' as const } : {}) })),
  { step: 2, view: 'stop', says: 'ask', ms: 2800 },
  { step: 2, view: 'stop', says: 'yes', sel: 0, ms: 1600 },
  { step: 2, view: 'stop', says: 'yes', busy: true, ms: 1300 },
  { step: 2, view: 'stopSet', says: 'set', ms: 2200 },
  { step: 2, view: 'stopSet', says: 'pit', ms: 3000 },
]
export const BOX_TOUR_START: readonly number[] = [0, 1, 2].map(step => BOX_TOUR.findIndex(f => f.step === step))
/** With no motion: the proposal, the plan, the stop's question. */
export const BOX_TOUR_STILL: readonly number[] = [0, BOX_TOUR.findIndex(f => f.view === 'plan'), BOX_TOUR_START[2]!]

/** The film of Ctrl+K (PIP-817, rule N7): the same moments without the way to the panel - in a race it comes by itself. */
export const RACE_FILM: readonly BoxTourFrame[] = BOX_TOUR.filter(f => f.view !== 'main')
export const RACE_FILM_START: readonly number[] = [0, 1, 2].map(step => RACE_FILM.findIndex(f => f.step === step))
