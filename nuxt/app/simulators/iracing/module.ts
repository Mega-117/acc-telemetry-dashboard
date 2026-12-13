// PIP-793/794: iRacing, read from this PC (sessions imported from the .ibt files); Develop and dev Suite only, the
// Electron side answers nothing elsewhere. Names as the game writes them; bests decided by the import.
import type { SimulatorModule } from '../contracts'

export const iracingModule: SimulatorModule = {
  id: 'iracing',
  label: 'iRacing',
  name: 'iRacing',
  experimental: true,
  logo: '/images/games/iracing.svg',
  visibility: 'withLocalData',
  sections: ['panoramica', 'sessioni'],
  sessionSource: 'local',
  localSessionPrefix: 'iracing_',
  presentation: {
    track: meta => [meta.track, meta.trackVariant].filter(Boolean).join(' · '),
    car: meta => meta.car ?? '',
    bestWithoutValidLaps: true,
  },
  timing: summary => ({ qualyMs: summary.best_qualy_ms || null, raceMs: summary.best_race_ms || null }),
}
