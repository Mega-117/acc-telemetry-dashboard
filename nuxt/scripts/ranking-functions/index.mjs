import { initializeApp } from 'firebase-admin/app'
import { getFirestore } from 'firebase-admin/firestore'
import { onDocumentWritten } from 'firebase-functions/v2/firestore'
import { reconcile, rebuildDriver } from './projection.mjs'

const db = getFirestore(initializeApp())
// The emulator and deployed triggers use the project of the hosting process.
const options = { region:'europe-west8', retry:true, maxInstances:4, timeoutSeconds:540 }
// sessionUploadService commits the header and its chunks in the same batch.
export const accLapWritten = onDocumentWritten({
  ...options, document:'users/{uid}/sessions/{id}',
}, event => reconcile(db,event.params.uid,event.params.id))

export const accDriverWritten = onDocumentWritten({
  ...options, document:'publicProfiles/{uid}',
}, async event => {
  const change = event.data
  if (change?.before.exists && change.after.exists &&
      change.before.get('nickname') === change.after.get('nickname')) return
  await rebuildDriver(db,event.params.uid)
})

// A late repair may change only a chunk. Atomic uploads already have a header event.
export const accChunkWritten = onDocumentWritten({
  ...options, document:'users/{uid}/sessions/{id}/rawChunks/{idx}',
}, async event => {
  const {uid,id} = event.params
  const part = event.data?.after
  if (part?.exists) {
    const header = await part.ref.parent.parent.get()
    if (!header.exists || header.updateTime.isEqual(part.updateTime)) return
  }
  await reconcile(db,uid,id)
})
