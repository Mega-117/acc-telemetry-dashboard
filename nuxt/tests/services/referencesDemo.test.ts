import { describe, expect, it } from 'vitest'
import { calloutPlace, DEMO_CLICKS, DEMO_END, DEMO_HAND, DEMO_STEPS, DEMO_STILLS, demoScene, STILL_MS } from '~/services/voice/referencesDemo'

describe('the demonstration of the references (PIP-817, N10)', () => {
  it('lasts 18-20 seconds (R10): point made, words written, heard, saved', () => {
    expect(DEMO_END).toBeGreaterThanOrEqual(18)
    expect(DEMO_END).toBeLessThanOrEqual(20)
    expect(demoScene(1)).toEqual({ made: false, editing: false, typed: 0, listening: false, saved: false })
    expect(demoScene(8)).toMatchObject({ made: true, editing: true, typed: 0 })
    expect(demoScene(14)).toMatchObject({ typed: 1, listening: true, saved: false })
    expect(demoScene(16)).toMatchObject({ editing: true, listening: false, saved: true })
    expect(demoScene(18)).toMatchObject({ made: true, editing: false, saved: true })
  })
  it('the hand is on its button at every press, and off the box while writing', () => {
    const where = DEMO_CLICKS.map((c) => {
      const i = DEMO_HAND.findIndex(([at]) => at > c)
      expect(DEMO_HAND[i - 1]![1]).toBe(DEMO_HAND[i]![1])
      return DEMO_HAND[i]![1]
    })
    expect(where).toEqual(['track', 'point', 'listen', 'save'])
  })
  it('less motion: one picture for each step', () => {
    expect(DEMO_STILLS.map(t => DEMO_STEPS.findIndex(s => t >= s.from && t < s.to))).toEqual([0, 1, 2])
    expect(DEMO_STILLS.length * STILL_MS / 1000).toBeCloseTo(19, 0)
  })
  it('the callout stands beside what it explains, and always inside the window', () => {
    const size = { w: 280, h: 88 }
    expect(calloutPlace({ x: 40, y: 200, w: 400, h: 80 }, size, { w: 1400, h: 860 }).side).toBe(1)
    expect(calloutPlace({ x: 880, y: 380, w: 480, h: 230 }, size, { w: 1400, h: 860 }).side).toBe(-1)
    for (const view of [{ w: 1400, h: 860 }, { w: 800, h: 600 }, { w: 400, h: 500 }]) {
      const p = calloutPlace({ x: 10, y: 120, w: view.w - 20, h: view.h - 160 }, size, view)
      expect(p.x).toBeGreaterThanOrEqual(0)
      expect(p.x + size.w).toBeLessThanOrEqual(view.w)
      expect(p.y + size.h).toBeLessThanOrEqual(view.h)
    }
  })
})
