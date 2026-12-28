import { initializeApp, deleteApp } from 'firebase-admin/app'
import { getFirestore } from 'firebase-admin/firestore'
import { backfill } from './projection.mjs'

if (!/^127[.]0[.]0[.]1:\d+$/.test(process.env.FIRESTORE_EMULATOR_HOST || '')) {
  throw new Error('Local Firestore emulator required')
}
const app = initializeApp({projectId: process.env.GCLOUD_PROJECT || 'demo-rc-ranking'})
try { console.log(await backfill(getFirestore(app))) }
finally { await deleteApp(app) }
