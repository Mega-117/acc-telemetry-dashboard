// Owner 14/12 (PIP-801): a click on the track map becomes a point of the lap, only on the road.
import { describe, expect, it } from 'vitest'
import { lapPositionOnRoad, pointAtLap, projectOnLap, type WorldPoint } from '~/services/voice/trackReferenceGeometry'

// A straight 1000 m long along x (lap 0 -> 1), 12 m wide (edges at z = -6 and z = +6).
const centre: WorldPoint[] = Array.from({ length: 101 }, (_, i) => [i * 10, 0] as const)
const edges = {
  left: centre.map(([x]) => [x, -6] as const),
  right: centre.map(([x]) => [x, 6] as const),
}

describe('track reference geometry', () => {
  it('a point on the road gives its lap position, the inverse of the HUD mapping', () => {
    expect(lapPositionOnRoad([250, 2], centre, edges)).toBeCloseTo(0.25, 5)
    expect(lapPositionOnRoad([500, -5.9], centre, edges)).toBeCloseTo(0.5, 5)
    for (const pos of [0, 0.123, 0.5, 0.987]) {
      const p = pointAtLap(pos, centre)!
      expect(projectOnLap(p, centre)!.position).toBeCloseTo(pos, 5)
    }
  })

  it('ACC\'s position follows the length from the track\'s own start (offset), not the point count', () => {
    // uneven points: dense on the first 100 m, sparse after - by count the middle would be at 100 m, by length 500 m
    const uneven: WorldPoint[] = [...Array.from({ length: 51 }, (_, i) => [i * 2, 0] as const), ...Array.from({ length: 9 }, (_, i) => [200 + i * 100, 0] as const)]
    expect(projectOnLap([500, 0], uneven)!.position).toBeCloseTo(0.5, 5)
    expect(projectOnLap([500, 0], uneven, 30)!.position).toBeCloseTo(0.47, 5)    // ACC's line 30 m further on
    expect(pointAtLap(0.47, uneven, 30)![0]).toBeCloseTo(500, 3)
    expect(projectOnLap([10, 0], uneven, 30)!.position).toBeCloseTo(0.98, 5)    // before ACC's start: end of the lap
  })

  it('a click on the grass is nothing, never snapped to the road', () => {
    expect(lapPositionOnRoad([250, 9], centre, edges)).toBeNull()
    expect(lapPositionOnRoad([250, -40], centre, edges)).toBeNull()
    expect(lapPositionOnRoad([250, 6.4], centre, edges)).toBeCloseTo(0.25, 5)   // half a metre on the kerb
  })

  it('degrades without a track', () => {
    expect(projectOnLap([1, 1], [])).toBeNull()
    expect(pointAtLap(0.5, [[0, 0]])).toBeNull()
    expect(lapPositionOnRoad([0, 0], [], edges)).toBeNull()
  })
})
