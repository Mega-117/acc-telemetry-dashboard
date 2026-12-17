// PIP-805 (17/12): property tests with fast-check: thousands of generated lap times instead of a few examples.
// The oracle is independent of the code: the text read back must give the same milliseconds.
import * as fc from 'fast-check'
import { describe, expect, it } from 'vitest'
import { formatLapTime, MAX_REASONABLE_LAP_MS } from '../../app/utils/telemetryFormat'

const SEED = 805 // fixed: a failure is reproducible, never a one-off

function readBack(text: string): number {
  const match = /^(\d+):(\d{2})\.(\d{3})$/.exec(text)
  if (!match) throw new Error(`formato inatteso: ${text}`)
  const [, m, s, ms] = match
  expect(Number(s)).toBeLessThan(60)
  return Number(m) * 60_000 + Number(s) * 1000 + Number(ms)
}

describe('formatLapTime (properties)', () => {
  it('every valid lap time is written so that it reads back to the same rounded milliseconds', () => {
    fc.assert(fc.property(fc.double({ min: 0.5, max: MAX_REASONABLE_LAP_MS, noNaN: true }), (ms) => {
      expect(readBack(formatLapTime(ms))).toBe(Math.round(ms))
    }), { seed: SEED, numRuns: 5000 })
  })

  it('the rounding carries into the next second and minute (59999.5 ms is 1:00.000)', () => {
    expect(formatLapTime(59_999.5)).toBe('1:00.000')
    expect(formatLapTime(119_999.6)).toBe('2:00.000')
  })

  it('anything that is not a valid lap time shows the placeholder, never a number', () => {
    const invalid = fc.oneof(
      fc.constantFrom(null, undefined, 0, -0, Number.NaN, Number.POSITIVE_INFINITY, Number.NEGATIVE_INFINITY),
      fc.double({ max: 0, noNaN: true }),
      fc.double({ min: MAX_REASONABLE_LAP_MS + 0.001, noNaN: true }),
    )
    fc.assert(fc.property(invalid, (value) => {
      expect(formatLapTime(value as number | null | undefined)).toBe('--:--.---')
    }), { seed: SEED, numRuns: 2000 })
  })
})
