import { collection, limit, query, where } from 'firebase/firestore'
import { rankingRevision } from '~/services/telemetry/rankingRevision'
import { db } from '~/config/firebase'
import { trackedGetDocs } from '~/composables/useFirebaseTracker'
import { readCloudSessionRaw } from './statsRepository'
import { extractTimes, type Time } from '~/services/telemetry/accRanking'

// A circuit must fit in one complete result. Never assign positions to a truncated sample.
export class RankingCapacityError extends Error {}
const maxProfiles = 100
const maxSessions = 1200
const caller = 'AccRankingRepository'
const cache = new Map<string, Time[]>()
type Snapshot = { rows: Time[], incomplete: boolean }
type Flight = { controller: AbortController, readers: number, result: Promise<Snapshot> }
const recent = new Map<string, Snapshot & { at: number, overLimit?: boolean }>()
const pending = new Map<string, Flight>()
const cancelled = (): Snapshot => ({ rows: [], incomplete: true })
let owner = ''
let seenRevision = rankingRevision.value

export function clearRanking() {
  cache.clear()
  recent.clear()
  for (const flight of pending.values()) flight.controller.abort()
  pending.clear()
  owner = ''
}

export function trackKeys(track: string) {
  const title = track.split('_').map(part => part.charAt(0).toUpperCase()+part.slice(1))
  return [...new Set([track, track.toUpperCase(), track.charAt(0).toUpperCase()+track.slice(1),
    title.join('_'), title.join(' '), track.replaceAll('_',' ')])]
}

// Only read the requested circuit. Revalidate session membership, never retain raw telemetry.
export async function readRanking(viewer: string, track: string, signal: AbortSignal, force = false, game = 'acc') {
  if (game !== 'acc') throw new Error('Unsupported ranking game')
  const board = JSON.stringify([game,track])
  if (signal.aborted) return { rows: [], incomplete: true }
  if (owner !== viewer || (seenRevision !== rankingRevision.value && rankingRevision.value.uid === viewer)) clearRanking()
  seenRevision = rankingRevision.value
  owner = viewer
  const hit = recent.get(board)
  if (!force && hit && Date.now() - hit.at < (hit.incomplete ? 30000 : 120000)) {
    recent.delete(board)
    recent.set(board, hit)
    if (hit.overLimit) throw new RankingCapacityError()
    return { rows: hit.rows, incomplete: hit.incomplete }
  }
  recent.delete(board)
  let flight = pending.get(board)
  // Manual refresh bypasses stored results, but never cancels another active reader.
  if (!flight || flight.controller.signal.aborted) {
    const controller = new AbortController()
    const remember = (data: Snapshot, overLimit = false) => {
      if (controller.signal.aborted || owner !== viewer) return cancelled()
      // Keep at most five recent circuits. The cache holds lap minima, never raw telemetry.
      if (recent.size >= 5) recent.delete(recent.keys().next().value!)
      recent.set(board, { ...data, at: Date.now(), overLimit })
      return data
    }
    const result = fetchCircuit(viewer,game,track,controller.signal).then(remember, error => {
      if (error instanceof RankingCapacityError) remember({ rows: [], incomplete: false }, true)
      throw error
    }).finally(() => {
      if (pending.get(board)?.controller === controller) pending.delete(board)
    })
    flight = { controller, result, readers: 0 }
    pending.set(board, flight)
  }
  return subscribe(flight,signal)
}

async function subscribe(flight: Flight, signal: AbortSignal) {
  flight.readers++
  const detach = () => {
    if (--flight.readers === 0) flight.controller.abort()
  }
  signal.addEventListener('abort',detach,{once:true})
  try {
    const result = await flight.result
    return signal.aborted || flight.controller.signal.aborted ? cancelled() : result
  } catch (error) {
    if (signal.aborted || flight.controller.signal.aborted) return cancelled()
    throw error
  } finally {
    signal.removeEventListener('abort',detach)
    if (!signal.aborted) flight.readers--
  }
}

async function fetchCircuit(viewer: string, game: string, track: string, signal: AbortSignal): Promise<Snapshot> {
  // Enable only after deploying the read rule, server triggers and historical import.
  // Never fall back to N session reads on a projection error.
  if (import.meta.env.VITE_ACC_RANKING_PROJECTION === '1') {
    const pages = await trackedGetDocs(query(collection(db,'rankingGames',game,'tracks',track,'pages')),caller)
    if (signal.aborted) return cancelled()
    if (pages.metadata?.fromCache) throw new Error('Ranking requires an online snapshot')
    const rows = pages.docs.flatMap(page => {
      const data = page.data()
      if (data.version !== 1 || data.game !== game || data.track !== track || !Array.isArray(data.rows)) throw new Error('Invalid ranking page')
      return data.rows as Time[]
    })
    return { rows, incomplete:false }
  }
  const profiles = await trackedGetDocs(query(collection(db,'publicProfiles'),limit(maxProfiles+1)),caller)
  if (signal.aborted) return cancelled()
  if (profiles.docs.length > maxProfiles) throw new RankingCapacityError()
  if (profiles.metadata?.fromCache) throw new Error('Ranking requires an online snapshot')
  const names = new Map<string,string>([[viewer,'']])
  for (const profile of profiles.docs) {
    const nick = profile.data().nickname
    const nickname = typeof nick === 'string' ? nick.trim().slice(0,40) : ''
    if (nickname.toLowerCase().replace(/\s+/g, '') === 'ginoadmin') names.delete(profile.id)
    else names.set(profile.id, nickname)
  }
  const drivers = [...names.keys()]
  const jobs: { uid: string, id: string, hash: string }[] = []
  const rows: Time[] = []
  let incomplete = false
  let remaining = maxSessions
  async function loadMetadata() {
    while (!signal.aborted) {
      const uid = drivers.shift()
      if (!uid) break
      const sessions = await trackedGetDocs(query(collection(db,'users',uid,'sessions'),
        where('meta.track','in',trackKeys(track)),limit(remaining+1)),caller).catch(() => null)
      if (!sessions || sessions.metadata?.fromCache) { incomplete = true; continue }
      remaining -= sessions.docs.length
      if (remaining < 0) {
        drivers.length = 0
        throw new RankingCapacityError()
      }
      for (const doc of sessions.docs) {
        const data = doc.data()
        if ([data.gameId,data.game_id,data.meta?.gameId,data.meta?.game_id].some(tag => tag != null && tag !== game) || data.rawChunkCount === 0) continue
        jobs.push({uid, id: doc.id, hash: data.fileHash})
      }
    }
  }
  async function loadMinima() {
    while (!signal.aborted) {
      const job = jobs.shift()
      if (!job) break
      const key = JSON.stringify([game,track,job.uid,job.id,job.hash])
      let times = cache.get(key)
      if (!times) {
        const result = await readCloudSessionRaw(job.uid,job.id,true).catch(() => null)
        const raw = result?.raw
        if (signal.aborted) return
        if (!raw) { incomplete = true; continue }
        times = extractTimes(raw,track,job.uid,'')
        if (job.hash && owner === viewer) {
          if (cache.size >= 1500) cache.delete(cache.keys().next().value!)
          cache.set(key,times)
        }
      }
      for (const time of times) rows.push({ ...time, name: names.get(job.uid) || '' })
    }
  }
  // Never start chunk reads for a track which exceeds the metadata budget.
  // Each query spends only the remaining budget plus one document to detect overflow.
  await loadMetadata()
  await Promise.all(Array.from({length:6},loadMinima))
  return { rows, incomplete }
}
