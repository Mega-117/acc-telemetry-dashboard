// PIP-797 (owner 13/12): the Panoramica of a game whose sessions live on this PC (iRacing, LMU), built from them with
// the same shared projection as AC EVO. No program (browser) or an older one: an empty overview, never an error.
import type { OverviewProjection } from '~/types/overviewProjections'
import type { SimulatorModule } from '~/simulators/contracts'
import type { LocalGameBridge } from '~/services/telemetry/lapSources'
import { iracingSessionDocuments } from '~/composables/useSessionPager'
import { buildCommonOverviewProjection } from './buildCommonOverviewProjection'

export async function localGameOverview(game: SimulatorModule, bridge: LocalGameBridge | null = defaultBridge(), now = new Date()): Promise<OverviewProjection> {
  const items = bridge && game.local ? await game.local.list(bridge) : []
  return buildCommonOverviewProjection(iracingSessionDocuments(items, {}, game.id), game.id, now)
}

function defaultBridge(): LocalGameBridge | null {
  return typeof window === 'undefined' ? null : ((window as Window & { electronAPI?: LocalGameBridge }).electronAPI ?? null)
}
