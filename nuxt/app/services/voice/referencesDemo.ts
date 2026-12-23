// PIP-817 (rule N10): the timetable of the demonstration on the references page, in seconds. Pure: the component draws it
// over the real elements, the page shows the scene; nothing of it is ever saved.
export interface DemoScene { made: boolean, editing: boolean, typed: number, listening: boolean, saved: boolean }
export type DemoTarget = 'track' | 'map' | 'point' | 'phrase' | 'listen' | 'save' | 'editor' | 'row' | 'away'

export const DEMO_END = 11.2
export const DEMO_STEPS = [
  { from: 0.4, to: 2.0, target: 'track', text: 'track' },
  { from: 2.0, to: 4.0, target: 'map', text: 'tap' },
  { from: 4.0, to: 9.7, target: 'editor', text: 'write' },
] as const
export const DEMO_CLICKS: readonly number[] = [1.3, 3.0, 6.7, 9.0]
/** Where the hand is: it leaves the box while the words are being written. */
export const DEMO_HAND: ReadonlyArray<readonly [at: number, target: DemoTarget]> = [
  [0.4, 'away'], [1.1, 'track'], [1.6, 'track'], [2.6, 'point'], [4.1, 'point'], [4.7, 'phrase'], [6.0, 'phrase'], [6.5, 'listen'],
  [8.3, 'listen'], [8.8, 'save'], [9.3, 'save'], [10, 'away'],
]
/** With no motion: one still picture for each step, then the end. */
export const DEMO_STILLS: readonly number[] = [1.65, 3.4, 6.6]
export const STILL_MS = 3500

export function demoScene(t: number): DemoScene {
  return {
    made: t >= 3.05, editing: t >= 3.3 && t < 9.7, typed: Math.min(1, Math.max(0, (t - 4.7) / 1.5)),
    listening: t >= 6.75 && t < 8.6, saved: t >= 9.05,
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
