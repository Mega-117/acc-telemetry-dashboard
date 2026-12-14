// Owner 14/12 (PIP-801): audio references placed on the track map instead of driving to them. A reference is a point of
// the lap (normalized_car_position, as ACC reports the car's spline position); the map gives the track's centre line in
// world coordinates, in spline order (ACC Drive's, desktop-app/runtime/data/track_maps), and its left/right edges.
// Measured 14/12 on the owner's recordings (scripts/qa/lap_position_check.py, track_spline_offsets.py): ACC's position
// follows the centre line's LENGTH, from a start some metres from the line's first point (Spa 28.5 m, Monza 3.3 m) -
// with both, a placed point lands within ~2 m (median) of where ACC reports the car; by point count it was 26-31 m off.
// The start comes per track from desktop-app/runtime/data/track_spline_offsets (0 for a track never measured).
// A click counts only on the road: between the edges (owner 14/12), never snapped from the grass or the gap between
// two straights.

export type WorldPoint = readonly [number, number]

export interface LapProjection {
  /** Lap position in [0, 1). */
  position: number
  /** The nearest point of the centre line. */
  point: WorldPoint
  /** Distance from the clicked point to the centre line, metres. */
  distance: number
  index: number
}

const ROAD_MARGIN_M = 0.5

function dist(a: WorldPoint, b: WorldPoint): number {
  return Math.hypot(a[0] - b[0], a[1] - b[1])
}

function cumulative(centre: ReadonlyArray<WorldPoint>): number[] {
  const cum = [0]
  for (let i = 1; i < centre.length; i += 1) cum.push(cum[i - 1]! + dist(centre[i - 1]!, centre[i]!))
  return cum
}

const wrap = (x: number) => ((x % 1) + 1) % 1

/**
 * The centre line's nearest point to `p` and its lap position (ACC's, with the track's start `offsetM`). With `near`
 * (a lap position) only the stretch within `windowM` metres of it counts (Codex 14/12: a drag across Suzuka's crossing
 * stays on the branch it started on).
 */
export function projectOnLap(p: WorldPoint, centre: ReadonlyArray<WorldPoint>, offsetM = 0,
  near: number | null = null, windowM = 300): LapProjection | null {
  const n = centre.length
  if (n < 2) return null
  const cum = cumulative(centre)
  const length = cum[n - 1]!
  if (!(length > 0)) return null
  let best: LapProjection | null = null
  for (let i = 0; i < n - 1; i += 1) {
    const a = centre[i]!, b = centre[i + 1]!
    const dx = b[0] - a[0], dz = b[1] - a[1]
    const len2 = dx * dx + dz * dz
    const t = len2 > 0 ? Math.max(0, Math.min(1, ((p[0] - a[0]) * dx + (p[1] - a[1]) * dz) / len2)) : 0
    const q: WorldPoint = [a[0] + t * dx, a[1] + t * dz]
    const d = dist(p, q)
    const position = wrap((cum[i]! + t * (cum[i + 1]! - cum[i]!) - offsetM) / length)
    if (near !== null) {
      const gap = Math.abs(position - near)
      if (Math.min(gap, 1 - gap) * length > windowM) continue
    }
    if (!best || d < best.distance) best = { position, point: q, distance: d, index: i }
  }
  return best
}

/** The world point of ACC's lap position on the centre line (inverse of projectOnLap). */
export function pointAtLap(position: number, centre: ReadonlyArray<WorldPoint>, offsetM = 0): WorldPoint | null {
  const n = centre.length
  if (n < 2 || !Number.isFinite(position)) return null
  const cum = cumulative(centre)
  const length = cum[n - 1]!
  if (!(length > 0)) return null
  const along = wrap(position + offsetM / length) * length
  let i = 0
  while (i < n - 2 && cum[i + 1]! < along) i += 1
  const seg = cum[i + 1]! - cum[i]!
  const t = seg > 0 ? (along - cum[i]!) / seg : 0
  const a = centre[i]!, b = centre[i + 1]!
  return [a[0] + t * (b[0] - a[0]), a[1] + t * (b[1] - a[1])]
}

function segDist(p: WorldPoint, a: WorldPoint, b: WorldPoint): number {
  const dx = b[0] - a[0], dz = b[1] - a[1], l2 = dx * dx + dz * dz
  const t = l2 > 0 ? Math.max(0, Math.min(1, ((p[0] - a[0]) * dx + (p[1] - a[1]) * dz) / l2)) : 0
  return Math.hypot(p[0] - (a[0] + t * dx), p[1] - (a[1] + t * dz))
}

// Only the stretches of edge running along the track here count (Astra 14/12: at Suzuka's crossing the other branch's
// edge passes over the road and halved its width).
const PARALLEL_COS = 0.7

function lineDist(p: WorldPoint, line: ReadonlyArray<WorldPoint>, dir: WorldPoint | null = null): number {
  let d = Infinity
  for (let i = 0; i < line.length; i += 1) {
    const a = line[i]!, b = line[(i + 1) % line.length]!
    if (dir) {
      const ex = b[0] - a[0], ez = b[1] - a[1], el = Math.hypot(ex, ez)
      if (el > 0 && Math.abs((ex * dir[0] + ez * dir[1]) / el) < PARALLEL_COS) continue
    }
    d = Math.min(d, segDist(p, a, b))
  }
  return d
}

/**
 * The lap position of a click, or null when the click is off the road. On the road = not farther from the centre line
 * than the road's half width there on that side - the distance from the centre line's nearest point to the nearest
 * stretch of that side's edge (segments, not vertices) - plus half a metre.
 * (Codex 14/12: vertices of another stretch made 3 m off Suzuka accepted; the drawn even-odd area had holes at Oulton
 * Park and Snetterton, refusing clicks in the middle of the road.)
 */
export function lapPositionOnRoad(p: WorldPoint, centre: ReadonlyArray<WorldPoint>,
  edges: { left: ReadonlyArray<WorldPoint>, right: ReadonlyArray<WorldPoint> }, offsetM = 0): number | null {
  const proj = projectOnLap(p, centre, offsetM)
  if (!proj) return null
  const a = centre[proj.index]!, b = centre[proj.index + 1]!, len = Math.hypot(b[0] - a[0], b[1] - a[1])
  const dir: WorldPoint | null = len > 0 ? [(b[0] - a[0]) / len, (b[1] - a[1]) / len] : null
  const toLeft = lineDist(p, edges.left, dir), toRight = lineDist(p, edges.right, dir)
  const half = toLeft <= toRight ? lineDist(proj.point, edges.left, dir) : lineDist(proj.point, edges.right, dir)
  return proj.distance <= half + ROAD_MARGIN_M ? proj.position : null
}
