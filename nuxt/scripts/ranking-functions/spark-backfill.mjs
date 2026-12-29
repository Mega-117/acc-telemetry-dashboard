// Operator-only import. Refuse remote databases, including when credentials happen to be present.
import { initializeApp, deleteApp } from 'firebase-admin/app'
import { FieldPath, FieldValue, getFirestore } from 'firebase-admin/firestore'
import { build } from 'esbuild'
import { fileURLToPath } from 'node:url'

export async function importSpark() {
  if (!/^127[.]0[.]0[.]1:\d+$/.test(process.env.FIRESTORE_EMULATOR_HOST || '')) throw Error('Local emulator required')
  const root = fileURLToPath(new URL('../../', import.meta.url))
  const bundle = await build({absWorkingDir:root,entryPoints:['app/services/telemetry/sparkRanking.ts'],
    bundle:true,write:false,platform:'browser',format:'esm',define:{'process.env.NODE_ENV':'"production"'},alias:{'~':root+'app'}})
  const source = Buffer.from(bundle.outputFiles[0].contents).toString('base64')
  const {applyJob,contribution} = await import(/* @vite-ignore */ 'data:text/javascript;base64,'+source)
  const app = initializeApp({projectId:'demo-racer-spark'},'spark-backfill')
  const db = getFirestore(app)
  let processed=0
  try {
    for (const profile of (await db.collection('publicProfiles').select().get()).docs) {
      const uid=profile.id
      const user=db.collection('users').doc(uid)
      const sessions=user.collection('sessions')
      const jobs=user.collection('sparkJobs')
      const ids=new Set([...(await sessions.select().get()).docs,...(await jobs.select().get()).docs].map(d=>d.id))
      for (const id of ids) {
        await db.runTransaction(async tx=>{
          const session=await tx.get(sessions.doc(id))
          const previous=await tx.get(jobs.doc(id))
          const data=session.data()
          let raw=null
          if (data && data.rawChunkCount!==0 &&
              [data.game_id,data.gameId,data.meta?.game_id,data.meta?.gameId].every(tag=>tag==null || tag==='acc')) {
            const chunks=await tx.get(session.ref.collection('rawChunks').orderBy('idx'))
            if (!chunks.size || (data.rawChunkCount!=null && chunks.size!==data.rawChunkCount) ||
              chunks.docs.some((c,i)=>c.get('idx')!==i || typeof c.get('chunk')!=='string')) throw Error('Incomplete session')
            raw=JSON.parse(chunks.docs.map(c=>c.get('chunk')).join(''))
          }
          const job={pending:true,applied:previous.data()?.applied,...contribution(raw,uid)}
          await applyJob({
            get:async path=>path===jobs.doc(id).path ? job : (await tx.get(db.doc(path))).data(),
            set:(path,value)=>tx.set(db.doc(path),value),
            remove:path=>tx.delete(db.doc(path)),
            publish:(path,key,value)=>tx.set(db.doc(path),{[key]:value??FieldValue.delete()},{mergeFields:[new FieldPath(key)]})
          },uid,id)
        })
        processed++
      }
    }
    return processed
  } finally {await deleteApp(app)}
}
if (process.argv[1]===fileURLToPath(import.meta.url)) console.log(await importSpark())
