// The track's shape for a small map: it comes from the desktop app and stays out of the public frontend.
import type { WorldPoint } from './trackReferenceGeometry'

export interface TrackShape { centre: WorldPoint[], edges: { left: WorldPoint[], right: WorldPoint[] } | null, offsetM: number, rotationDeg: number }
export interface TrackShapeApi {
  hudOverlayGetTrackMap?: (track: string, sim: string, variant: string | null) => Promise<{ status?: string, fallback?: boolean, rotationDeg?: number, splineOffsetM?: number, points?: WorldPoint[] }>
  hudOverlayGetTrackEdges?: (track: string, sim: string, variant: string | null) => Promise<{ left: WorldPoint[], right: WorldPoint[] } | null>
}

/** null = no true shape here (a browser, a track never measured): the words stay without the drawing. */
export async function loadTrackShape(api: TrackShapeApi | null | undefined, track: string, game: string): Promise<TrackShape | null> {
  try {
    const shape = await api?.hudOverlayGetTrackMap?.(track, game, null)
    if (shape?.status !== 'available' || shape.fallback || !shape.points?.length) return null
    const edges = await api?.hudOverlayGetTrackEdges?.(track, game, null) ?? null
    return { centre: shape.points, edges, offsetM: shape.splineOffsetM ?? 0, rotationDeg: shape.rotationDeg ?? 0 }
  } catch { return null }
}
