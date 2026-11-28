import { describe, expect, it } from 'vitest'
import { createControlKContextTracker, resolveControlKContext, type ControlKContextInput } from '~/services/overlay/controlKContext'

// Values observed on 19/10 in a multiplayer box, cockpit view, engine off: final_ff 0.0003.
const cockpitInBox: ControlKContextInput = {
  isLive: true, speedKmh: 0, isSetupMenuVisible: false, isEngineRunning: false, finalFf: 0.0003, hudDriving: true,
}
const at = (patch: Partial<ControlKContextInput>, previous: 'pause' | 'drive' | null = null) =>
  resolveControlKContext({ ...cockpitInBox, ...patch }, previous)

describe('Control K context follows the logger cockpit answer (PIP-747, user 28/11)', () => {
  it('stays Guida with the car stopped on track: force feedback ~0, engine off, the logger says cockpit', () => {
    expect(at({ finalFf: 0, cockpit: 'cockpit' }, 'drive')).toBe('drive')
    const t = createControlKContextTracker('drive', 1500)
    for (let ms = 0; ms <= 5000; ms += 250) t.update({ ...cockpitInBox, finalFf: 0, cockpit: 'cockpit' }, ms)
    expect(t.current).toBe('drive')
  })
  it('is Pausa at once in the single-player pause, the box menu and the setup screen', () => {
    for (const cockpit of ['paused', 'menu', 'setup-menu', 'replay', 'not-live'] as const) {
      const t = createControlKContextTracker('drive', 1500)
      expect(t.update({ ...cockpitInBox, finalFf: 0.5, cockpit }, 0)).toBe('pause')
    }
  })
  it('an older logger without the field keeps the previous evidence', () => {
    expect(at({ finalFf: 0, cockpit: null })).toBe('pause')
    expect(at({ finalFf: 0.0003, cockpit: undefined })).toBe('drive')
  })
})

describe('Control K context (PIP-556): cockpit = Guida, menus = Pausa', () => {
  it('is Guida in the cockpit, even stopped in the box with the engine off', () => {
    expect(at({})).toBe('drive')
    expect(at({ isEngineRunning: true, finalFf: 0 })).toBe('drive')
    expect(at({ speedKmh: 140, finalFf: 0 })).toBe('drive')
  })

  it('is Pausa in the ESC menu (force feedback zeroed), setup screen and offline pause', () => {
    expect(at({ finalFf: 0 })).toBe('pause')
    expect(at({ finalFf: 0.00005 })).toBe('pause')
    expect(at({ isSetupMenuVisible: true })).toBe('pause')
    expect(at({ isLive: false, speedKmh: null })).toBe('pause')
  })

  it('uses hud_driving only when force feedback is unknown, else keeps the previous context', () => {
    expect(at({ finalFf: null, hudDriving: false })).toBe('pause')
    expect(at({ finalFf: null, hudDriving: true })).toBe('drive')
    expect(at({ finalFf: null, hudDriving: null }, 'drive')).toBe('drive')
    expect(at({ finalFf: Number.NaN, hudDriving: null }, 'pause')).toBe('pause')
    expect(at({ finalFf: null, hudDriving: null })).toBe('pause')
  })
})

// Seen on 19/10 in the box, cockpit, engine off: force feedback wavers 0 <-> 0.0003.
describe('Control K context tracker (PIP-556): no flicker standing still', () => {
  it('ignores force feedback that wavers for less than 1.5 s', () => {
    const tracker = createControlKContextTracker('drive')
    let t = 0
    for (let i = 0; i < 40; i++) {
      tracker.update({ ...cockpitInBox, finalFf: i % 2 ? 0.0003 : 0 }, t)
      t += 250
      expect(tracker.current).toBe('drive')
    }
  })

  it('changes on weak evidence only after it holds for 1.5 s', () => {
    const tracker = createControlKContextTracker('drive')
    expect(tracker.update({ ...cockpitInBox, finalFf: 0 }, 0)).toBe('drive')
    expect(tracker.update({ ...cockpitInBox, finalFf: 0 }, 1400)).toBe('drive')
    expect(tracker.update({ ...cockpitInBox, finalFf: 0 }, 1500)).toBe('pause')
  })

  it('switches at once on certain facts', () => {
    const tracker = createControlKContextTracker('drive')
    expect(tracker.update({ ...cockpitInBox, isSetupMenuVisible: true }, 0)).toBe('pause')
    expect(tracker.update({ ...cockpitInBox, isEngineRunning: true, finalFf: 0 }, 10)).toBe('drive')
    expect(tracker.update({ ...cockpitInBox, speedKmh: 80, finalFf: 0 }, 30)).toBe('drive')
  })

  // PIP-681: on 29/10 one late telemetry frame flipped the compact row to the grid and back.
  it('keeps Guida through a live-data gap shorter than 1.5 s', () => {
    const tracker = createControlKContextTracker('drive')
    const stale = { ...cockpitInBox, isLive: false, speedKmh: null, isEngineRunning: false, finalFf: null }
    expect(tracker.update({ ...cockpitInBox, speedKmh: 140 }, 0)).toBe('drive')
    for (let t = 250; t <= 1250; t += 250) expect(tracker.update(stale, t)).toBe('drive')
    expect(tracker.update({ ...cockpitInBox, speedKmh: 140 }, 1500)).toBe('drive')
  })

  it('goes to Pausa when live data stays missing for 1.5 s (offline ESC pause)', () => {
    const tracker = createControlKContextTracker('drive')
    const stale = { ...cockpitInBox, isLive: false, speedKmh: 140, isEngineRunning: true }
    expect(tracker.update(stale, 0)).toBe('drive')
    expect(tracker.update(stale, 1400)).toBe('drive')
    expect(tracker.update(stale, 1500)).toBe('pause')
  })
})
