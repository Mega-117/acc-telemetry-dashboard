import { collection, deleteField, doc, FieldPath, limit, query, where, type Firestore } from 'firebase/firestore'
import { trackedGetDocs, trackedOnSnapshot, trackedRunTransaction, trackedWriteBatch } from '~/composables/useFirebaseTracker'
import { applyJob, contribution, decode } from '~/services/telemetry/sparkRanking'
import type { Time } from '~/services/telemetry/accRanking'
import { CAR_CATEGORIES } from '~/utils/telemetryFormat'

const caller = 'SparkRanking'
const jobs = (uid:string) => 'users/'+uid+'/sparkJobs'

export function enqueue(batch:Pick<ReturnType<typeof trackedWriteBatch>,'set'>,db:Firestore,uid:string,id:string,raw:unknown) {
  batch.set(doc(db,jobs(uid),id),{pending:true,...contribution(raw,uid)},{merge:true})
}

export async function deleteSession(db:Firestore,uid:string,id:string) {
  const batch = trackedWriteBatch(db,caller)
  batch.delete(doc(db,'users',uid,'sessions',id))
  enqueue(batch,db,uid,id,null)
  await batch.commit()
  await processJob(db,uid,id).catch(()=>console.warn('Ranking removal queued'))
}

export async function processJob(db:Firestore,uid:string,id:string) {
  const commit = (withdraw=false) => trackedRunTransaction(db,caller,doc(db,jobs(uid),id),tx=>applyJob({
    get:async path=>(await tx.get(doc(db,path))).data(),
    set:(path,data)=>tx.set(doc(db,path),data),
    remove:path=>tx.delete(doc(db,path)),
    publish:(path,key,value)=>{
      const field = new FieldPath(key)
      if (value) tx.set(doc(db,path),{[key]:value},{mergeFields:[field]})
      else tx.update(doc(db,path),field,deleteField())
    },
  },uid,id,withdraw))
  try { await commit() } catch (error) {
    // A concurrent page creation can fail the create rule before a conflict is reported.
    if ((error as {code?:string}).code!=='permission-denied') throw error
    try { await commit() } catch (retry) {
      if ((retry as {code?:string}).code!=='permission-denied') throw retry
      await commit(true)
    }
  }
}

export function startWorker(db:Firestore,uid:string,signal:AbortSignal) {
  if (signal.aborted) return
  const queue = new Set<string>()
  const failures = new Map<string,{due:number,delay:number}>()
  let running = false
  let stop:()=>void = ()=>{}
  let retry:ReturnType<typeof setTimeout>|undefined
  async function drain() {
    if (running) return
    running = true
    try {
      while (queue.size && !signal.aborted) {
        const id = [...queue].find(key=>(failures.get(key)?.due??0)<=Date.now())
        if (!id) {
          retry = setTimeout(drain,30000)
          break
        }
        queue.delete(id)
        try {
          await processJob(db,uid,id)
          failures.delete(id)
        } catch {
          const delay = Math.min(3600000,2*(failures.get(id)?.delay??30000))
          failures.set(id,{due:Date.now()+delay,delay})
          queue.add(id)
          console.warn('Spark ranking update deferred')
        }
      }
    } finally { running=false }
  }
  function subscribe() {
    if (signal.aborted) return
    // Only the owner's outstanding work. A failed prefix must not starve newer sessions.
    stop = trackedOnSnapshot(query(collection(db,jobs(uid)),where('pending','==',true)),caller,snap=>{
      if (signal.aborted || snap.metadata.fromCache || snap.metadata.hasPendingWrites) return
      queue.clear()
      for (const record of snap.docs) queue.add(record.id)
      if (!running) clearTimeout(retry)
      void drain()
    },()=>{ if (!signal.aborted) reconnect=setTimeout(subscribe,60000) })
  }
  let reconnect:ReturnType<typeof setTimeout>|undefined
  signal.addEventListener('abort',()=>{stop();clearTimeout(retry);clearTimeout(reconnect)},{once:true})
  subscribe()
}

export function listenRanking(db:Firestore,track:string,category:string,signal:AbortSignal,
  next:(rows:Time[],partial:boolean)=>void,failed:(error:unknown)=>void) {
  if (signal.aborted) return
  const categories = category ? [category] : CAR_CATEGORIES
  const results = new Map<string,{rows:Time[],partial:boolean}>()
  for (const cat of categories) {
    const board = track+'~'+cat
    const stop = trackedOnSnapshot(collection(db,'sparkAcc',board,'pages'),caller,snap=>{
      if (signal.aborted) return
      const rows:Time[] = []
      let partial = snap.metadata.fromCache
      for (const page of snap.docs) {
        for (const [uid,entry] of Object.entries(page.data())) {
          try {
            if (typeof entry.name!=='string') throw Error('Invalid profile')
            if (entry.name.toLowerCase().replace(/\s+/g,'')!=='ginoadmin')
              rows.push(...decode(board,uid,entry.name,entry.laps))
          } catch { partial=true }
        }
      }
      results.set(cat,{rows,partial})
      if (results.size===categories.length) {
        const values = [...results.values()]
        next(values.flatMap(x=>x.rows),values.some(x=>x.partial))
      }
    },error=>{ if (!signal.aborted) failed(error) })
    signal.addEventListener('abort',stop,{once:true})
  }
}

export async function removeBoards(db:Firestore,uid:string) {
  // Remove jobs first. Any in-flight transaction must then retry on the missing job.
  for (const kind of ['sparkJobs','sparkBoards','sparkBuckets']) {
    for (;;) {
      const page = await trackedGetDocs(query(collection(db,'users',uid,kind),limit(100)),caller)
      if (page.metadata.fromCache) throw Error('Online cleanup required')
      if (page.empty) break
      const batch = trackedWriteBatch(db,caller)
      for (const record of page.docs) {
        if (kind==='sparkBoards') batch.set(doc(db,'sparkAcc',record.id,'pages',record.data().page),
          {[uid]:deleteField()},{mergeFields:[new FieldPath(uid)]})
        batch.delete(record.ref)
      }
      await batch.commit()
    }
  }
}

export async function refreshNames(db:Firestore,uid:string) {
  const boards = await trackedGetDocs(collection(db,'users',uid,'sparkBoards'),caller)
  for (const record of boards.docs) {
    await trackedRunTransaction(db,caller,record.ref,async tx=>{
      const data = (await tx.get(record.ref)).data()
      if (!data?.laps) return
      const name = (await tx.get(doc(db,'publicProfiles',uid))).data()?.nickname
      if (typeof name!=='string' || name===data.name) return
      tx.update(record.ref,{name})
      const ref = doc(db,'sparkAcc',record.id,'pages',data.page)
      tx.set(ref,{[uid]:{name,laps:data.laps}},{mergeFields:[new FieldPath(uid)]})
    })
  }
}
