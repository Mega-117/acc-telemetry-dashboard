import { collection, limit, query, where } from 'firebase/firestore'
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
let recent: { track: string, at: number, incomplete: boolean, rows: Time[] } | undefined
let owner = ''

export function clearRanking() {
  cache.clear()
  recent = undefined
  owner = ''
}

export function trackKeys(track: string) {
  const title = track.split('_').map(part => part.charAt(0).toUpperCase()+part.slice(1))
  return [...new Set([track, track.toUpperCase(), track.charAt(0).toUpperCase()+track.slice(1),
    title.join('_'), title.join(' '), track.replaceAll('_',' ')])]
}

// Only read the requested circuit. Revalidate session membership, never retain raw telemetry.
export async function readRanking(viewer: string, track: string, signal: AbortSignal, force = false) {
  if (signal.aborted) return { rows: [], incomplete: true }
  if (owner !== viewer) clearRanking()
  owner = viewer
  if (!force && recent?.track === track && Date.now() - recent.at < (recent.incomplete ? 30000 : 120000)) {
    return { rows: recent.rows, incomplete: recent.incomplete }
  }
  const profiles = await trackedGetDocs(query(collection(db,'publicProfiles'),limit(maxProfiles+1)),caller)
  if (profiles.docs.length > maxProfiles) throw new RankingCapacityError()
  if (profiles.metadata?.fromCache) throw new Error('Ranking requires an online snapshot')
  const names = new Map<string,string>([[viewer,'']])
  for (const profile of profiles.docs) {
    const nick = profile.data().nickname
    names.set(profile.id, typeof nick === 'string' ? nick.trim().slice(0,40) : '')
  }
  const drivers = [...names.keys()]
  const jobs: { uid: string, id: string, hash: string }[] = []
  const rows: Time[] = []
  let incomplete = false
  let remaining = maxSessions
  async function worker() {
    while (!signal.aborted) {
      const uid = drivers.shift()
      if (!uid) break
      const sessions = await trackedGetDocs(query(collection(db,'users',uid,'sessions'),
        where('meta.track','in',trackKeys(track)),limit(remaining+1)),caller).catch(() => null)
      if (!sessions || sessions.metadata?.fromCache) { incomplete = true; continue }
      remaining -= sessions.docs.length
      if (remaining < 0) throw new RankingCapacityError()
      for (const doc of sessions.docs) {
        const data = doc.data()
        if ((data.meta?.gameId || 'acc') !== 'acc' || data.rawChunkCount === 0) continue
        jobs.push({uid, id: doc.id, hash: data.fileHash})
      }
    }
    while (!signal.aborted) {
      const job = jobs.shift()
      if (!job) break
      const key = JSON.stringify([track,job.uid,job.id,job.hash])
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
  await Promise.all(Array.from({length:6},worker))
  if (!signal.aborted && owner === viewer) recent = {track, incomplete, at: Date.now(), rows}
  return { rows, incomplete }
}
