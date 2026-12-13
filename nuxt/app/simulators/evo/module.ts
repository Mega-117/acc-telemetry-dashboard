// PIP-794: AC EVO as it is today. PIP-797: its sessions stay the cloud ones; the telemetry of its laps is on this PC
// (the EVO logger's own folder), read through the shared local-game calls, Develop and source builds only.
import { formatCarName, formatTrackName } from '~/utils/telemetryFormat'
import type { LocalGameBridge } from '~/services/telemetry/lapSources'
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
  local: {
    list: async (b: LocalGameBridge) => (b.localGameListSessions ? await b.localGameListSessions('evo') : null) ?? [],
    readLap: async (b: LocalGameBridge, file: string) => b.localGameReadLap ? b.localGameReadLap('evo', file) : null,
  },
  presentation: {
    track: meta => formatTrackName(meta.track ?? ''),
    car: meta => formatCarName(meta.car ?? ''),
    bestWithoutValidLaps: false,
  },
}
