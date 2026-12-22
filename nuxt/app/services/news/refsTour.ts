// Window "Novità" (owner 22/12): the references every driver has at Spa - their places on the lap, as shipped in the
// program's own track-voice-points.defaults.json. What Sara says there: i18n news.refs.says.
export const REFS_TRACK = { track: 'Spa', game: 'acc' } as const
// `say`: where the balloon opens, on the empty ground nearest to its point, so it never hides another number.
export type BalloonSide = 'left' | 'right' | 'down'
type ReferenceNumber = 1 | 2 | 3 | 4 | 5 | 6 | 7 | 8 | 9 | 10 | 11
const AT_SPA: ReadonlyArray<readonly [position: number, say: BalloonSide, lower?: number]> = [
  [0.99661, 'down'], [0.09727, 'left'], [0.24628, 'down'], [0.39126, 'right'], [0.44468, 'right'], [0.49777, 'left', 42],
  [0.60727, 'left', -16], [0.67851, 'right'], [0.71516, 'right'], [0.80715, 'left'], [0.92104, 'down'],
]
export const SPA_REFERENCES = AT_SPA.map(([position, say, lower = 0], i) => ({ n: (i + 1) as ReferenceNumber, position, say, lower }))
/** The dot runs to the next reference, then its words stay long enough to be read. */
export const RUN_MS = 900
export const REFS_TOUR = SPA_REFERENCES.map((_, step) => ({ step, ms: RUN_MS + 2600 }))

/** The way from one place on the lap to the next, always forward, over the finish line too. `t` 0-1. */
export function onTheWay(from: number, to: number, t: number): number {
  const eased = t < 0.5 ? 2 * t * t : 1 - (2 - 2 * t) ** 2 / 2
  return (from + (((to - from) % 1) + 1) % 1 * eased) % 1
}
