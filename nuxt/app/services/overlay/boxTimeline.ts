// User 01/12 evening: the Box race line - the driver moves each planned stop himself (wheel arrows or mouse).
// Pure rules, no DOM: what a stop may become, and where its tick is drawn.
import type { EngineerTimeline } from '~/services/overlay/tyreEngineerViewModel'

/** Never two stops closer than one lap (ACC: one stop per lap). */
const DEFAULT_LAP_MIN = 2

export const lapMinutes = (t: EngineerTimeline) => (t.lapMin && t.lapMin > 0 ? t.lapMin : DEFAULT_LAP_MIN)

/** The last minute a mandatory stop may take: one lap before the window closes, two with two or more mandatory stops. */
function lastStopMin(t: EngineerTimeline): number {
  const w = t.windowMin!
  return Math.max(w[0], w[1] - ((t.windowStops ?? 1) > 1 ? 2 : 1) * lapMinutes(t))
}

/**
 * Owner 12/12: the end of the window where no stop may go (its pit entry would come after the close), drawn dashed
 * green on the line - [from, to] in minutes, or null without a window or when nothing is left out.
 */
export function windowLateZone(t: EngineerTimeline): [number, number] | null {
  if (!t.windowMin) return null
  const from = Math.floor(lastStopMin(t))
  return from < t.windowMin[1] ? [from, t.windowMin[1]] : null
}

/**
 * The minutes stop `index` may take, given the others: one lap after the previous stop and before the next one,
 * inside the race (a lap before the flag), the first one inside the server's window (a lap before it closes) and
 * reachable with the start fuel, every later stint within one tank.
 */
export function stopBounds(t: EngineerTimeline, stops: number[], index: number): [number, number] {
  const lap = lapMinutes(t)
  // Codex review 02/12: a stint's litres carry one lap of margin (Sara lets the stop come a lap after its minute),
  // so a tank lasts one lap less than its litres - at the tank limit the margin must not be cut by the cap.
  const tankMin = t.tankL ? t.tankL / t.fuelPerMinL - lap : Number.POSITIVE_INFINITY
  let lo = index > 0 ? stops[index - 1]! + lap : 1
  let hi = index < stops.length - 1 ? stops[index + 1]! - lap : t.raceMin - lap
  // Every mandatory stop (the first windowStops) inside the server's window, never before it opens. Owner 12/12 (trial,
  // replaces the two laps of 05/12 for the driver's own moves): he may take it up to the last useful minute, one lap
  // before the window closes - "box, box" comes in the lap of the minute, so the pit entry is still inside. Box's own
  // proposal keeps two laps (strategy.py WINDOW_MARGIN_LAPS). Two or more mandatory stops keep two laps (Codex 12/12:
  // with one, the second could not fit the pit lane time before the close).
  if (t.windowMin && index < (t.windowStops ?? 1)) {
    lo = Math.max(lo, t.windowMin[0])
    hi = Math.min(hi, lastStopMin(t))
  }
  if (index === 0) {
    if (t.tankL) hi = Math.min(hi, (t.tankL - t.formationL) / t.fuelPerMinL - lap)
  } else {
    hi = Math.min(hi, stops[index - 1]! + tankMin)
  }
  if (index < stops.length - 1) lo = Math.max(lo, stops[index + 1]! - tankMin)
  else lo = Math.max(lo, t.raceMin - tankMin)
  const a = Math.ceil(lo), b = Math.floor(hi)
  return b >= a ? [a, b] : [Math.round(stops[index]!), Math.round(stops[index]!)]
}

/** Stop `index` moved to `to` minutes, kept inside its bounds; the other stops do not move. */
export function moveStop(t: EngineerTimeline, stops: number[], index: number, to: number): number[] {
  if (index < 0 || index >= stops.length) return stops
  const [lo, hi] = stopBounds(t, stops, index)
  const next = [...stops]
  next[index] = Math.max(lo, Math.min(hi, Math.round(to)))
  return next
}

/**
 * Where each tick is drawn (percent of the line). User 01/12: when two stops are close the ticks stop getting
 * closer - only their minutes change. `minGap` is the closest two ticks may be drawn, in percent.
 */
export function tickPositions(stops: number[], raceMin: number, minGap = 4): number[] {
  const raw = stops.map(m => Math.max(0, Math.min(100, (m / (raceMin || 1)) * 100)))
  const out: number[] = []
  raw.forEach((p, i) => out.push(i === 0 ? p : Math.max(p, out[i - 1]! + minGap)))
  for (let i = out.length - 1; i >= 0; i--) {
    const cap = i === out.length - 1 ? 100 : out[i + 1]! - minGap
    if (out[i]! > cap) out[i] = cap
  }
  return out
}

/**
 * Where the minute and "PIT n" labels go (percent of the line), for a line `widthPx` wide. Owner 06/12: with stops a
 * lap apart the labels overlapped and could not be read. Labels keep `labelPx` between their centres and stay inside
 * the line; the ticks are drawn at the same places, so tick, minute and name stay one column (Codex 06/12: a label
 * beside its tick pointed at the next stop). The "0′" and end labels hide when a stop label would cover them;
 * `compact` (less than `labelPx` per stop) asks for the short names "P1", "P2".
 */
export function labelLayout(ticks: number[], widthPx: number, labelPx = 44, edgePx = 36) {
  if (!widthPx || widthPx <= 0) return { at: [...ticks], showStart: true, showEnd: true, compact: false }
  const compact = widthPx / Math.max(ticks.length, 1) < labelPx
  const gap = Math.min(100 / Math.max(ticks.length, 1), (labelPx / widthPx) * 100)
  const half = gap / 2
  const at: number[] = []
  ticks.forEach((p, i) => at.push(Math.max(i === 0 ? half : at[i - 1]! + gap, p)))
  for (let i = at.length - 1; i >= 0; i--) {
    const cap = i === at.length - 1 ? 100 - half : at[i + 1]! - gap
    if (at[i]! > cap) at[i] = cap
  }
  const edge = (edgePx / widthPx) * 100
  return {
    at,
    compact,
    showStart: !at.length || at[0]! - half >= edge,
    showEnd: !at.length || at[at.length - 1]! + half <= 100 - edge,
  }
}

/** The stop closest to a point of the line (mouse), so a click picks the tick it lands on. */
export function nearestStop(stops: number[], minute: number): number {
  let best = 0
  stops.forEach((m, i) => { if (Math.abs(m - minute) < Math.abs(stops[best]! - minute)) best = i })
  return best
}
