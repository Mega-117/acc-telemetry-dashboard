// PIP-793/794: iRacing, read from this PC (sessions imported from the .ibt files); Develop and dev Suite only, the
// Electron side answers nothing elsewhere. Names as the game writes them; bests decided by the import.
import type { SimulatorModule } from '../contracts'
import type { LocalGameBridge } from '~/services/telemetry/lapSources'

// PIP-796: the shared local-game calls; a program from before them still has the iRacing ones.
const list = async (b: LocalGameBridge) => (await (b.localGameListSessions ? b.localGameListSessions('iracing') : b.iracingListSessions?.())) ?? []
const readLap = (b: LocalGameBridge, file: string) => b.localGameReadLap ? b.localGameReadLap('iracing', file) : b.iracingReadLap?.(file)

export const iracingModule: SimulatorModule = {
  id: 'iracing',
  label: 'iRacing',
  name: 'iRacing',
  experimental: true,
  logo: '/images/games/iracing.svg',
  visibility: 'withLocalData',
  sections: ['panoramica', 'sessioni'],
  sessionSource: 'local',
  detailTexts: 'sessionDetail.iracing',
  localSessionPrefix: 'iracing_',
  local: { list, readLap: async (b, file) => readLap(b, file) },
  presentation: {
    track: meta => [meta.track, meta.trackVariant].filter(Boolean).join(' · '),
    car: meta => meta.car ?? '',
    bestWithoutValidLaps: true,
  },
  timing: summary => ({ qualyMs: summary.best_qualy_ms || null, raceMs: summary.best_race_ms || null }),
}
