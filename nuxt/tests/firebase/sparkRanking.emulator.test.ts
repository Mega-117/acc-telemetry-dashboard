import { initializeTestEnvironment, type RulesTestEnvironment } from '@firebase/rules-unit-testing'
import { readFileSync } from 'node:fs'
import { disableNetwork,enableNetwork,doc, getDoc, setDoc, updateDoc, deleteField, writeBatch, type Firestore } from 'firebase/firestore'
import { beforeAll, afterAll, expect, it, vi } from 'vitest'
import { enqueue, refreshNames, deleteSession, processJob, removeBoards, listenRanking, startWorker } from '~/repositories/sparkRankingRepository'
import { contribution } from '~/services/telemetry/sparkRanking'

let env: RulesTestEnvironment
const dbFor = (uid:string,verified=true) => env.authenticatedContext(uid,{email_verified:verified}).firestore() as unknown as Firestore
let a:Firestore,b:Firestore
beforeAll(async()=>{
  env=await initializeTestEnvironment({ projectId:'demo-racer-spark', firestore:{rules:readFileSync('../firestore.rules','utf8')} })
  await env.clearFirestore()
  await env.withSecurityRulesDisabled(async ctx=>{
    for(const id of ['a','b','c']){
      await ctx.firestore().doc('publicProfiles/'+id).set({nickname:id})
      if(id!=='c') await ctx.firestore().doc('betaSeats/'+id).set({active:true})
    }
  })
  a=dbFor('a'); b=dbFor('b')
})
afterAll(async()=>env?.cleanup())
function raw(ms:number,car='bmw_m4_gt3'){
  return {session_info:{track:'Monza',car_model:car,session_type:2},stints:[{laps:[
    {is_valid:true,lap_time_ms:ms,track_grip_status:'Fast',rain_intensity:'dry'}
  ]}]}
}
async function publish(db:Firestore,uid:string,id:string,value:unknown){
  const batch=writeBatch(db)
  enqueue(batch,db,uid,id,value)
  await batch.commit()
  await processJob(db,uid,id)
}
const path='sparkAcc/monza~GT3/pages/0'
const board=async()=> (await getDoc(doc(a,path))).data()!
it('rejects tests, foreign owners and non ACC laps',()=>{
  for(const flags of [{game_id:'acevo'},{isTest:true},{ownerId:'b'}])
    expect(contribution({...raw(1),...flags},'a').board).toBe('')
})
it('preserves both drivers on concurrent publish and restores the runner-up after deletion',async()=>{
  await Promise.all([publish(a,'a','one',raw(90000)),publish(b,'b','one',raw(90010))])
  expect(Object.keys(await board()).sort()).toEqual(['a','b'])
  await publish(a,'a','two',raw(89999))
  expect((await board()).a.laps).toContain('89999')
  await publish(a,'a','two',null)
  await processJob(a,'a','two')
  expect((await board()).a.laps).toContain('90000')
},20000)
it('blocks impersonation, unverified reads, private reads and writes without seat',async()=>{
  await expect(updateDoc(doc(b,path),{a:deleteField()})).rejects.toMatchObject({code:'permission-denied'})
  await expect(getDoc(doc(dbFor('a',false),path))).rejects.toMatchObject({code:'permission-denied'})
  await expect(getDoc(doc(b,'users/a/sparkJobs/one'))).rejects.toMatchObject({code:'permission-denied'})
  await expect(setDoc(doc(dbFor('c'),'users/c/sparkJobs/x'),{pending:true})).rejects.toMatchObject({code:'permission-denied'})
})
it('moves a driver, then removes only their data',async()=>{
  await publish(a,'a','one',raw(100000,'bmw_m4_gt4'))
  expect((await board()).a).toBeUndefined()
  expect((await board()).b).toBeTruthy()
  const ref=doc(a,'sparkAcc/monza~GT4/pages/0')
  expect((await getDoc(ref)).data()?.a).toBeTruthy()
  await removeBoards(a,'a')
  expect((await getDoc(ref)).data()?.a).toBeUndefined()
})
it('drains queued jobs and refreshes a live board',async()=>{
  const abort=new AbortController()
  const batch=writeBatch(a)
  enqueue(batch,a,'a','three',raw(80000))
  await batch.commit()
  try {
    await new Promise<void>((resolve,reject)=>{
      listenRanking(b,'monza','GT3',abort.signal,(rows,partial)=>{
        if(!partial && rows.some(r=>r.ms===80000&&r.uid==='a')) resolve()
      },reject)
      startWorker(a,'a',abort.signal)
    })
  } finally {abort.abort()}
},15000)

it('uses a second page only after the first reaches 64 members',async()=>{
  await env.withSecurityRulesDisabled(async ctx=>{
    await ctx.firestore().doc('sparkAcc/spa~GT3/pages/0').set(
      Object.fromEntries(Array.from({length:64},(_,i)=>['p'+i,{name:'p'+i,laps:'[]'}])))
  })
  const value=raw(91234)
  value.session_info.track='spa'
  await publish(a,'a','overflow',value)
  expect((await getDoc(doc(a,'sparkAcc/spa~GT3/pages/1'))).data()?.a.laps).toContain('91234')
  await publish(a,'a','overflow',null)
})
it('replays a queued update after reconnect',async()=>{
  const abort=new AbortController()
  await disableNetwork(a)
  try {
    startWorker(a,'a',abort.signal)
    const batch=writeBatch(a)
    enqueue(batch,a,'a','offline',raw(79999))
    const saved=batch.commit()
    await enableNetwork(a)
    await saved
    await vi.waitFor(async()=>expect((await board()).a?.laps).toContain('79999'),{timeout:10000})
  } finally {abort.abort();await enableNetwork(a)}
},15000)
it('withdraws a record when a pilot loses the beta seat',async()=>{
  await publish(b,'b','spare',raw(99999))
  await setDoc(doc(b,'users/b/sessions/one'),{rawChunkCount:0})
  await env.withSecurityRulesDisabled(async ctx=>ctx.firestore().doc('betaSeats/b').delete())
  await deleteSession(b,'b','one')
  expect((await getDoc(doc(b,'users/b/sessions/one'))).exists()).toBe(false)
  expect((await board()).b).toBeUndefined()
  await removeBoards(b,'b')
})
it('updates the public name without a new lap',async()=>{
  await env.withSecurityRulesDisabled(async ctx=>ctx.firestore().doc('publicProfiles/a').update({nickname:'new'}))
  await refreshNames(a,'a')
  expect((await board()).a.name).toBe('new')
})
it('skips twenty invalid jobs and publishes the next one',async()=>{
  const batch=writeBatch(a)
  for(let i=0;i<20;i++) batch.set(doc(a,'users/a/sparkJobs/bad'+i),{board:'bad',laps:'',pending:true})
  enqueue(batch,a,'a','zlast',raw(78000))
  await batch.commit()
  const controller=new AbortController()
  try {
    startWorker(a,'a',controller.signal)
    await vi.waitFor(async()=>expect((await board()).a?.laps).toContain('78000'),{timeout:10000})
  } finally {controller.abort()}
},15000)
it('imports historical chunks twice without duplicates',async()=>{
  const {importSpark}=await import('../../scripts/ranking-functions/spark-backfill.mjs')
  await env.withSecurityRulesDisabled(async ctx=>{
    const ref=ctx.firestore().doc('users/c/sessions/history')
    await ref.set({rawChunkCount:1})
    await ref.collection('rawChunks').doc('0').set({idx:0,chunk:JSON.stringify(raw(91111))})
  })
  await importSpark()
  await importSpark()
  expect(Object.keys(await board())).toEqual(['c'])
  expect((await board()).c.laps).toContain('91111')
},30000)
