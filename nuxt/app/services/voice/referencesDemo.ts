// PIP-817 (rule N10): the timetable of the demonstration on the references page, in seconds. Pure: the component draws it
// over the real elements, the page shows the scene; nothing of it is ever saved.
export interface DemoScene { made: boolean, editing: boolean, typed: number, listening: boolean, saved: boolean }
export type DemoTarget = 'track' | 'map' | 'point' | 'phrase' | 'listen' | 'save' | 'editor' | 'row' | 'away'

// Owner 23/12 (rule R10): slow enough to read - after what each step does there are two seconds of rest.
export const DEMO_END = 19.4
export const DEMO_STEPS = [
  { from: 0.5, to: 4.8, target: 'track', text: 'track' },
  { from: 4.8, to: 9.0, target: 'map', text: 'tap' },
  { from: 9.0, to: 17.6, target: 'editor', text: 'write' },
] as const
export const DEMO_CLICKS: readonly number[] = [2.4, 6.6, 13.0, 15.9]
/** Where the hand is: it leaves the box while the words are being written. */
export const DEMO_HAND: ReadonlyArray<readonly [at: number, target: DemoTarget]> = [
  [0.8, 'away'], [2.0, 'track'], [4.9, 'track'], [6.2, 'point'], [9.2, 'point'], [9.9, 'phrase'], [12.1, 'phrase'], [12.7, 'listen'],
  [14.8, 'listen'], [15.5, 'save'], [17.6, 'save'], [18.3, 'away'],
]
/** With no motion: one still picture for each step, then the end. */
export const DEMO_STILLS: readonly number[] = [2.9, 7.4, 12.5]
export const STILL_MS = 6400

export function demoScene(t: number): DemoScene {
  return {
    made: t >= 6.65, editing: t >= 6.9 && t < 17.6, typed: Math.min(1, Math.max(0, (t - 10) / 2.1)),
    listening: t >= 13.05 && t < 15.2, saved: t >= 15.95,
  }
}

export interface Box { x: number, y: number, w: number, h: number }
/** The callout beside its target, on the first side with room; `side` 0 = no room beside: over the target, no arrow. */
export function calloutPlace(target: Box, size: { w: number, h: number }, view: { w: number, h: number }): { x: number, y: number, side: -1 | 0 | 1 } {
  const gap = 64, edge = 16
  const y = Math.min(Math.max(target.y + target.h / 2 - size.h / 2, 60), view.h - size.h - edge)
  if (target.x + target.w + gap + size.w + edge <= view.w) return { x: target.x + target.w + gap, y, side: 1 }
  if (target.x - gap - size.w >= edge) return { x: target.x - gap - size.w, y, side: -1 }
  const below = target.y + target.h + 24
  return { x: Math.max(edge, Math.min(view.w - size.w - edge, target.x + target.w / 2 - size.w / 2)), side: 0,
    y: below + size.h + edge <= view.h ? below : target.y - size.h - 24 >= 60 ? target.y - size.h - 24 : view.h - size.h - edge }
}
