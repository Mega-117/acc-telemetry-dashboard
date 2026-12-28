import { isDeepStrictEqual } from 'node:util'
import { extractTimes } from './laps.mjs'

// Register only simulators whose metadata and lap adapters are implemented.
const adapter = { game: 'acc', extract: extractTimes }
const scope = db => db.collection('rankingGames').doc(adapter.game)
const pageBudget = 500_000
const validKey = /^[a-z0-9_]{1,80}$/
const compare = (a,b) => a < b ? -1 : a > b ? 1 : 0
const bucket = row => JSON.stringify([row.uid,row.car,row.grip,row.dry])

// Each page is a bounded array. A transaction publishes all pages of a circuit together.
export function pack(rows, budget = pageBudget) {
  const best = new Map()
  for (const row of rows) {
    const key = bucket(row)
    if (!best.has(key) || row.ms < best.get(key).ms) best.set(key, row)
  }
  const pages = []
  let bytes = 0
  for (const key of [...best.keys()].sort()) {
    const row = best.get(key)
    const size = Buffer.byteLength(JSON.stringify(row)) + 128
    if (size > budget) throw new RangeError('Oversized lap')
    if (!pages.length || bytes + size > budget) {
      pages.push([])
      bytes = 0
    }
    pages.at(-1).push(row)
    bytes += size
  }
  return pages
}

async function contribution(tx, session, profile, uid) {
  if (!session.exists || !profile.exists) return null
  const nick = profile.get('nickname')
  const name = typeof nick === 'string' ? nick.trim().slice(0,40) : ''
  if (name.toLowerCase().replace(/\s+/g,'') === 'ginoadmin') return null
  const {meta,gameId,game_id,rawChunkCount: count} = session.data()
  const track = String(meta?.track || '').toLowerCase().replaceAll(' ','_')
  if (!validKey.test(track) || [meta?.gameId,meta?.game_id,gameId,game_id].some(tag => tag != null && tag !== adapter.game) || count === 0) return null
  const chunks = await tx.get(session.ref.collection('rawChunks').orderBy('idx'))
  if (!chunks.size || (count != null && count !== chunks.size) ||
      chunks.docs.some((d,i) => d.get('idx') !== i || typeof d.get('chunk') !== 'string')) return null
  let raw
  try {
    raw = JSON.parse(chunks.docs.map(d => d.get('chunk')).join(''))
  } catch { return null }
  const rows = adapter.extract(raw,track,uid,name).filter(r => r.car.length <= 120).map(r => ({
    ...r, ...Object.fromEntries(['fuel','air','road'].map(k => [k,Number.isFinite(r[k]) ? r[k] : null])),
  }))
  return rows.length ? {track,rows} : null
}

// Both trigger and historical import read CURRENT state, never the event payload.
// Firestore retries conflicting transactions, including profile changes during an import.
export async function reconcile(db, uid, id) {
  const source = db.collection('users').doc(uid).collection('sessions').doc(id)
  const laps = scope(db).collection('drivers').doc(uid).collection('laps')
  const saved = laps.doc(id)
  return db.runTransaction(async tx => {
    const [session,profile,previous] = await tx.getAll(source,db.collection('publicProfiles').doc(uid),saved)
    const old = previous.data() || null
    const next = await contribution(tx,session,profile,uid)
    if (isDeepStrictEqual(old,next)) return false
    const changes = []
    for (const track of new Set([old?.track,next?.track].filter(Boolean))) {
      const pages = scope(db).collection('tracks').doc(track).collection('pages')
      const current = await tx.get(pages)
      let rows = current.docs.flatMap(d => d.get('rows'))
      // New laps compete with current minima. Only losing an existing contribution
      // requires consulting this pilot's other compact records.
      if (old?.track === track) {
        const others = await tx.get(laps.where('track','==',track))
        rows = rows.filter(r => r.uid !== uid)
        for (const d of others.docs) if (d.id !== id) rows.push(...d.get('rows'))
      }
      if (next?.track === track) rows.push(...next.rows)
      const packed = pack(rows)
      const prior = new Map(current.docs.map(d => [d.id,d]))
      packed.forEach((list,i) => {
        const key = String(i)
        const data = {version:1,game:adapter.game,track,rows:list}
        if (!isDeepStrictEqual(prior.get(key)?.data(),data)) changes.push([pages.doc(key),data])
        prior.delete(key)
      })
      for (const d of prior.values()) changes.push([d.ref,null])
    }
    for (const [ref,data] of [...changes,[saved,next]]) {
      if (data) tx.set(ref,data)
      else tx.delete(ref)
    }
    return true
  })
}

export async function rebuildDriver(db,uid) {
  const sessions = db.collection('users').doc(uid).collection('sessions')
  const saved = scope(db).collection('drivers').doc(uid).collection('laps')
  const [present,known] = await Promise.all([sessions.select().get(),saved.select().get()])
  const ids = new Set([...known.docs,...present.docs].map(d => d.id))
  let changed = 0
  for (const id of [...ids].sort(compare)) if (await reconcile(db,uid,id)) changed++
  return changed
}

export async function backfill(db) {
  const profiles = await db.collection('publicProfiles').select().get()
  const stored = await scope(db).collection('drivers').listDocuments()
  const users = new Set([...profiles.docs,...stored].map(d => d.id))
  let changed = 0
  for (const uid of users) changed += await rebuildDriver(db,uid)
  return {drivers:users.size,changed}
}
