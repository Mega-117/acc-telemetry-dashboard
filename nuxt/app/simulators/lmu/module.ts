// PIP-795 (owner 13/12): Le Mans Ultimate, recorded live by its own logger from the game's shared memory (and past
// sessions from its results files, times only). Everything on this PC; Develop and dev Suite only (the Electron side
// answers nothing elsewhere). Shown in the selector once the game is installed. Names as the game writes them;
// qualifying and race bests from the game's own session kind.
import type { SimulatorModule } from '../contracts'
import type { LocalGameBridge } from '~/services/telemetry/lapSources'

export const lmuModule: SimulatorModule = {
  id: 'lmu',
  label: 'Le Mans Ultimate',
  name: 'Le Mans Ultimate',
  experimental: true,
  logo: '/images/games/lmu.svg',
  visibility: 'withLocalData',
  sections: ['panoramica', 'sessioni'],
  sessionSource: 'local',
  detailTexts: 'sessionDetail.lmu',
  localSessionPrefix: 'lmu_',
  local: {
    list: async (b: LocalGameBridge) => (b.localGameListSessions ? await b.localGameListSessions('lmu') : null) ?? [],
    readLap: async (b: LocalGameBridge, file: string) => b.localGameReadLap ? b.localGameReadLap('lmu', file) : null,
    installed: async (b: LocalGameBridge) => b.localGameInstalled ? (await b.localGameInstalled('lmu')) === true : false,
  },
  presentation: {
    track: meta => meta.track ?? '',
    car: meta => meta.car ?? '',
    // Sessions from the results files have no validity: their best is still shown (never an invalid lap).
    bestWithoutValidLaps: true,
  },
  timing: summary => ({ qualyMs: summary.best_qualy_ms || null, raceMs: summary.best_race_ms || null }),
}
