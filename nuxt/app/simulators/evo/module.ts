// PIP-794: AC EVO as it is today (its own pages come with PIP-797).
import { formatCarName, formatTrackName } from '~/utils/telemetryFormat'
import { ALL_SECTIONS, type SimulatorModule } from '../contracts'

export const evoModule: SimulatorModule = {
  id: 'evo',
  label: 'Assetto Corsa EVO',
  name: 'Assetto Corsa EVO',
  experimental: true,
  logo: '/images/games/evo.png',
  visibility: 'always',
  sections: ALL_SECTIONS,
  sessionSource: 'cloud',
  presentation: {
    track: meta => formatTrackName(meta.track ?? ''),
    car: meta => formatCarName(meta.car ?? ''),
    bestWithoutValidLaps: false,
  },
}
