import { describe, expect, it } from 'vitest'
import { gridPopupKey } from '~/services/overlay/gridPopup'

// Decision 10 (owner 17/12): Box's grid proposal opens the Box panel by itself ("Strategia proposta"), car standing
// before Guida, once per race attempt.
const engineer = (over: Record<string, unknown> = {}) => ({ grid: { id: 'g1' }, stop: null, raceStarted: false, raceId: 'r1', ...over }) as never
const grid = (over: Record<string, unknown> = {}) => ({ engineer: engineer(), sessionType: 2, speedKmh: 0, fuelL: 0, ...over })

describe('gridPopupKey', () => {
  it('opens for Box\'s grid proposal before Guida', () => {
    expect(gridPopupKey(grid(), new Set())).toBe('grid-r1')
  })
  it('once per race attempt: closed (Back) it stays closed, a new race opens it again', () => {
    expect(gridPopupKey(grid(), new Set(['grid-r1']))).toBeNull()
    expect(gridPopupKey(grid({ engineer: engineer({ raceId: 'r2' }) }), new Set(['grid-r1']))).toBe('grid-r2')
  })
  it('never after Guida (tank > 0), rolling, in the race, outside a race, without a proposal or with proposals off', () => {
    expect(gridPopupKey(grid({ fuelL: 20 }), new Set())).toBeNull()
    expect(gridPopupKey(grid({ speedKmh: 30 }), new Set())).toBeNull()
    expect(gridPopupKey(grid({ engineer: engineer({ raceStarted: true }) }), new Set())).toBeNull()
    expect(gridPopupKey(grid({ sessionType: 1 }), new Set())).toBeNull()
    expect(gridPopupKey(grid({ engineer: engineer({ grid: null }) }), new Set())).toBeNull()
    expect(gridPopupKey(grid(), new Set(), false)).toBeNull()
  })
})
