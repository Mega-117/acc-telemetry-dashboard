// User 01/12 evening: each planned stop is moved by the driver; ticks never get closer than a few pixels.
import { describe, expect, it } from 'vitest'
import { labelLayout, moveStop, nearestStop, stopBounds, tickPositions, windowLateZone } from '~/services/overlay/boxTimeline'
import type { EngineerTimeline } from '~/services/overlay/tyreEngineerViewModel'

const t: EngineerTimeline = { raceMin: 90, windowMin: [30, 60], stopMin: [36, 63], fuelPerMinL: 1.5, formationL: 2, tankL: 120, lapMin: 1.6 }

describe('box timeline', () => {
  it('the first stop stays in the window, up to one lap before it closes (owner 12/12), and reachable with the tank', () => {
    expect(stopBounds(t, [36, 63], 0)).toEqual([30, 58])                         // 60 - 1.6, whole minutes (05/12: 56)
    expect(moveStop(t, [36, 63], 0, 70)).toEqual([58, 63])
    expect(stopBounds({ ...t, windowStops: 2 }, [36, 63], 0)).toEqual([30, 56])   // two mandatory stops: still two laps (Codex 12/12)
    expect(windowLateZone(t)).toEqual([58, 60])                                   // owner 12/12: dashed where no stop may go
    expect(windowLateZone({ ...t, windowStops: 2 })).toEqual([56, 60])
    expect(windowLateZone({ ...t, windowMin: null })).toBeNull()
    expect(moveStop(t, [36, 63], 0, 10)).toEqual([30, 63])
    // Codex review 02/12: a lap less than the tank allows - the start litres carry the lap of margin
    expect(stopBounds({ ...t, tankL: 60 }, [36, 63], 0)[1]).toBe(37)       // (60 - 2) / 1.5 - 1.6 = 37.1
  })
  it('two stops one lap apart: the second can come right after the first, never closer', () => {
    expect(moveStop(t, [36, 63], 1, 37)).toEqual([36, 38])                  // 36 + 1.6 -> 38 (whole minutes)
    expect(moveStop(t, [36, 63], 1, 200)).toEqual([36, 88])                 // a lap before the flag
  })
  it('a stint never longer than one tank', () => {
    const small = { ...t, tankL: 60 }                                        // 40 min a tank, one lap of it is margin
    expect(stopBounds(small, [30, 55], 1)).toEqual([52, 68])                 // the last stint reaches the flag; no stint over a tank
    expect(stopBounds({ ...t, tankL: 40 }, [30, 55], 1)).toEqual([55, 55])   // no valid minute: the stop stays where it is
  })
  it('owner 06/12: labels of stops a lap apart never overlap and stay inside the line', () => {
    const ticks = tickPositions([22, 23, 25], 30)                  // the night race: three stops near the end
    const { at, showStart, showEnd } = labelLayout(ticks, 400)     // 44 px = 11 % of a 400 px line
    expect(at[1]! - at[0]!).toBeGreaterThanOrEqual(11 - 1e-9)
    expect(at[2]! - at[1]!).toBeGreaterThanOrEqual(11 - 1e-9)
    expect(at[2]! + 5.5).toBeLessThanOrEqual(100 + 1e-9)            // the last label is not cut at the right edge
    expect(showStart).toBe(true)
    expect(showEnd).toBe(false)                                     // "30′" would sit under "PIT 3": hidden
    const far = labelLayout(tickPositions([30, 60], 90), 400)
    expect(far.at).toEqual(tickPositions([30, 60], 90))             // far apart: labels stay on their ticks
    expect(far.showEnd).toBe(true)
    expect(labelLayout([1], 400).at[0]).toBeCloseTo(5.5)            // a stop at the start: label inside the line
    expect(labelLayout(ticks, 0).at).toEqual(ticks)                 // not measured yet: on the ticks
    expect(labelLayout(ticks, 400).compact).toBe(false)
    expect(labelLayout(tickPositions([10, 12, 14, 16, 18, 20], 30), 180).compact).toBe(true)   // 30 px a stop: "P1"
  })
  it('ticks keep a minimum gap: close stops change only their minutes', () => {
    const p = tickPositions([36, 38], 90)
    expect(p[1]! - p[0]!).toBeCloseTo(4)
    expect(tickPositions([30, 60], 90)).toEqual([30 / 90 * 100, 60 / 90 * 100])
    expect(tickPositions([89, 90], 90)[1]).toBe(100)
  })
  it('a click picks the nearest tick', () => {
    expect(nearestStop([36, 63], 60)).toBe(1)
    expect(nearestStop([36, 63], 10)).toBe(0)
  })
})

it('review 01/12 late (Codex): a stop corrected by the stint (simulation+gara) keeps its pressures on the panel', async () => {
  const { normalizeBoxPressures } = await import('~/services/overlay/tyreEngineerViewModel')
  // PIP-789 (owner 10/12): the formula's only - learned ("+gara") or remembered ("memory") numbers are never shown
  expect(normalizeBoxPressures({ cold: [25, 26, 25, 26], source: 'simulation' })).toMatchObject({ source: 'simulation' })
  expect(normalizeBoxPressures({ cold: [25, 26, 25, 26], source: 'simulation+gara' })).toBeNull()
  expect(normalizeBoxPressures({ cold: [25, 26, 25, 26], source: 'memory' })).toBeNull()
  expect(normalizeBoxPressures({ cold: [25, 26, 25, 26], source: 'other' })).toBeNull()
})

it('end-of-day review 01/12: the start litres reach the stop minute plus one lap (Sara allows the stop a lap later)', async () => {
  const { startFuelForStop } = await import('~/services/overlay/tyreEngineerViewModel')
  const t = { raceMin: 60, windowMin: null, stopMin: [30], fuelPerMinL: 1.5, formationL: 2, tankL: 120, lapMin: 1.6 }
  expect(startFuelForStop(t, 30)).toBe(Math.ceil(2 + (30 + 1.6) * 1.5))
  expect(startFuelForStop({ ...t, lapMin: null }, 30)).toBe(47)
})

it('Codex review 02/12: at the tank limit the furthest first stop still gets its lap of margin in the litres', async () => {
  const { startFuelForStop } = await import('~/services/overlay/tyreEngineerViewModel')
  const small = { ...t, tankL: 60 }
  const last = stopBounds(small, [36, 63], 0)[1]
  const litres = Math.ceil(small.formationL + (last + small.lapMin) * small.fuelPerMinL)
  expect(litres).toBeLessThanOrEqual(60)                                   // no litre cut by the tank
  expect(startFuelForStop(small, last)).toBe(litres)
})
