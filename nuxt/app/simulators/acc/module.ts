// PIP-794: ACC as it is today. Every field points to the behaviour the shared code had before the registry.
import { formatCarName, formatTrackName } from '~/utils/telemetryFormat'
import { ALL_SECTIONS, type SimulatorModule } from '../contracts'

export const accModule: SimulatorModule = {
  id: 'acc',
  label: 'ACC',
  name: 'Assetto Corsa Competizione',
  experimental: false,
  logo: '/images/games/acc.png',
  visibility: 'always',
  sections: ALL_SECTIONS,
  sessionSource: 'cloud',
  presentation: {
    track: meta => formatTrackName(meta.track ?? ''),
    car: meta => formatCarName(meta.car ?? ''),
    bestWithoutValidLaps: false,
  },
}
