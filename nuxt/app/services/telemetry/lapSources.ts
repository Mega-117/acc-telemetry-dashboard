// PIP-623: da dove arrivano i giri della Telemetria. Ogni giro ha un descrittore esplicito
// (numero, tempo, sessione, proprietario, origine): il pannello non deduce piu' l'identita'
// dal nome del file, e i giri di altre origini (pilota del coach, i miei, condivisi) non si
// confondono con quelli della sessione mostrata.
import { noteLapFiles, readLapTraceCached } from './lapReadCache'
import { listPilotLaps, fetchPilotLap, type LapsArchiveDeps } from './lapsArchiveClient'

/** PIP-646: 'best' = your fastest laps on the track from every session, 'ideal' = the stitched best sectors. */
// PIP-695: 'history' = a lap of another session of the shown driver, 'driver' = another driver's lap, both picked in "Cambia".
// dev.10: 'coach' = a coach lap shipped with the program (from the coach's replays, fuel unknown).
export type LapOrigin = 'local' | 'pilot' | 'own' | 'shared' | 'best' | 'ideal' | 'library' | 'compare' | 'history' | 'driver' | 'coach'

export interface LapDescriptor {
  id: string
  lapNumber: number
  lapTimeMs: number
  /** null = da decidere con i giri della sessione (solo per l'origine locale). */
  valid: boolean | null
  sessionToken: string
  ownerUid: string | null
  origin: LapOrigin
}

export interface LapSource {
  list(sessionToken: string): Promise<LapDescriptor[]>
  read(descriptor: LapDescriptor): Promise<unknown>
}

export interface LocalLapBridge {
  listLapTraces?: (filter?: { sessionToken?: string, track?: string, car?: string, game?: string, fastest?: boolean, exceptSessionToken?: string, exceptCar?: string, limit?: number }) => Promise<{ id: string, version?: string }[] | null>
  readLapTrace?: (id: string) => Promise<unknown>
}

const LOCAL_ID = /(?:^|\/)lap_(\d{8}_\d{6})_L(\d{3})_(\d+)ms\.json\.gz$/

export function parseLocalLapId(id: string): { sessionToken: string, lapNumber: number, lapTimeMs: number } | null {
  const match = LOCAL_ID.exec(id)
  return match ? { sessionToken: match[1]!, lapNumber: Number(match[2]), lapTimeMs: Number(match[3]) } : null
}

function localDescriptors(bridge: LocalLapBridge, items: { id: string, version?: string }[] | null, origin: LapOrigin): LapDescriptor[] {
  noteLapFiles(bridge, items)
  return (items ?? []).flatMap((item) => {
    const parsed = parseLocalLapId(item.id)
    return parsed ? [{ id: item.id, ...parsed, valid: null, ownerUid: null, origin }] : []
  })
}

/** Giri del PC (la sessione mostrata), letti tramite Electron. */
export function electronLapSource(bridge: LocalLapBridge): LapSource {
  return {
    // PIP-794: the PC's lap archive is ACC's; the request says so.
    async list(sessionToken) { return localDescriptors(bridge, await bridge.listLapTraces!({ sessionToken, game: 'acc' }), 'local') },
    async read(descriptor) { return readLapTraceCached(bridge, descriptor.id) }, // PIP-728: read once until its file changes
  }
}

/**
 * I miei giri sul PC per la stessa pista e auto (il coach li usa come riferimento). PIP-794: sempre di un gioco solo:
 * la cartella dei giri del PC è di ACC, e il programma risponde vuoto per ogni altro gioco.
 */
export async function listOwnLaps(bridge: LocalLapBridge, track: string, car: string, game: string): Promise<LapDescriptor[]> {
  if (typeof bridge.listLapTraces !== 'function') return []
  return localDescriptors(bridge, await bridge.listLapTraces({ track, car, game }), 'own').map(d => ({ ...d, id: `own:${d.id}` }))
}

/**
 * PIP-646: i miei giri più veloci (validi e completi) su questa pista, fuori dalla sessione mostrata: con questa
 * auto, oppure (`otherCars`) con le altre auto. Le esclusioni valgono prima del limite, nel programma.
 */
export async function listFastestLaps(bridge: LocalLapBridge, o: { track: string, car: string, game: string, exceptSessionToken: string | null, otherCars?: boolean, limit: number }): Promise<LapDescriptor[]> {
  if (typeof bridge.listLapTraces !== 'function') return []
  const items = await bridge.listLapTraces({ track: o.track, game: o.game, fastest: true, limit: o.limit, ...(o.otherCars ? { exceptCar: o.car } : { car: o.car }),
    ...(o.exceptSessionToken ? { exceptSessionToken: o.exceptSessionToken } : {}) })
  return localDescriptors(bridge, items, 'best').map(d => ({ ...d, id: `best:${d.id}`, valid: true }))
}

/** Giri di una sessione del pilota collegato, dall'archivio online (vista coach). */
export function pilotLapSource(pilotUid: string, deps: LapsArchiveDeps, shared: string | null = null): LapSource {
  return {
    async list(sessionToken) {
      const laps = await listPilotLaps(pilotUid, sessionToken, deps, shared)
      return laps.flatMap((lap) => lap.lapId && lap.lapNumber !== null && lap.lapTimeMs !== null
        ? [{ id: `pilot:${lap.lapId}`, lapNumber: lap.lapNumber, lapTimeMs: lap.lapTimeMs, valid: lap.valid, sessionToken, ownerUid: pilotUid, origin: 'pilot' as const }]
        : [])
    },
    async read(descriptor) {
      return (await fetchPilotLap(pilotUid, descriptor.sessionToken, descriptor.id.replace(/^pilot:/, ''), deps, shared)).trace
    },
  }
}

/** PIP-793: the iRacing sessions imported on this PC from the game's .ibt files (local only, never synced). */
export interface IracingSessionLap { lap_number: number, lap_time_ms: number, validity?: string, pit?: boolean, file: string | null, sector_times_ms?: number[] | null }
export interface IracingSession { sessionId: string, sessionToken: string, fileName: string, meta: Record<string, unknown>, summary: Record<string, unknown>, laps: IracingSessionLap[] }
export interface IracingBridge {
  iracingListSessions?: () => Promise<IracingSession[] | null>
  iracingReadLap?: (file: string) => Promise<unknown>
}
/** PIP-796: the program's calls for every local game (its private folder on this PC). */
export interface LocalGameBridge extends IracingBridge {
  localGameListSessions?: (gameId: string) => Promise<IracingSession[] | null>
  localGameReadLap?: (gameId: string, file: string) => Promise<unknown>
  localGameInstalled?: (gameId: string) => Promise<boolean>
}
/** How a local game's sessions and laps are read (declared by the game's module). */
export interface LocalGameAccess {
  list(bridge: LocalGameBridge): Promise<IracingSession[]>
  readLap(bridge: LocalGameBridge, file: string): Promise<unknown>
  /** The game is installed on this PC (PIP-795: LMU's logo before its first session). */
  installed?(bridge: LocalGameBridge): Promise<boolean>
}

/**
 * Laps of one session of a local game, read through Electron from the game's private folder. `snapshot`: the
 * session the page already shows, so the laps come from the same import as its header (Astra 13/12).
 */
export function localLapSource(gameId: string, access: LocalGameAccess, bridge: LocalGameBridge, snapshot: IracingSession | null = null): LapSource {
  const prefix = `${gameId}:`
  return {
    async list(sessionToken) {
      const sessions = snapshot ? [snapshot] : await access.list(bridge)
      const session = sessions.find(s => s.sessionToken === sessionToken)
      // A lap with its time only (LMU's results files) has no trace to open.
      return (session?.laps ?? []).filter(lap => typeof lap.file === 'string').map(lap => ({
        id: `${prefix}${lap.file}`, lapNumber: lap.lap_number, lapTimeMs: lap.lap_time_ms,
        // A lap's validity as the game's logger recorded it (EVO); iRacing's files have none: unknown, never "valid" by default.
        valid: lap.validity === 'valid' ? true : lap.validity === 'invalid' ? false : null, sessionToken, ownerUid: null, origin: 'local' as const,
      }))
    },
    async read(descriptor) { return access.readLap(bridge, descriptor.id.slice(prefix.length)) },
  }
}
