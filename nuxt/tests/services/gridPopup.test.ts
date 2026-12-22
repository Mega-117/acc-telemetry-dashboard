import { describe, expect, it } from 'vitest'
import { createGridPopup, GRID_POPUP_RETRY_MS, gridPopupKey } from '~/services/overlay/gridPopup'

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

// PIP-816 (rule P3, owner 22/12): it opens always; closed by the driver it stays closed until the start is repeated.
describe('createGridPopup', () => {
  const on = { proposalsOn: true, editor: false, boxOpen: false }
  function panel() {
    const calls: string[] = []
    const box = { open: false }
    const screen = { works: true, now: 0 }
    const popup = createGridPopup({ show: async (key) => { calls.push(`show ${key}`); return screen.works }, over: (key, why) => calls.push(`over ${key} ${why}`),
      openBox: () => { box.open = true }, closeBox: () => { box.open = false } }, () => screen.now)
    const see = (over = {}, context = {}) => popup.update(grid(over), { ...on, boxOpen: box.open, ...context })
    return { calls, box, popup, see, screen }
  }
  it('closed by itself (the race loading again) it opens again; closed by the driver it does not', () => {
    const p = panel()
    p.see()
    p.box.open = false; p.popup.boxClosed(false)
    p.see()
    expect(p.calls).toEqual(['show grid-r1', 'over grid-r1 closed', 'show grid-r1'])
    p.box.open = false; p.popup.boxClosed(true)
    p.see(); p.see()
    expect(p.box.open).toBe(false)
    expect(p.calls).toHaveLength(4)
  })
  it('the start repeated with the same race id opens it again, also after the driver closed it', () => {
    const p = panel()
    p.see(); p.box.open = false; p.popup.boxClosed(true)
    p.see({ fuelL: 40 })                         // Guida
    p.see({ fuelL: null })                       // a value missing for a moment is not a restart
    expect(p.box.open).toBe(false)
    p.see({ fuelL: 0 })
    expect(p.box.open).toBe(true)
  })
  it('Ctrl+K that could not be shown does not count as shown: tried again after 2 s', async () => {
    const p = panel()
    p.screen.works = false
    p.see(); await Promise.resolve(); await Promise.resolve()
    p.see(); expect(p.calls).toEqual(['show grid-r1'])
    p.screen.now = GRID_POPUP_RETRY_MS; p.screen.works = true
    p.see(); await Promise.resolve(); await Promise.resolve()
    p.see()
    expect(p.calls).toEqual(['show grid-r1', 'show grid-r1'])
  })
  it('waits for an editor in use, then opens', () => {
    const p = panel()
    p.see({}, { editor: true })
    expect(p.calls).toEqual([])
    p.see()
    expect(p.calls).toEqual(['show grid-r1'])
  })
  it('Box already open in a hidden Ctrl+K: Ctrl+K is asked to show, and Guida leaves the driver\'s Box open', () => {
    const p = panel()
    p.box.open = true
    p.see(); p.see()
    expect(p.calls).toEqual(['show grid-r1'])
    p.see({ fuelL: 30 })
    expect(p.calls).toEqual(['show grid-r1', 'over grid-r1 guida'])
    expect(p.box.open).toBe(true)
  })
  it('Guida closes the Box it opened, and nothing opens with the proposals off', () => {
    const p = panel()
    p.see(); p.see({ speedKmh: 40 })
    expect(p.box.open).toBe(false)
    const off = panel()
    off.see({}, { proposalsOn: false })
    expect(off.calls).toEqual([])
  })
})
