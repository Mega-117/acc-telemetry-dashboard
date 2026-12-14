// Owner 14/12 (PIP-801): a click on the track map becomes a point of the lap, only on the road.
import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { describe, expect, it } from 'vitest'
import { lapPositionOnRoad, pointAtLap, projectOnLap, type WorldPoint } from '~/services/voice/trackReferenceGeometry'

// A round track: centre radius 100 m, road 12 m wide (edges at 94 and 106 m), a closed loop like a real track.
const ring = (r: number): WorldPoint[] => Array.from({ length: 721 }, (_, i) => [r * Math.cos(i * Math.PI / 360), r * Math.sin(i * Math.PI / 360)] as const)
const centre = ring(100)
const edges = { left: ring(106).slice(0, -1), right: ring(94).slice(0, -1) }
const realEdges = (track: string) => JSON.parse(readFileSync(resolve(__dirname, `../../public/track-edges/acc/${track}.json`), 'utf8')) as { left: WorldPoint[], right: WorldPoint[] }

  // the centre line is not in the public frontend: the midpoints of the edges stand in for it (within a few metres)
const mid = (e: { left: WorldPoint[], right: WorldPoint[] }) => e.left.filter((_, i) => i % 20 === 0).map((l) => {
  let best = e.right[0]!, d = Infinity
  for (const r of e.right) { const x = Math.hypot(r[0] - l[0], r[1] - l[1]); if (x < d) { d = x; best = r } }
  return [(l[0] + best[0]) / 2, (l[1] + best[1]) / 2] as const
})

describe('track reference geometry', () => {
  it('a point on the road gives its lap position, the inverse of the drawing', () => {
    expect(lapPositionOnRoad([0, 100], centre, edges)).toBeCloseTo(0.25, 3)
    expect(lapPositionOnRoad([-103, 0], centre, edges)).toBeCloseTo(0.5, 3)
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
    expect(lapPositionOnRoad([0, 110], centre, edges)).toBeNull()
    expect(lapPositionOnRoad([0, 50], centre, edges)).toBeNull()                 // the infield
    expect(lapPositionOnRoad([0, 106.4], centre, edges)).not.toBeNull()          // half a metre on the kerb
  })

  it('on the real edges (Codex 14/12): 3 m off at Suzuka is off, 1 m in at Spa is on', () => {
    const suzuka = realEdges('suzuka'), spa = realEdges('spa')
    expect(lapPositionOnRoad([-265.52, 134.48], mid(suzuka), suzuka)).toBeNull()
    expect(lapPositionOnRoad([-1273.96, -2201.70], mid(spa), spa)).not.toBeNull()
  })

  it('a drag stays on the stretch it started on (a crossing, Suzuka)', () => {
    // two stretches crossing at the origin: x-axis early in the lap, y-axis later
    const cross: WorldPoint[] = [[-200, 0], [200, 0], [400, 200], [0, 400], [0, -400], [-200, -200], [-200, 0]]
    const start = projectOnLap([-1, 0], cross)!.position                         // on the first stretch
    const near = projectOnLap([0.3, 2], cross, 0, start)!                         // nearer the other stretch
    expect(Math.abs(near.position - start)).toBeLessThan(0.01)
  })

  it('degrades without a track', () => {
    expect(projectOnLap([1, 1], [])).toBeNull()
    expect(pointAtLap(0.5, [[0, 0]])).toBeNull()
    expect(lapPositionOnRoad([0, 0], [], edges)).toBeNull()
  })
})

describe('the middle of the road is always road (Codex 14/12, real tracks)', () => {
  for (const track of ['oulton_park', 'snetterton', 'suzuka', 'spa']) {
    it(track, () => {
      const e = realEdges(track)
      const centreLine = mid(e)
      const refused = centreLine.filter(point => lapPositionOnRoad(point, centreLine, e) === null)
      expect(refused).toEqual([])
    })
  }
})
