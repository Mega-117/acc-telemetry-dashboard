import { extractTimes, grips, rankingCategory, type Time } from './accRanking'
import { CAR_CATEGORIES } from '~/utils/telemetryFormat'

const encode = (rows:Time[]) => JSON.stringify(rows.map(r =>
  [r.car,r.ms,r.grip,r.dry,r.type,r.fuel,r.road,r.air]))

export function contribution(raw:unknown, uid:string) {
  const track = String((raw as {session_info?:{track?:string}})?.session_info?.track || '').toLowerCase().replaceAll(' ','_')
  const rows = /^[a-z0-9_-]{1,80}$/.test(track) ? extractTimes(raw,track,uid,'') : []
  const first = rows[0]
  if (!first || first.car.length > 120) return {board:'',laps:''}
  return {board:track+'~'+rankingCategory(first.car),laps:encode(rows)}
}

export function decode(board:string, uid:string, name:string, laps:string):Time[] {
  const category = board.split('~')[1]
  if (!CAR_CATEGORIES.some(c=>c===category)) throw Error('Unknown category')
  const values = JSON.parse(laps)
  if (!Array.isArray(values) || !values.length) throw Error('Missing minima')
  return values.map(tuple=>{
    if (!Array.isArray(tuple) || tuple.length!==8) throw Error('Invalid lap')
    const [car,ms,grip,dry,type,fuel,road,air] = tuple
    if (typeof car!=='string' || !car || car.length>120 || rankingCategory(car)!==category ||
        !Number.isSafeInteger(ms) || ms<=0 || !Number.isSafeInteger(type) || !grips.includes(grip) ||
        typeof dry!=='boolean' || (dry && grips.indexOf(grip)>2) ||
        [fuel,road,air].some(n=>n!==null && !Number.isFinite(n))) throw Error('Invalid lap fields')
    return {uid,name,car,ms,grip,dry,type,fuel:fuel??NaN,road:road??NaN,air:air??NaN}
  })
}

function minima(board:string, sources:Record<string,string>) {
  const best = new Map<string,Time>()
  for (const id of Object.keys(sources).sort()) {
    for (const row of decode(board,'','',sources[id]!)) {
      const key = JSON.stringify([row.car,row.grip,row.dry])
      if (row.ms < (best.get(key)?.ms ?? Infinity)) best.set(key,row)
    }
  }
  return encode([...best.keys()].sort().map(key=>best.get(key)!))
}

// Shared by the owner transaction and the one-time importer. No Firebase credentials in the client.
type IndexData = {
  pending?:boolean, applied?:string, board?:string, laps?:string, page?:string,
  nickname?:string, name?:string, sessions?:Record<string,string>, summaries?:Record<string,string>
}
export interface IndexTransaction {
  get(path:string):Promise<IndexData|undefined>
  set(path:string,data:Record<string,unknown>):void
  remove(path:string):void
  publish(path:string,uid:string,entry:{name:string,laps:string}|null):void
}

export async function applyJob(tx:IndexTransaction, uid:string, id:string, withdraw=false) {
  const base = 'users/'+uid
  const path = base+'/sparkJobs/'+id
  const job = await tx.get(path)
  if (!job?.pending) return
  if (withdraw && job.board) throw Error('Ranking publication denied')
  const profile = withdraw ? undefined : await tx.get('publicProfiles/'+uid)
  const name = profile?.nickname
  if (job.board && typeof name!=='string') throw Error('Profile not ready')
  const board = name?.toLowerCase().replace(/\s+/g,'')==='ginoadmin' ? '' : job.board ?? ''
  const changes:Array<()=>void> = []
  // Bound private reads even for drivers with many sessions at a single track.
  const bucket = [...id].reduce((n,c)=>(n*31+c.charCodeAt(0))%32,0)
  for (const key of new Set<string>([job.applied ?? '',board])) {
    if (!key) continue
    if (!/^[a-z0-9_-]{1,80}~(GT3|GT4|CUP|GT2|ST|TCX)$/.test(key)) throw Error('Invalid board')
    const index = base+'/sparkBoards/'+key
    const shard = base+'/sparkBuckets/'+key+'_'+bucket
    const previous = await tx.get(index)
    const sessions = new Map<string,string>(Object.entries((await tx.get(shard))?.sessions ?? {}))
    if (key===board) sessions.set(id,job.laps ?? '')
    else sessions.delete(id)
    const summaries:Record<string,string> = {...previous?.summaries}
    const data = Object.fromEntries(sessions)
    if (sessions.size) summaries[bucket] = minima(key,data)
    else delete summaries[bucket]
    const laps = minima(key,summaries)
    const active = Object.keys(summaries).length>0
    const pages = 'sparkAcc/'+key+'/pages/'
    let page = previous?.page ?? '0'
    if (active && !previous) {
      for (let i=0;i<16;i++) {
        page = String(i)
        const members = await tx.get(pages+page) ?? {}
        if (Object.hasOwn(members,uid) || Object.keys(members).length<64) break
        if (i===15) throw Error('Ranking capacity reached')
      }
    }
    if (new TextEncoder().encode(laps).length>12000) throw Error('Driver capacity reached')
    changes.push(()=>{
      if (sessions.size) tx.set(shard,{sessions:data})
      else tx.remove(shard)
      if (active) {
        tx.set(index,{page,summaries,name:name??'',laps:withdraw?'':laps})
        if (withdraw) tx.publish(pages+page,uid,null)
        else if (previous?.name!==name || previous?.laps!==laps) tx.publish(pages+page,uid,{name:name??'',laps})
      } else if (previous) {
        tx.remove(index)
        tx.publish(pages+page,uid,null)
      }
    })
  }
  for (const write of changes) write()
  if (board) tx.set(path,{pending:false,applied:board})
  else tx.remove(path)
}
