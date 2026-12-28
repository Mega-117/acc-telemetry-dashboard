import test from 'node:test'
import assert from 'node:assert/strict'
import { initializeApp, deleteApp } from 'firebase-admin/app'
import { getFirestore } from 'firebase-admin/firestore'
import { reconcile, backfill, rebuildDriver, pack } from './projection.mjs'
import { accChunkWritten, accLapWritten, accDriverWritten } from './index.mjs'

test('keeps pages bounded and separates wet and dry minima', () => {
  const lap = {uid:'qa',car:'m4',grip:'Fast',dry:true,ms:123}
  const split = pack([lap,{...lap,ms:111},{...lap,dry:false}],290)
  assert.equal(split.length,2)
  assert.deepEqual(split.flat().map(r=>r.ms).sort(),[111,123])
})

test('replays history and handles duplicates, corrections, deletes and privacy changes', async () => {
  assert.match(process.env.FIRESTORE_EMULATOR_HOST || '',/^127[.]0[.]0[.]1:\d+$/)
  const app = initializeApp({projectId:process.env.GCLOUD_PROJECT || 'demo-rc-ranking'},'test')
  const db = getFirestore(app)
  const driver = db.doc('publicProfiles/qa')
  const board = async (track='spa') => (await db.collection('rankingGames/acc/tracks/'+track+'/pages').get()).docs.flatMap(d=>d.data().rows)
  const session = id => db.doc('users/qa/sessions/'+id)
  const write = async (id,time,track='spa') => {
    const raw = JSON.stringify({session_info:{track,car:'bmw_m4_gt3',session_type:2},stints:[{laps:[
      {is_valid:true,lap_time_ms:time,track_grip_status:'Optimum',rain_intensity:0},
      {is_valid:false,lap_time_ms:1,track_grip_status:'Optimum',rain_intensity:0}]}]})
    const batch = db.batch()
    batch.set(session(id),{rawChunkCount:2,meta:{track}})
    for (const [idx,chunk] of [raw.slice(0,32),raw.slice(32)].entries()) batch.set(session(id).collection('rawChunks').doc(String(idx)),{idx,chunk})
    await batch.commit()
  }
  try {
    await driver.set({nickname:'QA'})
    await write('a',98000)
    await write('b',94000)
    await backfill(db)
    assert.equal((await board())[0].ms,94000)
    assert.equal((await backfill(db)).changed,0)
    await write('other',60000)
    await session('other').update({'meta.gameId':'evo'})
    await reconcile(db,'qa','other')
    assert.equal((await board())[0].ms,94000)
    assert.equal((await db.collection('rankingGames/evo/tracks/spa/pages').get()).size,0)
    const part = session('b').collection('rawChunks').doc('1')
    const original = (await part.get()).data()
    const partial = {params:{uid:'qa',id:'b',idx:'1'}}
    await part.delete()
    await accChunkWritten.run(partial)
    assert.equal((await board())[0].ms,98000)
    await part.set(original)
    await accChunkWritten.run(partial)
    assert.equal((await board())[0].ms,94000)
    await write('b',99000)
    const event = {params:{uid:'qa',id:'b'}}
    await accLapWritten.run(event)
    await accLapWritten.run(event)
    assert.equal((await board())[0].ms,98000)
    await write('b',91000,'monza')
    await reconcile(db,'qa','b')
    assert.equal((await board('monza'))[0].ms,91000)
    await session('a').delete()
    await reconcile(db,'qa','a')
    assert.deepEqual(await board(),[])
    await driver.set({nickname:'B'})
    await rebuildDriver(db,'qa')
    assert.equal((await board('monza'))[0].name,'B')
    await driver.delete()
    await accDriverWritten.run({params:{uid:'qa'}})
    assert.deepEqual(await board('monza'),[])
  } finally { await deleteApp(app) }
})
