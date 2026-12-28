import { readFileSync } from 'node:fs'
import { BEST_RULES_VERSION } from '~/utils/sessionParser'
import { resolve } from 'node:path'
import {
  assertFails,
  assertSucceeds,
  initializeTestEnvironment,
  type RulesTestEnvironment
} from '@firebase/rules-unit-testing'
import {
  collection,
  collectionGroup,
  deleteDoc,
  deleteField,
  doc,
  documentId,
  getCountFromServer,
  getDoc,
  getDocs,
  limit,
  orderBy,
  query,
  runTransaction,
  serverTimestamp,
  setDoc,
  startAfter,
  Timestamp,
  updateDoc,
  where,
  writeBatch
} from 'firebase/firestore'
import {
  advanceCanonicalMigrationCheckpoint,
  buildCanonicalMigrationCheckpoint,
  isCompletedCanonicalMigrationCheckpoint
} from '~/services/sync/canonicalMigrationCheckpoint'
import { createSessionUploadService } from '~/services/sync/sessionUploadService'
import { buildPublicProfileRepair } from '~/services/auth/userProvisioningService'
import { refreshSyncProjections, type ProjectionWrite } from '~/services/sync/syncProjectionRefreshService'
import { inspectFirebaseStructureState } from '~/services/sync/firebaseStructureHealthService'
import { repairPilotDirectoryFromUser } from '~/services/pilotDirectoryProjectionService'
import { saveOnboardingSeen } from '~/services/onboarding/onboardingProfile'
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest'

const PROJECT_ID = 'accsuite117'
const PILOT_UID = 'qa-pilot'
const SECOND_PILOT_UID = 'qa-pilot-2'
const COACH_UID = 'qa-coach'
const ADMIN_UID = 'qa-admin'
const FRESH_PILOT_UID = 'qa-fresh-pilot'
const FRESH_PILOT_EMAIL = 'qa-fresh-pilot@accsuite.invalid'
const SEATED_UIDS = [PILOT_UID, SECOND_PILOT_UID, COACH_UID, ADMIN_UID, FRESH_PILOT_UID]

let testEnv: RulesTestEnvironment

it.each(['acc', 'evo', 'synthetic'])('PIP-469 isolates uploaded %s raw chunks and index from foreign users', async (gameId) => {
  const owner = testEnv.authenticatedContext(PILOT_UID, { email_verified: true }).firestore()
  const foreign = testEnv.authenticatedContext(SECOND_PILOT_UID, { email_verified: true }).firestore()
  const raw = { schema: 'racercore.session', version: 1, game_id: gameId,
    session_id: `rules-${gameId}`, ownerId: PILOT_UID, capabilities: {},
    session_info: { track: 'Spa', track_variant: 'long', car: 'Mercedes',
      date_start: '2026-10-02T20:00:00Z', session_kind: 'unknown', laps_total: 1 },
    stints: [{ stint_number: 1, laps: [{ lap_number: 1, lap_time_ms: 131000,
      sector_times_ms: [], validity: 'valid', completeness: 'complete' }] }],
    recording_state: 'stopped', summary: { schema: 'racercore.timing-summary', version: 1,
      laps: 1, lapsValid: 1, bestLap: 131000, avgCleanLap: null, totalTime: 131000, stintCount: 1,
      ...(gameId === 'evo' ? { fuel_history: { best_rules_version: BEST_RULES_VERSION,
        best_qualy_ms: 131000, best_by_grip: { Unknown: { bestQualy: 131000, bestQualyFuel: 10 } } } } : {}) } }
  const text = JSON.stringify(raw)
  const service = createSessionUploadService({ db: owner, chunkSize: 200,
    getExistingSession: async () => null, loadRegistryCache: async () => ({}),
    canSkipViaRegistry: () => false, listExistingChunks: async () => [] })
  const result = await service.uploadOrUpdateSession(raw, text, `${gameId}.json`, PILOT_UID)
  expect(result.status, JSON.stringify(result)).toBe('created')
  const path = `users/${PILOT_UID}/sessions/${result.sessionId}`
  const saved = (await assertSucceeds(getDoc(doc(owner, path)))).data()!
  expect(saved.meta.gameId).toBe(gameId)
  if (gameId === 'evo') {
    expect(saved.summary.fuel_history.best_qualy_ms).toBe(131000)
    expect(saved.summary.fuel_history.best_by_grip.Unknown.bestQualyFuel).toBe(10)
  }
  const chunks = await getDocs(collection(owner, `${path}/rawChunks`))
  expect(chunks.size).toBeGreaterThan(1)
  expect(chunks.docs.map(item => item.data()).sort((a, b) => a.idx - b.idx)
    .map(item => item.chunk).join('')).toBe(text)
  // PIP-694: other drivers read the session and its chunks; they never write them.
  await assertSucceeds(getDoc(doc(foreign, path)))
  await assertFails(setDoc(doc(foreign, path), saved))
  for (const chunk of chunks.docs) {
    await assertSucceeds(getDoc(doc(foreign, chunk.ref.path)))
    await assertFails(setDoc(doc(foreign, chunk.ref.path), chunk.data()))
  }
  await refreshSyncProjections({ db: owner, uid: PILOT_UID, changedCount: 1,
    loadFullHistory: async () => [{ sessionId: result.sessionId, meta: saved.meta, summary: saved.summary }] as any,
    clearTrackDerivedCaches: () => {}, resetAllTrackBests: async () => 0,
    getDocFn: getDoc, setDocFn: setDoc, bestRulesVersion: BEST_RULES_VERSION, reason: 'multisim-owner-rules' })
  const user = (await getDoc(doc(owner, `users/${PILOT_UID}`))).data()!
  expect(user.sessionIndex.sessionsList).toHaveLength(1)
  expect(user.sessionIndex.sessionsList[0].gameId).toBe(gameId)
  await assertFails(updateDoc(doc(foreign, `users/${PILOT_UID}`), { sessionIndex: user.sessionIndex }))
})

it('PIP-436 commits the complete projection plan atomically under real owner rules', async () => {
  const db = testEnv.authenticatedContext(PILOT_UID, { email_verified: true }).firestore()
  const date = new Date().toISOString()
  const session = (laps: number) => ({ sessionId: 'atomic-session', meta: {
    track: 'monza', car: 'ferrari_296_gt3', date_start: date, session_type: 0
  }, summary: { laps, lapsValid: laps, totalTime: laps * 100_000, stintCount: 1 } })
  let deny = false
  const commitWrites = async (writes: ProjectionWrite[]) => {
    const batch = writeBatch(db)
    for (const write of writes) {
      if (write.options) batch.set(write.ref, write.data, write.options)
      else batch.set(write.ref, write.data)
    }
    if (deny) batch.set(doc(db, `users/${SECOND_PILOT_UID}/trackBests/monza`), { denied: true })
    await batch.commit()
  }
  const input = (laps: number) => ({ db, uid: PILOT_UID, changedCount: 1,
    loadFullHistory: async () => [session(laps)] as any, clearTrackDerivedCaches: () => {},
    resetAllTrackBests: async () => 0, getDocFn: getDoc, setDocFn: setDoc,
    commitWrites, bestRulesVersion: 5, reason: 'emulator-atomic-plan' })
  await assertSucceeds(refreshSyncProjections(input(3)))
  const delta = { status: 'updated' as const, sessionId: 'atomic-session', trackId: 'monza', car: 'ferrari_296_gt3',
    dateStart: date, sessionType: 0, summary: session(8).summary }
  const updated = { ...input(8), userProjectionDeltas: [delta], trackBestDeltas: [delta] }
  const userRef = doc(db, `users/${PILOT_UID}`)
  deny = true
  await assertFails(refreshSyncProjections(updated))
  expect((await getDoc(userRef)).data()?.sessionIndex.sessionsList[0].laps).toBe(3)
  deny = false
  await assertSucceeds(refreshSyncProjections(updated))
  expect((await getDoc(userRef)).data()?.sessionIndex.sessionsList[0].laps).toBe(8)
  // PIP-444 (b): un documento per pista con entrambe le sezioni, scritto con mergeFields sotto rules reali.
  const trackProjection = (await getDoc(doc(db, `users/${PILOT_UID}/trackProjections/monza`))).data()
  expect(trackProjection?.schemaVersion).toBe(1)
  expect(trackProjection?.bests.activity.totalLaps).toBe(8)
  expect(trackProjection?.detail.categories.GT3.activity.totalLaps).toBe(8)
  expect((await getDoc(doc(db, `users/${PILOT_UID}/trackBests/monza`))).exists()).toBe(false)
  expect((await getDoc(doc(db, `users/${PILOT_UID}/trackDetailProjections/monza`))).exists()).toBe(false)
  // PIP-441: l'indice piste viaggia nello stesso batch (merge incrementale sotto rules reali).
  const index = (await getDoc(doc(db, `users/${PILOT_UID}/trackBestsIndex/v1`))).data()
  expect(index?.complete).toBe(true)
  expect(index?.tracks.monza.activity.totalLaps).toBe(8)
  expect(index?.tracks.monza.syncedSessionIds).toBeUndefined()
})

function diagnosticPayload(uid: string, eventId: string) {
  return {
    schemaVersion: 1,
    eventId,
    fingerprint: 'fixture-fingerprint',
    userId: uid,
    component: 'updater',
    severity: 'error',
    code: 'qa.fixture',
    message: 'Errore di test',
    stack: '',
    context: { source: 'emulator' },
    occurredAt: '2026-07-18T10:00:00.000Z',
    receivedAt: serverTimestamp(),
    suiteVersion: '0.4.0-dev.1',
    channel: 'develop'
  }
}

function runtimeInstallationPayload(installationId: string, lastContactAt = '2026-07-30T19:00:00.000Z') {
  return {
    schemaVersion: 2,
    installationId,
    startedAt: '2026-07-30T18:00:00.000Z',
    lastSuiteLaunchAt: '2026-07-30T18:45:00.000Z',
    lastDashboardOpenedAt: '2026-07-30T18:50:00.000Z',
    lastContactAt,
    suiteVersion: '0.4.0-dev.4',
    channel: 'develop',
    updateState: 'current',
    lastCheckAt: null,
    components: { launcher: '0.4.0-dev.4', logger: null, webapp: '0.4.0-dev.4', kokoroRuntime: null },
    health: { status: 'healthy', phase: 'ready', reasonCode: null },
    migration: { status: 'healthy', phase: 'completed', progress: 100, code: null, resumedFrom: null }
  }
}

function initialPilotUserPayload(uid: string, overrides: Record<string, unknown> = {}) {
  return {
    uid,
    email: `${uid}@accsuite.invalid`,
    nickname: uid,
    role: 'pilot',
    coachId: null,
    createdAt: '2026-08-14T13:00:00.000Z',
    emailVerified: true,
    directorySortName: uid,
    searchPrefixes: [uid],
    ...overrides
  }
}

function publicProfilePayload(uid: string, overrides: Record<string, unknown> = {}) {
  return {
    uid,
    nickname: uid,
    avatarUrl: null,
    createdAt: '2026-08-14T13:00:00.000Z',
    updatedAt: '2026-08-14T13:00:00.000Z',
    ...overrides
  }
}

function pilotDirectoryPayload(uid: string, overrides: Record<string, unknown> = {}) {
  return {
    schemaVersion: 1,
    uid,
    firstName: '',
    lastName: '',
    nickname: uid,
    role: 'pilot',
    coachId: null,
    sessionsLast7Days: 0,
    lastSessionDate: null,
    suiteVersion: null,
    suiteVersionUpdatedAt: null,
    clientChannel: null,
    clientUpdateState: null,
    clientLastHeartbeatAt: null,
    directorySortName: uid,
    searchPrefixes: [uid],
    ...overrides
  }
}

beforeAll(async () => {
  testEnv = await initializeTestEnvironment({
    projectId: PROJECT_ID,
    firestore: {
      host: '127.0.0.1',
      port: 8080,
      rules: readFileSync(resolve(process.cwd(), '..', 'firestore.rules'), 'utf8')
    }
  })
})

beforeEach(async () => {
  await testEnv.clearFirestore()
  await testEnv.withSecurityRulesDisabled(async (context) => {
    const db = context.firestore()
    await Promise.all([
      setDoc(doc(db, `users/${PILOT_UID}`), {
        uid: PILOT_UID,
        role: 'pilot',
        coachId: null
      }),
      setDoc(doc(db, `users/${SECOND_PILOT_UID}`), {
        uid: SECOND_PILOT_UID,
        role: 'pilot',
        coachId: null
      }),
      setDoc(doc(db, `users/${ADMIN_UID}`), {
        uid: ADMIN_UID,
        role: 'admin',
        coachId: null
      }),
      setDoc(doc(db, `users/${COACH_UID}`), {
        uid: COACH_UID,
        role: 'coach',
        coachId: null
      }),
      setDoc(doc(db, `pilotDirectory/${PILOT_UID}`), pilotDirectoryPayload(PILOT_UID)),
      // Beta seats (28/10): every fixture account already holds one; the seat tests remove it.
      ...SEATED_UIDS.map(uid => setDoc(doc(db, `betaSeats/${uid}`), { at: Timestamp.now() })),
      setDoc(doc(db, 'config/betaSeats'), { taken: SEATED_UIDS.length, limit: SEATED_UIDS.length + 1 }),
    ])
  })
})

describe('beta seats', () => {
  const NEW_UID = 'qa-new-pilot'
  const verified = (uid: string) => testEnv.authenticatedContext(uid, { email_verified: true }).firestore()
  const claim = (db: ReturnType<typeof verified>, uid: string, taken: number, limit: number) => {
    const batch = writeBatch(db)
    batch.update(doc(db, 'config/betaSeats'), { taken: taken + 1, limit })
    batch.set(doc(db, `betaSeats/${uid}`), { at: serverTimestamp() })
    return batch.commit()
  }

  it('a verified account takes the last free seat; the next one finds them all taken', async () => {
    const limit = SEATED_UIDS.length + 1
    await assertSucceeds(claim(verified(NEW_UID), NEW_UID, SEATED_UIDS.length, limit))
    await assertSucceeds(setDoc(doc(verified(NEW_UID), `users/${NEW_UID}/sessions/s1`), { meta: {} }))
    // Full: the counter cannot pass the limit, even by lying about it.
    await assertFails(claim(verified('qa-late'), 'qa-late', limit, limit))
    await assertFails(claim(verified('qa-late'), 'qa-late', limit, limit + 5))
  })

  it('no seat: own data stays readable and deletable, new writes are refused', async () => {
    await testEnv.withSecurityRulesDisabled(async (context) => {
      await setDoc(doc(context.firestore(), `users/${PILOT_UID}/sessions/old`), { meta: {} })
      await deleteDoc(doc(context.firestore(), `betaSeats/${PILOT_UID}`))
    })
    const db = verified(PILOT_UID)
    await assertSucceeds(getDoc(doc(db, `users/${PILOT_UID}/sessions/old`)))
    await assertFails(setDoc(doc(db, `users/${PILOT_UID}/sessions/new`), { meta: {} }))
    await assertSucceeds(deleteDoc(doc(db, `users/${PILOT_UID}/sessions/old`)))
  })

  it('a seat cannot be taken twice, without the counter, or by an unverified account', async () => {
    const db = verified(PILOT_UID)
    await assertFails(claim(db, PILOT_UID, SEATED_UIDS.length, SEATED_UIDS.length + 1))
    await assertFails(setDoc(doc(verified(NEW_UID), `betaSeats/${NEW_UID}`), { at: serverTimestamp() }))
    const unverified = testEnv.authenticatedContext(NEW_UID, { email_verified: false }).firestore()
    await assertFails(claim(unverified, NEW_UID, SEATED_UIDS.length, SEATED_UIDS.length + 1))
  })

  it('only the admin changes the limit, never the counter', async () => {
    const admin = verified(ADMIN_UID)
    await assertSucceeds(updateDoc(doc(admin, 'config/betaSeats'), { limit: 60 }))
    await assertFails(updateDoc(doc(admin, 'config/betaSeats'), { taken: 0 }))
    await assertFails(updateDoc(doc(verified(PILOT_UID), 'config/betaSeats'), { limit: 1000 }))
  })

  it('PIP-672: the counter is public to read, never to write; the seats stay private', async () => {
    const anonymous = testEnv.unauthenticatedContext().firestore()
    await assertSucceeds(getDoc(doc(anonymous, 'config/betaSeats')))
    await assertFails(updateDoc(doc(anonymous, 'config/betaSeats'), { limit: 1000 }))
    await assertFails(getDoc(doc(anonymous, `betaSeats/${PILOT_UID}`)))
  })
})

afterAll(async () => {
  await testEnv.cleanup()
})

describe('fresh user provisioning contract', () => {
  it('crea profilo e proiezioni in una sola batch validata sullo stato finale', async () => {
    const db = testEnv.authenticatedContext(FRESH_PILOT_UID, {
      email: FRESH_PILOT_EMAIL,
      email_verified: true
    }).firestore()
    const batch = writeBatch(db)
    batch.set(doc(db, `users/${FRESH_PILOT_UID}`), initialPilotUserPayload(FRESH_PILOT_UID))
    batch.set(doc(db, `pilotDirectory/${FRESH_PILOT_UID}`), pilotDirectoryPayload(FRESH_PILOT_UID))
    batch.set(doc(db, `publicProfiles/${FRESH_PILOT_UID}`), publicProfilePayload(FRESH_PILOT_UID))

    await assertSucceeds(batch.commit())

    await expect(getDoc(doc(db, `users/${FRESH_PILOT_UID}`))).resolves.toMatchObject({ exists: expect.any(Function) })
    expect((await getDoc(doc(db, `users/${FRESH_PILOT_UID}`))).exists()).toBe(true)
    expect((await getDoc(doc(db, `pilotDirectory/${FRESH_PILOT_UID}`))).exists()).toBe(true)
    expect((await getDoc(doc(db, `publicProfiles/${FRESH_PILOT_UID}`))).exists()).toBe(true)
  })

  it('PIP-656: an unverified account provisions only its own profile, nothing else', async () => {
    const db = testEnv.authenticatedContext(FRESH_PILOT_UID, { email: FRESH_PILOT_EMAIL, email_verified: false }).firestore()
    const batch = writeBatch(db)
    batch.set(doc(db, `users/${FRESH_PILOT_UID}`), initialPilotUserPayload(FRESH_PILOT_UID, { emailVerified: false }))
    batch.set(doc(db, `pilotDirectory/${FRESH_PILOT_UID}`), pilotDirectoryPayload(FRESH_PILOT_UID))
    batch.set(doc(db, `publicProfiles/${FRESH_PILOT_UID}`), publicProfilePayload(FRESH_PILOT_UID))
    await assertSucceeds(batch.commit())
    await assertSucceeds(getDoc(doc(db, `users/${FRESH_PILOT_UID}`)))
    // Everything else waits for the verified email: own sessions, other profiles, shared data.
    await assertFails(setDoc(doc(db, `users/${FRESH_PILOT_UID}/sessions/s1`), { meta: {} }))
    await assertFails(getDoc(doc(db, `publicProfiles/${PILOT_UID}`)))
    // No claim at all counts as unverified too.
    const bare = testEnv.authenticatedContext(SECOND_PILOT_UID).firestore()
    await assertFails(getDoc(doc(bare, `users/${SECOND_PILOT_UID}/sessions/s1`)))
  })

  it('PIP-658: consent is stored at registration and updated later; malformed consent is refused; the owner deletes their account', async () => {
    const db = testEnv.authenticatedContext(FRESH_PILOT_UID, { email: FRESH_PILOT_EMAIL, email_verified: true }).firestore()
    const userRef = doc(db, `users/${FRESH_PILOT_UID}`)
    const consent = { termsVersion: '2026-10-27', privacyVersion: '2026-10-27', acceptedAt: '2026-10-27T10:00:00.000Z' }
    await assertFails(setDoc(userRef, initialPilotUserPayload(FRESH_PILOT_UID, { consent: { ...consent, extra: 1 } })))
    await assertSucceeds(setDoc(userRef, initialPilotUserPayload(FRESH_PILOT_UID, { consent })))
    await assertSucceeds(updateDoc(userRef, { consent: { ...consent, choicesAt: '2026-10-27T10:01:00.000Z', usage: true, diagnostics: false, library: false } }))
    await assertFails(updateDoc(userRef, { consent: { ...consent, library: 'yes' } }))
    await assertSucceeds(setDoc(doc(db, `publicProfiles/${FRESH_PILOT_UID}`), publicProfilePayload(FRESH_PILOT_UID)))
    // Account deletion: subcollections, public profile and the profile itself, only for the owner.
    const other = testEnv.authenticatedContext(SECOND_PILOT_UID, { email_verified: true }).firestore()
    await assertFails(deleteDoc(doc(other, `users/${FRESH_PILOT_UID}`)))
    await assertSucceeds(deleteDoc(doc(db, `users/${FRESH_PILOT_UID}/runtimeInstallations/i1`)))
    await assertSucceeds(getDocs(query(collection(db, `users/${FRESH_PILOT_UID}/diagnostics`), limit(300))))
    await assertSucceeds(deleteDoc(doc(db, `publicProfiles/${FRESH_PILOT_UID}`)))
    await assertSucceeds(deleteDoc(userRef))
  })

  it('PIP-757: the owner records the introduction seen (version, server time, how); bad shapes and other accounts are refused', async () => {
    const db = testEnv.authenticatedContext(FRESH_PILOT_UID, { email: FRESH_PILOT_EMAIL, email_verified: true }).firestore()
    const userRef = doc(db, `users/${FRESH_PILOT_UID}`)
    await assertSucceeds(setDoc(userRef, initialPilotUserPayload(FRESH_PILOT_UID)))
    // A legacy profile without the field still takes other owner updates.
    await assertSucceeds(updateDoc(userRef, { equipment: { wheel: 'Legacy Wheel' } }))
    for (const onboarding of [
      { seenVersion: 0, seenAt: serverTimestamp(), how: 'auto' },
      { seenVersion: 1001, seenAt: serverTimestamp(), how: 'auto' },
      { seenVersion: 2.5, seenAt: serverTimestamp(), how: 'auto' },
      { seenVersion: '3', seenAt: serverTimestamp(), how: 'auto' },
      { seenVersion: 3, seenAt: '2026-11-09T10:00:00.000Z', how: 'auto' },
      { seenVersion: 3, seenAt: serverTimestamp(), how: 'other' },
      { seenVersion: 3, how: 'auto' },
      { seenAt: serverTimestamp(), how: 'auto' },
      { seenVersion: 3, seenAt: serverTimestamp(), how: 'auto', extra: true },
    ]) await assertFails(updateDoc(userRef, { onboarding }))
    await assertFails(updateDoc(userRef, { onboarding: 3 }))
    // The very write of the app: one transaction that only raises it (saveOnboardingSeen).
    const write = (version: number, how: 'auto' | 'manual' | 'unknown') =>
      saveOnboardingSeen(update => runTransaction(db, update), userRef, version, how)
    expect(await assertSucceeds(write(3, 'auto'))).toEqual({ written: true, profile: { version: 3, how: 'auto' } })
    // Other owner fields still update with the map in place (it is re-validated each time).
    await assertSucceeds(updateDoc(userRef, { equipment: { wheel: 'QA Wheel' } }))
    await assertSucceeds(updateDoc(userRef, { onboarding: { seenVersion: 3, seenAt: serverTimestamp(), how: 'manual' } }))
    await assertSucceeds(updateDoc(userRef, { onboarding: { seenVersion: 5, seenAt: Timestamp.fromMillis(Date.UTC(2026, 10, 9)), how: 'unknown' } }))
    // Never lowered, never removed: a slower client cannot undo a higher version saved meanwhile.
    await assertFails(updateDoc(userRef, { onboarding: { seenVersion: 3, seenAt: serverTimestamp(), how: 'auto' } }))
    await assertFails(updateDoc(userRef, { onboarding: deleteField() }))
    expect(await assertSucceeds(write(3, 'auto'))).toEqual({ written: false, profile: { version: 5, how: 'unknown' } })
    const other = testEnv.authenticatedContext(SECOND_PILOT_UID, { email_verified: true }).firestore()
    await assertFails(updateDoc(doc(other, `users/${FRESH_PILOT_UID}`), { onboarding: { seenVersion: 6, seenAt: serverTimestamp(), how: 'auto' } }))
    const saved = (await assertSucceeds(getDoc(userRef))).data()!
    expect(saved.onboarding).toMatchObject({ seenVersion: 5, how: 'unknown' })
  })

  it('PIP-757 (Codex 2nd review): a record without `how` (first commit) blocks no profile update, and the transaction adds it', async () => {
    const db = testEnv.authenticatedContext(FRESH_PILOT_UID, { email: FRESH_PILOT_EMAIL, email_verified: true }).firestore()
    const userRef = doc(db, `users/${FRESH_PILOT_UID}`)
    await testEnv.withSecurityRulesDisabled(async (context) => {
      await setDoc(doc(context.firestore(), `users/${FRESH_PILOT_UID}`),
        initialPilotUserPayload(FRESH_PILOT_UID, { onboarding: { seenVersion: 3, seenAt: Timestamp.fromMillis(Date.UTC(2026, 10, 9)) } }))
    })
    // Name, equipment, consent: other profile updates keep working.
    await assertSucceeds(updateDoc(userRef, { nickname: 'Renamed', equipment: { wheel: 'QA Wheel' } }))
    await assertSucceeds(updateDoc(userRef, { consent: { termsVersion: '2026-10-27' } }))
    // `how` is still checked when present, and the record without it cannot be lowered.
    await assertFails(updateDoc(userRef, { onboarding: { seenVersion: 3, seenAt: serverTimestamp(), how: 'other' } }))
    await assertFails(updateDoc(userRef, { onboarding: { seenVersion: 2, seenAt: serverTimestamp() } }))
    // The app's transaction, finding version 3 without `how`, migrates it as of unknown origin.
    expect(await assertSucceeds(saveOnboardingSeen(update => runTransaction(db, update), userRef, 3, 'auto')))
      .toEqual({ written: false, profile: { version: 3, how: null } })
    const saved = (await getDoc(userRef)).data()!
    expect(saved.onboarding).toMatchObject({ seenVersion: 3, how: 'unknown' })
    expect(saved.onboarding.seenAt.toMillis()).toBe(Date.UTC(2026, 10, 9))
  })

  it('rifiuta tutta la batch se la directory non coincide con il ruolo autorevole', async () => {
    const db = testEnv.authenticatedContext(FRESH_PILOT_UID, {
      email: FRESH_PILOT_EMAIL,
      email_verified: true
    }).firestore()
    const batch = writeBatch(db)
    batch.set(doc(db, `users/${FRESH_PILOT_UID}`), initialPilotUserPayload(FRESH_PILOT_UID))
    batch.set(
      doc(db, `pilotDirectory/${FRESH_PILOT_UID}`),
      pilotDirectoryPayload(FRESH_PILOT_UID, { role: 'coach' })
    )
    batch.set(doc(db, `publicProfiles/${FRESH_PILOT_UID}`), publicProfilePayload(FRESH_PILOT_UID))

    await assertFails(batch.commit())

    await testEnv.withSecurityRulesDisabled(async (adminContext) => {
      const adminDb = adminContext.firestore()
      expect((await getDoc(doc(adminDb, `users/${FRESH_PILOT_UID}`))).exists()).toBe(false)
      expect((await getDoc(doc(adminDb, `pilotDirectory/${FRESH_PILOT_UID}`))).exists()).toBe(false)
      expect((await getDoc(doc(adminDb, `publicProfiles/${FRESH_PILOT_UID}`))).exists()).toBe(false)
    })
  })

  it('accetta create e retry dello stesso profilo pilot completo', async () => {
    const db = testEnv.authenticatedContext(FRESH_PILOT_UID, {
      email: FRESH_PILOT_EMAIL,
      email_verified: true
    }).firestore()
    const userRef = doc(db, `users/${FRESH_PILOT_UID}`)
    const payload = initialPilotUserPayload(FRESH_PILOT_UID)

    await assertSucceeds(setDoc(userRef, payload))
    await assertSucceeds(setDoc(userRef, payload))
    await assertSucceeds(setDoc(
      doc(db, `pilotDirectory/${FRESH_PILOT_UID}`),
      pilotDirectoryPayload(FRESH_PILOT_UID)
    ))
    await assertSucceeds(setDoc(
      doc(db, `publicProfiles/${FRESH_PILOT_UID}`),
      publicProfilePayload(FRESH_PILOT_UID)
    ))

    const stored = await assertSucceeds(getDoc(userRef))
    expect(stored.data()?.coachId).toBeNull()
  })
})

describe('top-level profile authorization matrix', () => {
  it('nega self-admin, self-coach, identita incoerente e shape user extra o incompleta', async () => {
    const db = testEnv.authenticatedContext(FRESH_PILOT_UID, {
      email: FRESH_PILOT_EMAIL,
      email_verified: true
    }).firestore()
    const userRef = doc(db, `users/${FRESH_PILOT_UID}`)
    const payload = initialPilotUserPayload(FRESH_PILOT_UID)

    await assertFails(setDoc(userRef, { ...payload, role: 'admin' }))
    await assertFails(setDoc(userRef, { ...payload, role: 'coach' }))
    await assertFails(setDoc(userRef, { ...payload, coachId: FRESH_PILOT_UID }))
    await assertFails(setDoc(userRef, { ...payload, uid: SECOND_PILOT_UID }))
    await assertFails(setDoc(userRef, { ...payload, email: 'spoofed@accsuite.invalid' }))
    await assertFails(setDoc(userRef, { ...payload, emailVerified: false }))
    await assertFails(setDoc(userRef, { ...payload, serverOwned: true }))
    await assertFails(setDoc(userRef, { ...payload, nickname: 42 }))
    await assertFails(setDoc(userRef, { ...payload, searchPrefixes: 'qa' }))

    const incomplete = { ...payload } as Record<string, unknown>
    delete incomplete.searchPrefixes
    await assertFails(setDoc(userRef, incomplete))
    await assertFails(setDoc(
      doc(db, `users/${SECOND_PILOT_UID}`),
      initialPilotUserPayload(SECOND_PILOT_UID)
    ))
  })

  it('consente update owner legittimi ma blocca trusted fields e delete user', async () => {
    const db = testEnv.authenticatedContext(PILOT_UID, { email_verified: true }).firestore()
    const userRef = doc(db, `users/${PILOT_UID}`)

    await assertSucceeds(setDoc(userRef, {
      equipment: { wheel: 'QA Wheel' },
      stats: { schemaVersion: 1, totalSessions: 2 },
      maintenance: { firebaseStructureHealth: { status: 'repairing' } }
    }, { merge: true }))
    await assertFails(updateDoc(userRef, { role: 'admin' }))
    await assertFails(updateDoc(userRef, { coachId: PILOT_UID }))
    await assertFails(updateDoc(userRef, { uid: SECOND_PILOT_UID }))
    await assertFails(updateDoc(userRef, { createdAt: 'spoofed' }))
    await assertFails(setDoc(userRef, { serverOwned: true }, { merge: true }))
    // PIP-658: the owner may delete it (Cancella account); nobody else may.
    await assertFails(deleteDoc(doc(testEnv.authenticatedContext('qa-intruder', { email_verified: true }).firestore(), userRef.path)))
  })

  it('vincola email ed emailVerified del profilo esistente ai claim Auth', async () => {
    const uid = 'qa-auth-identity'
    const email = `${uid}@accsuite.invalid`
    const db = testEnv.authenticatedContext(uid, {
      email,
      email_verified: true
    }).firestore()
    const userRef = doc(db, `users/${uid}`)

    await assertSucceeds(setDoc(userRef, initialPilotUserPayload(uid)))
    await assertFails(updateDoc(userRef, { email: 'spoofed@accsuite.invalid' }))
    await assertFails(updateDoc(userRef, { emailVerified: false }))
    await assertSucceeds(updateDoc(userRef, { nickname: 'QA Auth' }))
  })

  it('consente all admin create, update e delete user', async () => {
    const uid = 'qa-admin-managed-user'
    const db = testEnv.authenticatedContext(ADMIN_UID, { email_verified: true }).firestore()
    const userRef = doc(db, `users/${uid}`)

    await assertSucceeds(setDoc(userRef, {
      uid,
      role: 'coach',
      coachId: null,
      createdAt: '2026-08-17T20:00:00.000Z'
    }))
    await assertSucceeds(updateDoc(userRef, { role: 'pilot', coachId: COACH_UID }))
    await assertSucceeds(deleteDoc(userRef))
  })

  it('consente read al coach assegnato ma nega mutazioni e pilot-spoof', async () => {
    await testEnv.withSecurityRulesDisabled(async (context) => {
      const db = context.firestore()
      await setDoc(doc(db, `users/${PILOT_UID}`), {
        uid: PILOT_UID,
        role: 'pilot',
        coachId: COACH_UID
      })
    })

    const coachDb = testEnv.authenticatedContext(COACH_UID, { email_verified: true }).firestore()
    const pilotSpoofDb = testEnv.authenticatedContext(SECOND_PILOT_UID, { email_verified: true }).firestore()
    await assertSucceeds(getDoc(doc(coachDb, `users/${PILOT_UID}`)))
    await assertFails(setDoc(doc(coachDb, 'users/qa-coach-created'), {
      uid: 'qa-coach-created',
      role: 'pilot',
      coachId: COACH_UID
    }))
    await assertFails(updateDoc(doc(coachDb, `users/${PILOT_UID}`), { nickname: 'tamper' }))
    await assertFails(deleteDoc(doc(coachDb, `users/${PILOT_UID}`)))

    await testEnv.withSecurityRulesDisabled(async (context) => {
      await updateDoc(doc(context.firestore(), `users/${PILOT_UID}`), {
        coachId: SECOND_PILOT_UID
      })
    })
    await assertFails(getDoc(doc(pilotSpoofDb, `users/${PILOT_UID}`)))
  })

  it('limita publicProfiles owner ai campi pubblici e riserva delete all admin', async () => {
    const db = testEnv.authenticatedContext(PILOT_UID, { email_verified: true }).firestore()
    const profileRef = doc(db, `publicProfiles/${PILOT_UID}`)
    const ensurePayload = publicProfilePayload(PILOT_UID) as Record<string, unknown>
    delete ensurePayload.createdAt

    await assertSucceeds(setDoc(profileRef, ensurePayload))
    await assertSucceeds(updateDoc(profileRef, {
      nickname: 'QA Pilot',
      updatedAt: '2026-08-17T20:01:00.000Z'
    }))
    await assertFails(setDoc(profileRef, { role: 'admin' }, { merge: true }))
    await assertFails(updateDoc(profileRef, { nickname: 42 }))
    await assertFails(updateDoc(profileRef, { uid: SECOND_PILOT_UID }))
    await assertFails(updateDoc(profileRef, { createdAt: 'spoofed' }))
    // PIP-658: the owner may delete it (Cancella account); nobody else may.
    await assertFails(deleteDoc(doc(testEnv.authenticatedContext('qa-intruder', { email_verified: true }).firestore(), profileRef.path)))
  })

  it('applica la matrice admin/coach a publicProfiles', async () => {
    const uid = 'qa-public-managed'
    const profilePath = `publicProfiles/${uid}`
    const adminDb = testEnv.authenticatedContext(ADMIN_UID, { email_verified: true }).firestore()
    const coachDb = testEnv.authenticatedContext(COACH_UID, { email_verified: true }).firestore()

    await assertFails(setDoc(doc(coachDb, profilePath), publicProfilePayload(uid)))
    await assertSucceeds(setDoc(doc(adminDb, profilePath), publicProfilePayload(uid)))
    await assertFails(updateDoc(doc(coachDb, profilePath), { nickname: 'tamper' }))
    await assertFails(deleteDoc(doc(coachDb, profilePath)))
    await assertSucceeds(updateDoc(doc(adminDb, profilePath), {
      createdAt: '2026-08-17T20:02:00.000Z'
    }))
    await assertSucceeds(deleteDoc(doc(adminDb, profilePath)))
  })

  it('richiede directory owner completa, allowlisted e coerente con users', async () => {
    const uid = 'qa-directory-owner'
    await testEnv.withSecurityRulesDisabled(async (context) => {
      await setDoc(doc(context.firestore(), `users/${uid}`), {
        uid,
        role: 'pilot',
        coachId: null
      })
    })
    const db = testEnv.authenticatedContext(uid, { email_verified: true }).firestore()
    const directoryRef = doc(db, `pilotDirectory/${uid}`)
    const payload = pilotDirectoryPayload(uid)

    await assertFails(setDoc(directoryRef, { schemaVersion: 1, uid }))
    await assertFails(setDoc(directoryRef, { ...payload, role: 'admin' }))
    await assertFails(setDoc(directoryRef, { ...payload, coachId: uid }))
    await assertFails(setDoc(directoryRef, { ...payload, uid: SECOND_PILOT_UID }))
    await assertFails(setDoc(directoryRef, { ...payload, serverOwned: true }))
    await assertFails(setDoc(directoryRef, { ...payload, sessionsLast7Days: 'three' }))
    await assertSucceeds(setDoc(directoryRef, payload))
    await assertSucceeds(setDoc(directoryRef, {
      schemaVersion: 1,
      uid,
      sessionsLast7Days: 3,
      lastSessionDate: '2026-08-17T20:03:00.000Z',
      suiteVersion: '0.4.0-dev.5',
      suiteVersionUpdatedAt: '2026-08-17T20:03:00.000Z',
      clientChannel: 'develop',
      clientUpdateState: 'current',
      clientLastHeartbeatAt: '2026-08-17T20:03:00.000Z',
      firebaseHealthStatus: 'healthy',
      firebaseHealthMigrationVersion: 5,
      firebaseHealthCheckedAt: '2026-08-17T20:03:00.000Z',
      firebaseHealthCode: 'structure_verified'
    }, { merge: true }))
    await assertFails(updateDoc(directoryRef, { role: 'admin' }))
    await assertFails(updateDoc(directoryRef, { coachId: uid }))
    await assertFails(setDoc(directoryRef, { trustedExtra: true }, { merge: true }))
    // PIP-658: the owner may delete it (Cancella account); nobody else may.
    await assertFails(deleteDoc(doc(testEnv.authenticatedContext('qa-intruder', { email_verified: true }).firestore(), directoryRef.path)))
  })

  it('ripara una directory mancante e proietta solo coach autorevole', async () => {
    const adminDb = testEnv.authenticatedContext(ADMIN_UID, { email_verified: true }).firestore()
    await assertSucceeds(updateDoc(doc(adminDb, `users/${PILOT_UID}`), {
      coachId: COACH_UID
    }))
    await testEnv.withSecurityRulesDisabled(async (context) => {
      await deleteDoc(doc(context.firestore(), `pilotDirectory/${PILOT_UID}`))
    })

    const ownerDb = testEnv.authenticatedContext(PILOT_UID, { email_verified: true }).firestore()
    await expect(repairPilotDirectoryFromUser({
      db: ownerDb,
      uid: PILOT_UID,
      getDocFn: getDoc,
      setDocFn: setDoc
    })).resolves.toMatchObject({ uid: PILOT_UID, wrote: true })

    const stored = await assertSucceeds(getDoc(doc(ownerDb, `pilotDirectory/${PILOT_UID}`)))
    expect(stored.data()).toMatchObject({
      uid: PILOT_UID,
      role: 'pilot',
      coachId: COACH_UID
    })
    const coachDb = testEnv.authenticatedContext(COACH_UID, { email_verified: true }).firestore()
    await assertSucceeds(getDoc(doc(coachDb, `pilotDirectory/${PILOT_UID}`)))
    await assertFails(getDoc(doc(
      testEnv.authenticatedContext(SECOND_PILOT_UID, { email_verified: true }).firestore(),
      `pilotDirectory/${PILOT_UID}`
    )))
  })

  it('applica create, update e delete admin e nega le stesse mutazioni al coach', async () => {
    const uid = 'qa-directory-managed'
    await testEnv.withSecurityRulesDisabled(async (context) => {
      await setDoc(doc(context.firestore(), `users/${uid}`), {
        uid,
        role: 'pilot',
        coachId: null
      })
    })
    const adminDb = testEnv.authenticatedContext(ADMIN_UID, { email_verified: true }).firestore()
    const coachDb = testEnv.authenticatedContext(COACH_UID, { email_verified: true }).firestore()
    const path = `pilotDirectory/${uid}`

    await assertFails(setDoc(doc(coachDb, path), pilotDirectoryPayload(uid)))
    await assertSucceeds(setDoc(doc(adminDb, path), pilotDirectoryPayload(uid)))
    await assertFails(updateDoc(doc(coachDb, path), { nickname: 'tamper' }))
    await assertFails(deleteDoc(doc(coachDb, path)))
    await assertSucceeds(updateDoc(doc(adminDb, path), { nickname: 'Admin managed' }))
    await assertFails(updateDoc(doc(adminDb, path), { role: 'admin' }))
    await assertSucceeds(updateDoc(doc(adminDb, `users/${uid}`), { role: 'coach' }))
    await assertSucceeds(updateDoc(doc(adminDb, path), { role: 'coach' }))
    await assertSucceeds(deleteDoc(doc(adminDb, path)))
  })
})

describe('canonical session synchronization', () => {
  it('round-trips the current Python summary without reinterpretation', async () => {
    const db = testEnv.authenticatedContext(PILOT_UID, { email_verified: true }).firestore()
    const canonicalSummary = {
      best_rules_version: BEST_RULES_VERSION,
      laps: 2,
      lapsValid: 2,
      bestLap: 100000,
      avgCleanLap: 100500,
      totalTime: 201000,
      stintCount: 1,
      best_qualy_ms: null,
      best_qualy_conditions: null,
      best_session_race_ms: 109999,
      best_session_race_conditions: { airTemp: 20, roadTemp: 28, grip: 'Fast' },
      best_race_ms: 109999,
      best_race_conditions: { airTemp: 20, roadTemp: 28, grip: 'Fast' },
      best_avg_race_ms: 100500,
      best_avg_race_conditions: { airTemp: 20, roadTemp: 28, grip: 'Fast' },
      best_by_grip: { Fast: { source: 'python_fixture' } },
      provenance: { source: 'python', generated_at: '2026-08-14T10:00:00.000Z' }
    }
    const rawObj = {
      ownerId: PILOT_UID,
      session_info: {
        track: 'spa',
        date_start: '2026-08-14T10:00:00.000Z',
        car_model: 'amr_v8_vantage_gt3',
        session_type: 2,
        laps_total: 2,
        laps_valid: 2,
        session_best_lap: 100000,
        avg_clean_lap: 100500,
        total_drive_time_ms: 201000
      },
      stints: [{
        fuel_start: 60,
        laps: [
          { lap_time_ms: 100000, is_valid: true },
          { lap_time_ms: 101000, is_valid: true }
        ]
      }],
      summary: canonicalSummary
    }
    const rawText = JSON.stringify(rawObj)
    const service = createSessionUploadService({
      db,
      chunkSize: 100000,
      getExistingSession: async () => null,
      loadRegistryCache: async () => ({}),
      canSkipViaRegistry: () => false,
      listExistingChunks: async () => []
    })

    const result = await service.uploadOrUpdateSession(
      rawObj,
      rawText,
      'pip-321-canonical.json',
      PILOT_UID
    )

    expect(result.status).toBe('created')
    expect(result.sessionId).toBeTruthy()
    const stored = await assertSucceeds(getDoc(doc(db, `users/${PILOT_UID}/sessions/${result.sessionId}`)))
    expect(stored.data()?.summary).toEqual(canonicalSummary)
  })
})

describe('diagnostics rules', () => {
  it('permette al proprietario create e get puntuale, ma non list', async () => {
    const db = testEnv.authenticatedContext(PILOT_UID, { email_verified: true }).firestore()
    const eventRef = doc(db, `users/${PILOT_UID}/diagnostics/event-1`)

    await assertSucceeds(setDoc(eventRef, diagnosticPayload(PILOT_UID, 'event-1')))
    await assertSucceeds(getDoc(eventRef))
    await assertFails(getDocs(collection(db, `users/${PILOT_UID}/diagnostics`)))
  })

  it('vincola tipi, enum, timestamp server e limiti diagnostica', async () => {
    const db = testEnv.authenticatedContext(PILOT_UID, { email_verified: true }).firestore()
    const ref = doc(db, `users/${PILOT_UID}/diagnostics/event-1`)
    const payload = diagnosticPayload(PILOT_UID, 'event-1')

    await assertFails(setDoc(ref, { ...payload, severity: 'debug' }))
    await assertFails(setDoc(ref, { ...payload, code: 'x'.repeat(81) }))
    await assertFails(setDoc(ref, { ...payload, receivedAt: '2026-07-18T10:00:01.000Z' }))
    await assertFails(setDoc(ref, { ...payload, channel: 'production' }))
    await assertFails(setDoc(ref, {
      ...payload,
      context: Object.fromEntries(Array.from({ length: 13 }, (_, index) => [`key${index}`, index]))
    }))
    await assertFails(setDoc(ref, { ...payload, unexpected: true }))
  })

  it('nega modifica e accesso tra piloti', async () => {
    await testEnv.withSecurityRulesDisabled(async (context) => {
      await setDoc(
        doc(context.firestore(), `users/${PILOT_UID}/diagnostics/event-1`),
        diagnosticPayload(PILOT_UID, 'event-1')
      )
    })

    const ownerDb = testEnv.authenticatedContext(PILOT_UID, { email_verified: true }).firestore()
    const secondPilotDb = testEnv.authenticatedContext(SECOND_PILOT_UID, { email_verified: true }).firestore()
    await assertFails(updateDoc(
      doc(ownerDb, `users/${PILOT_UID}/diagnostics/event-1`),
      { message: 'Tentativo di modifica' }
    ))
    await assertFails(getDoc(
      doc(secondPilotDb, `users/${PILOT_UID}/diagnostics/event-1`)
    ))
  })

  it('permette all’admin list bounded e delete, negando list non bounded', async () => {
    await testEnv.withSecurityRulesDisabled(async (context) => {
      await setDoc(
        doc(context.firestore(), `users/${PILOT_UID}/diagnostics/event-1`),
        diagnosticPayload(PILOT_UID, 'event-1')
      )
    })

    const adminDb = testEnv.authenticatedContext(ADMIN_UID, { email_verified: true }).firestore()
    await assertSucceeds(getDocs(query(collectionGroup(adminDb, 'diagnostics'), limit(50))))
    await assertFails(getDocs(query(collectionGroup(adminDb, 'diagnostics'))))
    await assertFails(getDocs(query(collectionGroup(adminDb, 'diagnostics'), limit(1002))))
    await assertSucceeds(deleteDoc(
      doc(adminDb, `users/${PILOT_UID}/diagnostics/event-1`)
    ))
  })

  it('pagina oltre 50 eventi con cursor stabile receivedAt+path e count coerente', async () => {
    const baseMs = Date.parse('2026-08-18T10:00:00.000Z')
    await testEnv.withSecurityRulesDisabled(async (context) => {
      const db = context.firestore()
      await Promise.all(Array.from({ length: 60 }, (_, index) => {
        const eventId = `bounded-${String(index).padStart(3, '0')}`
        return setDoc(doc(db, `users/${PILOT_UID}/diagnostics/${eventId}`), {
          ...diagnosticPayload(PILOT_UID, eventId),
          component: 'logger',
          severity: 'error',
          receivedAt: Timestamp.fromMillis(baseMs - (index === 50 ? 49 : index) * 1000),
          occurredAt: index === 0
            ? 'not-a-date'
            : index === 1
              ? '2099-01-01T00:00:00.000Z'
              : index === 59
                ? '1999-01-01T00:00:00.000Z'
                : new Date(baseMs + index * 86_400_000).toISOString()
        })
      }))
    })

    const adminDb = testEnv.authenticatedContext(ADMIN_UID, { email_verified: true }).firestore()
    const constraints = [
      where('receivedAt', '>=', Timestamp.fromMillis(baseMs - 120_000)),
      where('receivedAt', '<', Timestamp.fromMillis(baseMs + 1000)),
      where('component', '==', 'logger'),
      where('severity', '==', 'error'),
      orderBy('receivedAt', 'desc'),
      orderBy(documentId(), 'desc')
    ] as const
    const first = await assertSucceeds(getDocs(query(
      collectionGroup(adminDb, 'diagnostics'),
      ...constraints,
      limit(50)
    )))
    const firstLast = first.docs.at(-1)!
    const second = await assertSucceeds(getDocs(query(
      collectionGroup(adminDb, 'diagnostics'),
      ...constraints,
      startAfter(firstLast.data().receivedAt, firstLast.ref.path),
      limit(50)
    )))
    const ids = [...first.docs, ...second.docs].map(snapshot => snapshot.id)

    expect(first.size).toBe(50)
    expect(second.size).toBe(10)
    expect(new Set(ids).size).toBe(60)
    expect(ids[0]).toBe('bounded-000')
    expect(ids.at(-1)).toBe('bounded-059')
    expect(first.docs[0]?.data().occurredAt).toBe('not-a-date')
    expect(first.docs[1]?.data().occurredAt).toBe('2099-01-01T00:00:00.000Z')
    expect(second.docs.at(-1)?.data().occurredAt).toBe('1999-01-01T00:00:00.000Z')
    expect(ids.indexOf('bounded-050')).toBeLessThan(ids.indexOf('bounded-049'))

    const count = await assertSucceeds(getCountFromServer(query(
      collectionGroup(adminDb, 'diagnostics'),
      where('receivedAt', '>=', Timestamp.fromMillis(baseMs - 120_000)),
      where('receivedAt', '<', Timestamp.fromMillis(baseMs + 1000)),
      where('component', '==', 'logger'),
      where('severity', '==', 'error'),
      limit(1001)
    )))
    expect(count.data().count).toBe(60)
  })

  it('nega lettura ed eliminazione diagnostica a coach, piloti e non autenticati', async () => {
    await testEnv.withSecurityRulesDisabled(async (context) => {
      await setDoc(
        doc(context.firestore(), `users/${PILOT_UID}/diagnostics/restricted`),
        diagnosticPayload(PILOT_UID, 'restricted')
      )
    })
    const coachDb = testEnv.authenticatedContext(COACH_UID, { email_verified: true }).firestore()
    const pilotDb = testEnv.authenticatedContext(SECOND_PILOT_UID, { email_verified: true }).firestore()
    const unauthenticatedDb = testEnv.unauthenticatedContext().firestore()
    await assertFails(getDocs(query(collectionGroup(coachDb, 'diagnostics'), limit(50))))
    await assertFails(getDocs(query(collectionGroup(pilotDb, 'diagnostics'), limit(50))))
    await assertFails(getDocs(query(collectionGroup(unauthenticatedDb, 'diagnostics'), limit(50))))
    await assertFails(deleteDoc(doc(coachDb, `users/${PILOT_UID}/diagnostics/restricted`)))
    await assertFails(deleteDoc(doc(pilotDb, `users/${PILOT_UID}/diagnostics/restricted`)))
    await assertFails(deleteDoc(doc(unauthenticatedDb, `users/${PILOT_UID}/diagnostics/restricted`)))
  })

  it('consente solo all’admin la query di pulizia su receivedAt autorevole', async () => {
    const cutoff = Timestamp.fromMillis(Date.now() - 30 * 24 * 60 * 60 * 1000)
    await testEnv.withSecurityRulesDisabled(async (context) => {
      const db = context.firestore()
      await Promise.all([
        setDoc(doc(db, `users/${PILOT_UID}/diagnostics/expired`), {
          ...diagnosticPayload(PILOT_UID, 'expired'),
          receivedAt: Timestamp.fromMillis(cutoff.toMillis() - 1000)
        }),
        setDoc(doc(db, `users/${PILOT_UID}/diagnostics/recent`), {
          ...diagnosticPayload(PILOT_UID, 'recent'),
          receivedAt: Timestamp.fromMillis(cutoff.toMillis() + 1000)
        })
      ])
    })

    const cleanupQuery = (db: ReturnType<ReturnType<typeof testEnv.authenticatedContext>['firestore']>) => query(
      collectionGroup(db, 'diagnostics'),
      where('receivedAt', '<=', cutoff),
      orderBy('receivedAt', 'asc'),
      limit(200)
    )
    const adminDb = testEnv.authenticatedContext(ADMIN_UID, { email_verified: true }).firestore()
    const expired = await assertSucceeds(getDocs(cleanupQuery(adminDb)))
    const cleanupBatch = writeBatch(adminDb)
    expired.docs.forEach(snapshot => cleanupBatch.delete(snapshot.ref))
    await assertSucceeds(cleanupBatch.commit())
    expect((await getDocs(cleanupQuery(adminDb))).empty).toBe(true)
    expect((await getDoc(doc(adminDb, `users/${PILOT_UID}/diagnostics/recent`))).exists()).toBe(true)
    await assertFails(getDocs(cleanupQuery(testEnv.authenticatedContext(COACH_UID, { email_verified: true }).firestore())))
    await assertFails(getDocs(cleanupQuery(testEnv.authenticatedContext(SECOND_PILOT_UID, { email_verified: true }).firestore())))
  })
})

describe('heartbeat and admin projection rules', () => {
  it('mantiene distinte due installazioni dello stesso utente', async () => {
    const db = testEnv.authenticatedContext(PILOT_UID, { email_verified: true }).firestore()
    const a = doc(db, `users/${PILOT_UID}/runtimeInstallations/install-a`)
    const b = doc(db, `users/${PILOT_UID}/runtimeInstallations/install-b`)

    await assertSucceeds(setDoc(a, runtimeInstallationPayload('install-a')))
    await assertSucceeds(setDoc(b, runtimeInstallationPayload('install-b')))
    await assertSucceeds(setDoc(a, {
      ...runtimeInstallationPayload('install-a'),
      lastContactAt: '2026-07-30T19:15:00.000Z'
    }))

    const [aSnap, bSnap] = await Promise.all([getDoc(a), getDoc(b)])
    expect(aSnap.data()?.lastContactAt).toBe('2026-07-30T19:15:00.000Z')
    expect(bSnap.data()?.lastContactAt).toBe('2026-07-30T19:00:00.000Z')
  })

  it('vincola schema, identita e startedAt del report installation-aware', async () => {
    const db = testEnv.authenticatedContext(PILOT_UID, { email_verified: true }).firestore()
    const ref = doc(db, `users/${PILOT_UID}/runtimeInstallations/install-a`)
    await assertFails(setDoc(ref, runtimeInstallationPayload('install-b')))
    await assertFails(setDoc(ref, { ...runtimeInstallationPayload('install-a'), rootKey: 'secret' }))
    await assertFails(setDoc(ref, {
      ...runtimeInstallationPayload('install-a'),
      lastSuiteLaunchAt: 42
    }))
    const legacyPayload: Record<string, unknown> = runtimeInstallationPayload('install-a')
    delete legacyPayload.lastSuiteLaunchAt
    delete legacyPayload.lastDashboardOpenedAt
    await assertSucceeds(setDoc(ref, legacyPayload))
    await assertSucceeds(setDoc(ref, runtimeInstallationPayload('install-a')))
    await assertFails(setDoc(ref, {
      ...runtimeInstallationPayload('install-a'),
      startedAt: '2026-07-30T18:30:00.000Z'
    }))
  })

  it('nega cross-user e coach, consente read/list admin', async () => {
    await testEnv.withSecurityRulesDisabled(async (context) => {
      await setDoc(
        doc(context.firestore(), `users/${PILOT_UID}/runtimeInstallations/install-a`),
        runtimeInstallationPayload('install-a')
      )
    })
    const otherDb = testEnv.authenticatedContext(SECOND_PILOT_UID, { email_verified: true }).firestore()
    const coachDb = testEnv.authenticatedContext(COACH_UID, { email_verified: true }).firestore()
    const adminDb = testEnv.authenticatedContext(ADMIN_UID, { email_verified: true }).firestore()

    await assertFails(getDoc(doc(otherDb, `users/${PILOT_UID}/runtimeInstallations/install-a`)))
    await assertFails(getDocs(collectionGroup(coachDb, 'runtimeInstallations')))
    await assertSucceeds(getDoc(doc(adminDb, `users/${PILOT_UID}/runtimeInstallations/install-a`)))
    await assertSucceeds(getDocs(collectionGroup(adminDb, 'runtimeInstallations')))
  })

  it('permette heartbeat owner e mirror pilotDirectory senza cambiare ruolo', async () => {
    const db = testEnv.authenticatedContext(PILOT_UID, { email_verified: true }).firestore()
    await assertSucceeds(setDoc(doc(db, `users/${PILOT_UID}`), {
      clientRuntime: {
        schemaVersion: 1,
        suiteVersion: '0.4.0-dev.1',
        channel: 'develop',
        updateState: 'current',
        lastHeartbeatAt: '2026-07-18T10:00:00.000Z'
      }
    }, { merge: true }))
    await assertSucceeds(setDoc(doc(db, `pilotDirectory/${PILOT_UID}`), {
      uid: PILOT_UID,
      schemaVersion: 1,
      clientLastHeartbeatAt: '2026-07-18T10:00:00.000Z'
    }, { merge: true }))
  })

  it('espone la proiezione heartbeat all’admin e la isola dagli altri piloti', async () => {
    await testEnv.withSecurityRulesDisabled(async (context) => {
      await setDoc(doc(context.firestore(), `pilotDirectory/${PILOT_UID}`), {
        uid: PILOT_UID,
        role: 'pilot',
        coachId: null,
        clientLastHeartbeatAt: '2026-07-18T10:00:00.000Z'
      })
    })

    const adminDb = testEnv.authenticatedContext(ADMIN_UID, { email_verified: true }).firestore()
    const otherDb = testEnv.authenticatedContext(SECOND_PILOT_UID, { email_verified: true }).firestore()
    await assertSucceeds(getDoc(doc(adminDb, `pilotDirectory/${PILOT_UID}`)))
    await assertFails(getDoc(doc(otherDb, `pilotDirectory/${PILOT_UID}`)))
  })
})

describe('migration checkpoint emulator', () => {
  it('serializza checkpoint e rifiuta un writer stale dopo cambio lease', async () => {
    const db = testEnv.authenticatedContext(PILOT_UID, { email_verified: true }).firestore()
    const userRef = doc(db, `users/${PILOT_UID}`)
    await assertSucceeds(setDoc(userRef, {
      maintenance: {
        canonicalDataMigration: { version: 5, bestRulesVersion: 5, status: 'running' },
        firebaseStructureHealth: {
          status: 'repairing',
          lease: { id: 'lease-1', expiresAt: '2026-07-30T19:00:00.000Z' }
        }
      }
    }, { merge: true }))

    const run = <T>(callback: Parameters<typeof advanceCanonicalMigrationCheckpoint>[0]['runTransaction'] extends (
      callback: infer C
    ) => Promise<T> ? C : never) => runTransaction(db, async (transaction) => callback(transaction as never))
    const first = buildCanonicalMigrationCheckpoint({
      attempt: 1,
      phase: 'rebuild',
      targetMigrationVersion: 5,
      targetBestRulesVersion: 5
    })
    await expect(advanceCanonicalMigrationCheckpoint({
      runTransaction: run as never,
      userRef,
      leaseId: 'lease-1',
      checkpoint: first
    })).resolves.toBe('advanced')

    await assertSucceeds(setDoc(userRef, {
      maintenance: {
        firebaseStructureHealth: {
          status: 'repairing',
          lease: { id: 'lease-2', expiresAt: '2026-07-30T19:10:00.000Z' }
        }
      }
    }, { merge: true }))
    const stale = buildCanonicalMigrationCheckpoint({
      attempt: 2,
      phase: 'checking_status',
      targetMigrationVersion: 5,
      targetBestRulesVersion: 5,
      resumedFrom: 'rebuild'
    })
    await expect(advanceCanonicalMigrationCheckpoint({
      runTransaction: run as never,
      userRef,
      leaseId: 'lease-1',
      checkpoint: stale
    })).resolves.toBe('stale_lease')

    const beforeResume = (await getDoc(userRef)).data()?.maintenance?.canonicalDataMigration?.checkpoint
    expect(beforeResume.phase).toBe('rebuild')
    expect(beforeResume.attempt).toBe(1)
    await expect(advanceCanonicalMigrationCheckpoint({
      runTransaction: run as never,
      userRef,
      leaseId: 'lease-2',
      checkpoint: stale
    })).resolves.toBe('advanced')
    const resumed = (await getDoc(userRef)).data()?.maintenance?.canonicalDataMigration?.checkpoint
    expect(resumed).toMatchObject({ attempt: 2, phase: 'checking_status', resumedFrom: 'rebuild' })
  })

  it('nega downgrade future e richiede completed prima di healthy', async () => {
    const db = testEnv.authenticatedContext(PILOT_UID, { email_verified: true }).firestore()
    const userRef = doc(db, `users/${PILOT_UID}`)
    await assertSucceeds(setDoc(userRef, {
      maintenance: {
        canonicalDataMigration: { version: 6, bestRulesVersion: 6, status: 'completed' },
        firebaseStructureHealth: { status: 'future_schema' }
      }
    }, { merge: true }))
    const stored = (await getDoc(userRef)).data()?.maintenance
    expect(inspectFirebaseStructureState({
      migration: stored?.canonicalDataMigration,
      health: stored?.firebaseStructureHealth,
      targetMigrationVersion: 5,
      targetBestRulesVersion: 5
    }).action).toBe('future_schema')

    const finalVerification = buildCanonicalMigrationCheckpoint({
      attempt: 1,
      phase: 'final_verification',
      targetMigrationVersion: 5,
      targetBestRulesVersion: 5
    })
    expect(isCompletedCanonicalMigrationCheckpoint({
      checkpoint: finalVerification,
      targetMigrationVersion: 5,
      targetBestRulesVersion: 5
    })).toBe(false)
  })
})

// ============================================================================
// Pit Wall (PIP-359): il collegamento fra pilota e ingegnere e' un permesso fra
// due account. Qui si prova che nessuno possa autorizzarsi da solo, che la
// telemetria non abbia una porta d'ingresso, e che l'esito di un ordine lo
// dichiari soltanto il PC che lo applica davvero.
// ============================================================================

// PIP-441: indici di avvio (piste e calendario) — owner ok, altri utenti negati, versione vincolata.
describe('startup index documents (PIP-441)', () => {
  const trackBestsIndex = (overrides: Record<string, unknown> = {}) => ({
    version: 1, bestRulesVersion: 5, updatedAt: '2026-09-22T10:00:00.000Z', complete: true,
    tracks: { monza: { version: 4, bestRulesVersion: 5, trackId: 'monza', bests: {}, activity: { sessionCount: 1 }, lastSessionDate: null } },
    ...overrides
  })
  const raceCalendarIndex = (overrides: Record<string, unknown> = {}) => ({
    version: 1, updatedAt: '2026-09-22T10:00:00.000Z', truncated: false,
    events: [{ id: 'e1', title: 'Sprint', startsAt: '2026-10-01T18:00:00.000Z', trackName: 'Monza', carName: '', simGridUrl: '', raceUrl: '', createdBy: PILOT_UID, createdByRole: 'pilot', createdAt: '', updatedAt: '' }],
    ...overrides
  })

  it('trackBestsIndex/v1: owner crea, merge incrementale, legge ed elimina; altri negati', async () => {
    const owner = testEnv.authenticatedContext(PILOT_UID, { email_verified: true }).firestore()
    const ref = doc(owner, `users/${PILOT_UID}/trackBestsIndex/v1`)
    await assertSucceeds(setDoc(ref, trackBestsIndex()))
    await assertSucceeds(setDoc(ref, { version: 1, updatedAt: '2026-09-22T11:00:00.000Z', tracks: { spa: { version: 4, bestRulesVersion: 5, trackId: 'spa', bests: {}, activity: {}, lastSessionDate: null } } }, { merge: true }))
    const merged = (await getDoc(ref)).data()
    expect(merged?.complete).toBe(true)
    expect(Object.keys(merged?.tracks || {}).sort()).toEqual(['monza', 'spa'])
    await assertFails(setDoc(ref, trackBestsIndex({ version: 2 })))
    await assertFails(setDoc(ref, trackBestsIndex({ rootKey: 'secret' })))
    await assertFails(setDoc(ref, trackBestsIndex({ tracks: 'not-a-map' })))
    await assertFails(setDoc(doc(owner, `users/${PILOT_UID}/trackBestsIndex/v2`), trackBestsIndex()))

    const other = testEnv.authenticatedContext(SECOND_PILOT_UID, { email_verified: true }).firestore()
    await assertFails(getDoc(doc(other, `users/${PILOT_UID}/trackBestsIndex/v1`)))
    await assertFails(setDoc(doc(other, `users/${PILOT_UID}/trackBestsIndex/v1`), trackBestsIndex()))
    await assertFails(deleteDoc(doc(other, `users/${PILOT_UID}/trackBestsIndex/v1`)))
    await assertSucceeds(getDoc(doc(testEnv.authenticatedContext(ADMIN_UID, { email_verified: true }).firestore(), `users/${PILOT_UID}/trackBestsIndex/v1`)))
    await assertSucceeds(deleteDoc(ref))
  })

  // PIP-444 (b): un documento per pista, scritto solo dall'owner (sezioni mappa, versione 1, trackId = id).
  it('trackProjections/{trackId}: owner crea per sezione, legge ed elimina; coach legge; altri negati; schema vincolato', async () => {
    const owner = testEnv.authenticatedContext(PILOT_UID, { email_verified: true }).firestore()
    const ref = doc(owner, `users/${PILOT_UID}/trackProjections/monza`)
    const bests = { version: 4, bestRulesVersion: 5, trackId: 'monza', bests: {}, activity: { sessionCount: 1 }, syncedSessionIds: ['s1'], lastSessionDate: null }
    const detail = { schemaVersion: 2, trackId: 'monza', lastSessionDate: null, categories: {} }
    await assertSucceeds(setDoc(ref, { schemaVersion: 1, trackId: 'monza', bests, updatedAt: serverTimestamp() }, { mergeFields: ['schemaVersion', 'trackId', 'bests', 'updatedAt'] }))
    await assertSucceeds(setDoc(ref, { schemaVersion: 1, trackId: 'monza', detail, updatedAt: serverTimestamp() }, { mergeFields: ['schemaVersion', 'trackId', 'detail', 'updatedAt'] }))
    const merged = (await getDoc(ref)).data()
    expect(merged?.bests.activity.sessionCount).toBe(1)
    expect(merged?.detail.schemaVersion).toBe(2)
    await assertSucceeds(setDoc(ref, { schemaVersion: 1, trackId: 'monza', bests: null, detail: null }))
    await assertFails(setDoc(ref, { schemaVersion: 2, trackId: 'monza', bests, detail }))
    await assertFails(setDoc(ref, { schemaVersion: 1, trackId: 'spa', bests, detail }))
    await assertFails(setDoc(ref, { schemaVersion: 1, trackId: 'monza', bests: 'not-a-map' }))
    await assertFails(setDoc(ref, { schemaVersion: 1, trackId: 'monza', extra: true }))
    await assertFails(setDoc(ref, { trackId: 'monza', bests }))

    const other = testEnv.authenticatedContext(SECOND_PILOT_UID, { email_verified: true }).firestore()
    await assertFails(getDoc(doc(other, `users/${PILOT_UID}/trackProjections/monza`)))
    await assertFails(setDoc(doc(other, `users/${PILOT_UID}/trackProjections/monza`), { schemaVersion: 1, trackId: 'monza', bests, detail }))
    await assertFails(deleteDoc(doc(other, `users/${PILOT_UID}/trackProjections/monza`)))
    // Coach non assegnato (coachId null nel fixture): negato come per trackBests.
    await assertFails(getDoc(doc(testEnv.authenticatedContext(COACH_UID, { email_verified: true }).firestore(), `users/${PILOT_UID}/trackProjections/monza`)))
    await assertSucceeds(getDoc(doc(testEnv.authenticatedContext(ADMIN_UID, { email_verified: true }).firestore(), `users/${PILOT_UID}/trackProjections/monza`)))
    await assertSucceeds(deleteDoc(ref))
  })

  it('raceCalendarIndex/v1: owner e coach assegnato scrivono, altri negati, versione e lista vincolate', async () => {
    const owner = testEnv.authenticatedContext(PILOT_UID, { email_verified: true }).firestore()
    const ref = doc(owner, `users/${PILOT_UID}/raceCalendarIndex/v1`)
    await assertSucceeds(setDoc(ref, raceCalendarIndex()))
    await assertSucceeds(setDoc(ref, raceCalendarIndex({ events: [] })))
    await assertFails(setDoc(ref, raceCalendarIndex({ version: 2 })))
    await assertFails(setDoc(ref, raceCalendarIndex({ extra: true })))
    await assertFails(setDoc(ref, raceCalendarIndex({ truncated: 'no' })))
    await assertFails(setDoc(ref, raceCalendarIndex({ events: Array.from({ length: 26 }, (_, index) => ({ id: `e${index}` })) })))

    const other = testEnv.authenticatedContext(SECOND_PILOT_UID, { email_verified: true }).firestore()
    await assertFails(getDoc(doc(other, `users/${PILOT_UID}/raceCalendarIndex/v1`)))
    await assertFails(setDoc(doc(other, `users/${PILOT_UID}/raceCalendarIndex/v1`), raceCalendarIndex()))

    const coach = testEnv.authenticatedContext(COACH_UID, { email_verified: true }).firestore()
    await assertFails(setDoc(doc(coach, `users/${PILOT_UID}/raceCalendarIndex/v1`), raceCalendarIndex()))
    await testEnv.withSecurityRulesDisabled(async (context) => {
      await updateDoc(doc(context.firestore(), `users/${PILOT_UID}`), { coachId: COACH_UID })
    })
    await assertSucceeds(getDoc(doc(coach, `users/${PILOT_UID}/raceCalendarIndex/v1`)))
    await assertSucceeds(setDoc(doc(coach, `users/${PILOT_UID}/raceCalendarIndex/v1`), raceCalendarIndex()))
    await assertFails(deleteDoc(doc(coach, `users/${PILOT_UID}/raceCalendarIndex/v1`)))
    await assertSucceeds(deleteDoc(ref))
  })
})

describe('Pitwall cutover: legacy Firestore protocol is closed for every client', () => {
  const paths = ['pitwallGrants/a_b', 'pitwallRooms/room', 'pitwallRooms/room/members/driver',
    'pitwallRooms/room/control/activeOrder', 'pitwallRooms/room/orders/order',
    'pitwallVehicles/fingerprint', 'pitwallSessions/driver', 'pitwallSessions/driver/orders/order',
    'pitwallSessions/driver/signals/signal']
  it('denies reads, creates, updates and deletes even to former participants and admins', async () => {
    await testEnv.withSecurityRulesDisabled(async context => {
      for (const path of paths) await setDoc(doc(context.firestore(), path), {
        driverUid: PILOT_UID, engineerUid: COACH_UID, status: 'pending', hostUid: PILOT_UID,
        memberUids: [PILOT_UID, COACH_UID], managerUids: [PILOT_UID], allowedUids: [COACH_UID],
      })
    })
    for (const uid of [PILOT_UID, COACH_UID, ADMIN_UID]) {
      const db = testEnv.authenticatedContext(uid, { email_verified: true }).firestore()
      for (const path of paths) {
        await assertFails(getDoc(doc(db, path)))
        await assertFails(updateDoc(doc(db, path), { status: 'applied' }))
        await assertFails(deleteDoc(doc(db, path)))
        await assertFails(setDoc(doc(db, `${path}-new`), { driverUid: uid, status: 'pending' }))
      }
    }
  })
})

it("PIP-694 every signed-in driver reads other drivers' sessions and chunks; signed-out never", async () => {
  const foreign = testEnv.authenticatedContext(SECOND_PILOT_UID, { email_verified: true }).firestore()
  const anonymous = testEnv.unauthenticatedContext().firestore()
  const sessionPath = `users/${PILOT_UID}/sessions/pip694-visible`
  const chunkPath = `${sessionPath}/rawChunks/0`
  await testEnv.withSecurityRulesDisabled(async (context) => {
    const db = context.firestore()
    await setDoc(doc(db, sessionPath), { isPublic: false, ownerId: PILOT_UID })
    await setDoc(doc(db, chunkPath), { isPublic: false, idx: 0, chunk: 'x' })
  })
  await assertSucceeds(getDoc(doc(foreign, sessionPath)))
  await assertSucceeds(getDoc(doc(foreign, chunkPath)))
  await assertSucceeds(getDocs(collection(foreign, `${sessionPath}/rawChunks`)))
  await assertFails(getDoc(doc(anonymous, sessionPath)))
  await assertFails(getDoc(doc(anonymous, chunkPath)))
})

it('PIP-591 a shared session stays shared after a new sync that rewrites and adds chunks', async () => {
  const owner = testEnv.authenticatedContext(PILOT_UID, { email_verified: true }).firestore()
  const foreign = testEnv.authenticatedContext(SECOND_PILOT_UID, { email_verified: true }).firestore()
  const lap = (n: number) => ({ lap_number: n, lap_time_ms: 120000 + n, sector_times_ms: [], validity: 'valid', completeness: 'complete' })
  const raw = (laps: number) => ({ schema: 'racercore.session', version: 1, game_id: 'acc', session_id: 'pip591-resync', ownerId: PILOT_UID,
    capabilities: {}, session_info: { track: 'Monza', track_variant: 'gp', car: 'Ferrari', date_start: '2026-10-23T18:00:00Z',
      session_kind: 'unknown', laps_total: laps },
    stints: [{ stint_number: 1, laps: Array.from({ length: laps }, (_, i) => lap(i + 1)) }], recording_state: 'stopped',
    summary: { schema: 'racercore.timing-summary', version: 1, laps, lapsValid: laps, bestLap: 120001, avgCleanLap: null,
      totalTime: 120000 * laps, stintCount: 1 } })
  const service = createSessionUploadService({ db: owner, chunkSize: 200, getExistingSession: async (uid: string, id: string) =>
    (await getDoc(doc(owner, `users/${uid}/sessions/${id}`))).data() ?? null,
  loadRegistryCache: async () => ({}), canSkipViaRegistry: () => false,
  listExistingChunks: async (uid: string, id: string) => (await getDocs(collection(owner, `users/${uid}/sessions/${id}/rawChunks`))).docs.map(d => ({ id: d.id, ref: d.ref })) })
  const first = raw(2)
  const created = await service.uploadOrUpdateSession(first, JSON.stringify(first), 'pip591.json', PILOT_UID)
  const path = `users/${PILOT_UID}/sessions/${created.sessionId}`
  // Condivisione come fa useSessionSharing: sessione e chunk pubblici insieme.
  const batch = writeBatch(owner)
  batch.update(doc(owner, path), { isPublic: true })
  for (const chunk of (await getDocs(collection(owner, `${path}/rawChunks`))).docs) batch.update(chunk.ref, { isPublic: true })
  await batch.commit()
  const before = (await getDocs(collection(owner, `${path}/rawChunks`))).size
  const second = raw(12) // piu' giri: chunk riscritti e chunk nuovi
  const updated = await service.uploadOrUpdateSession(second, JSON.stringify(second), 'pip591.json', PILOT_UID)
  expect(updated.status, JSON.stringify(updated)).not.toBe('unchanged')
  const after = await getDocs(collection(owner, `${path}/rawChunks`))
  expect(after.size).toBeGreaterThan(before)
  await assertSucceeds(getDoc(doc(foreign, path)))
  for (const chunk of after.docs) await assertSucceeds(getDoc(doc(foreign, chunk.ref.path)))
})

it('PIP-591 sharing that starts during a sync also covers the chunks that sync adds', async () => {
  const owner = testEnv.authenticatedContext(PILOT_UID, { email_verified: true }).firestore()
  const foreign = testEnv.authenticatedContext(SECOND_PILOT_UID, { email_verified: true }).firestore()
  const lap = (n: number) => ({ lap_number: n, lap_time_ms: 120000 + n, sector_times_ms: [], validity: 'valid', completeness: 'complete' })
  const raw = (laps: number) => ({ schema: 'racercore.session', version: 1, game_id: 'acc', session_id: 'pip591-race', ownerId: PILOT_UID,
    capabilities: {}, session_info: { track: 'Monza', track_variant: 'gp', car: 'Ferrari', date_start: '2026-10-23T19:00:00Z',
      session_kind: 'unknown', laps_total: laps },
    stints: [{ stint_number: 1, laps: Array.from({ length: laps }, (_, i) => lap(i + 1)) }], recording_state: 'stopped',
    summary: { schema: 'racercore.timing-summary', version: 1, laps, lapsValid: laps, bestLap: 120001, avgCleanLap: null,
      totalTime: 120000 * laps, stintCount: 1 } })
  let shareDuringRead: string | null = null
  const service = createSessionUploadService({ db: owner, chunkSize: 200, getExistingSession: async (uid: string, id: string) => {
    const data = (await getDoc(doc(owner, `users/${uid}/sessions/${id}`))).data() ?? null
    if (shareDuringRead) {
      // La condivisione (come useSessionSharing) avviene dopo che l'upload ha letto la sessione privata.
      const path = shareDuringRead
      shareDuringRead = null
      const batch = writeBatch(owner)
      batch.update(doc(owner, path), { isPublic: true })
      for (const chunk of (await getDocs(collection(owner, `${path}/rawChunks`))).docs) batch.update(chunk.ref, { isPublic: true })
      await batch.commit()
    }
    return data
  },
  loadRegistryCache: async () => ({}), canSkipViaRegistry: () => false,
  listExistingChunks: async (uid: string, id: string) => (await getDocs(collection(owner, `users/${uid}/sessions/${id}/rawChunks`))).docs.map(d => ({ id: d.id, ref: d.ref })) })
  const first = raw(2)
  const created = await service.uploadOrUpdateSession(first, JSON.stringify(first), 'pip591-race.json', PILOT_UID)
  const path = `users/${PILOT_UID}/sessions/${created.sessionId}`
  // Gia' condivisa e poi revocata: il documento dice esplicitamente isPublic=false,
  // quindi l'upload non rilegge la sessione prima del commit.
  await updateDoc(doc(owner, path), { isPublic: false })
  const before = (await getDocs(collection(owner, `${path}/rawChunks`))).size
  shareDuringRead = path
  const second = raw(12)
  const updated = await service.uploadOrUpdateSession(second, JSON.stringify(second), 'pip591-race.json', PILOT_UID)
  expect(updated.status, JSON.stringify(updated)).not.toBe('unchanged')
  expect(shareDuringRead).toBeNull()
  const after = await getDocs(collection(owner, `${path}/rawChunks`))
  expect(after.size).toBeGreaterThan(before)
  await assertSucceeds(getDoc(doc(foreign, path)))
  for (const chunk of after.docs) await assertSucceeds(getDoc(doc(foreign, chunk.ref.path)))
})

it('PIP-591 the owner can repair an old public profile that has no createdAt', async () => {
  const db = testEnv.authenticatedContext(PILOT_UID, { email_verified: true }).firestore()
  const profileRef = doc(db, `publicProfiles/${PILOT_UID}`)
  // Profilo vecchio: senza createdAt e con un nickname da riallineare.
  await testEnv.withSecurityRulesDisabled(async (context) => {
    await setDoc(doc(context.firestore(), `publicProfiles/${PILOT_UID}`), {
      uid: PILOT_UID, nickname: 'Vecchio', avatarUrl: null, updatedAt: '2026-01-01T00:00:00.000Z',
    })
  })
  const user = { uid: PILOT_UID, displayName: 'Nuovo', email: 'qa@example.invalid' }
  const current = (await getDoc(profileRef)).data()
  // Prima della correzione il ripristino aggiungeva createdAt e le Rules lo rifiutavano.
  await assertFails(setDoc(profileRef, { ...current, nickname: 'Nuovo', createdAt: '2026-10-24T00:00:00.000Z' }, { merge: true }))
  await assertSucceeds(setDoc(profileRef, buildPublicProfileRepair(user, 'Nuovo', true, current)!, { merge: true }))
  expect((await getDoc(profileRef)).data()?.nickname).toBe('Nuovo')
  // Profilo con uid sbagliato: non si tocca (lo ripara un admin), il resto del provisioning prosegue.
  expect(buildPublicProfileRepair(user, 'Nuovo', true, { ...current, uid: 'altro' })).toBeNull()
  // Profilo nuovo: creazione completa, accettata dalle Rules.
  await testEnv.withSecurityRulesDisabled(async (context) => { await deleteDoc(doc(context.firestore(), `publicProfiles/${PILOT_UID}`)) })
  await assertSucceeds(setDoc(profileRef, buildPublicProfileRepair(user, 'Nuovo', false, null)!))
})

describe('decision 27/10: notification inbox behind the bell', () => {
  const THIRD_UID = 'qa-third'
  const inboxDoc = (db: ReturnType<ReturnType<RulesTestEnvironment['authenticatedContext']>['firestore']>, owner: string, id: string) =>
    doc(db, `users/${owner}/notifications/${id}`)
  const request = (fromUid: string, extra: Record<string, unknown> = {}) =>
    ({ type: 'friend-request', fromUid, fromNickname: 'Popo', createdAt: serverTimestamp(), ...extra })

  it('a verified sender creates only its own small pointer, with the id fixed by the content; no updates', async () => {
    const sender = testEnv.authenticatedContext(SECOND_PILOT_UID, { email_verified: true }).firestore()
    const unverified = testEnv.authenticatedContext(THIRD_UID, { email_verified: false }).firestore()
    const id = `friend-request-${SECOND_PILOT_UID}`
    await assertFails(setDoc(inboxDoc(unverified, PILOT_UID, `friend-request-${THIRD_UID}`), request(THIRD_UID)))
    await assertFails(setDoc(inboxDoc(sender, PILOT_UID, id), request(THIRD_UID)))
    await assertFails(setDoc(inboxDoc(sender, PILOT_UID, `friend-request-${THIRD_UID}`), request(SECOND_PILOT_UID)))
    await assertFails(setDoc(inboxDoc(sender, PILOT_UID, id), request(SECOND_PILOT_UID, { text: 'ciao' })))
    await assertFails(setDoc(inboxDoc(sender, PILOT_UID, id), request(SECOND_PILOT_UID, { roomId: 'r1' })))
    await assertFails(setDoc(inboxDoc(sender, PILOT_UID, id), request(SECOND_PILOT_UID, { createdAt: Timestamp.fromMillis(0) })))
    await assertFails(setDoc(inboxDoc(sender, PILOT_UID, id), request(SECOND_PILOT_UID, { fromNickname: 'x'.repeat(61) })))
    await assertFails(setDoc(inboxDoc(sender, PILOT_UID, id), request(SECOND_PILOT_UID, { type: 'message' })))
    await assertFails(setDoc(inboxDoc(sender, SECOND_PILOT_UID, id), request(SECOND_PILOT_UID)))
    await assertSucceeds(setDoc(inboxDoc(sender, PILOT_UID, id), request(SECOND_PILOT_UID)))
    // Nothing is ever updated: a new request replaces the pointer with delete + create.
    await assertFails(setDoc(inboxDoc(sender, PILOT_UID, id), request(SECOND_PILOT_UID)))
    await assertFails(updateDoc(inboxDoc(sender, PILOT_UID, id), { fromNickname: 'Altro' }))
    // Room invite: the id is the room.
    const invite = { type: 'room-invite', fromUid: SECOND_PILOT_UID, fromNickname: 'Popo', roomId: 'a1b2c3', createdAt: serverTimestamp() }
    await assertFails(setDoc(inboxDoc(sender, PILOT_UID, 'room-invite-other'), invite))
    await assertFails(setDoc(inboxDoc(sender, PILOT_UID, 'room-invite-a.b'), { ...invite, roomId: 'a.b' }))
    await assertFails(setDoc(inboxDoc(sender, PILOT_UID, 'room-invite-'), { ...invite, roomId: '' }))
    await assertSucceeds(setDoc(inboxDoc(sender, PILOT_UID, 'room-invite-a1b2c3'), invite))
  })

  it('the owner reads, lists (newest first, capped) and deletes; the sender deletes only its own; others nothing', async () => {
    const owner = testEnv.authenticatedContext(PILOT_UID, { email_verified: true }).firestore()
    const sender = testEnv.authenticatedContext(SECOND_PILOT_UID, { email_verified: true }).firestore()
    const third = testEnv.authenticatedContext(THIRD_UID, { email_verified: true }).firestore()
    await assertSucceeds(setDoc(inboxDoc(sender, PILOT_UID, `friend-request-${SECOND_PILOT_UID}`), request(SECOND_PILOT_UID)))
    await assertSucceeds(setDoc(inboxDoc(third, PILOT_UID, `friend-request-${THIRD_UID}`), request(THIRD_UID)))
    const listed = await assertSucceeds(getDocs(query(collection(owner, `users/${PILOT_UID}/notifications`), orderBy('createdAt', 'desc'), limit(20))))
    expect(listed.size).toBe(2)
    await assertSucceeds(getDoc(inboxDoc(owner, PILOT_UID, `friend-request-${THIRD_UID}`)))
    await assertFails(getDoc(inboxDoc(sender, PILOT_UID, `friend-request-${SECOND_PILOT_UID}`)))
    await assertFails(getDocs(collection(third, `users/${PILOT_UID}/notifications`)))
    // The sender cancels its own pointer, never someone else's.
    await assertFails(deleteDoc(inboxDoc(sender, PILOT_UID, `friend-request-${THIRD_UID}`)))
    await assertSucceeds(deleteDoc(inboxDoc(sender, PILOT_UID, `friend-request-${SECOND_PILOT_UID}`)))
    // The owner deletes anything in the inbox (an answered request, "Cancella account").
    await assertSucceeds(deleteDoc(inboxDoc(owner, PILOT_UID, `friend-request-${THIRD_UID}`)))
  })

  it('consent: the app now writes no diagnostics choice; documents carrying the old field stay valid', async () => {
    const db = testEnv.authenticatedContext(FRESH_PILOT_UID, { email: FRESH_PILOT_EMAIL, email_verified: true }).firestore()
    const userRef = doc(db, `users/${FRESH_PILOT_UID}`)
    const consent = { termsVersion: '2026-10-27', privacyVersion: '2026-10-27', acceptedAt: '2026-10-27T10:00:00.000Z' }
    await assertSucceeds(setDoc(userRef, initialPilotUserPayload(FRESH_PILOT_UID, { consent: { ...consent, diagnostics: false } })))
    await assertSucceeds(updateDoc(userRef, { nickname: 'Rinominato' }))
    await assertSucceeds(updateDoc(userRef, { consent: { ...consent, choicesAt: '2026-10-27T10:01:00.000Z', usage: false, library: true } }))
  })
})

it('restricts ranking pages to verified readers and rejects forged results', async () => {
  const pilot = testEnv.authenticatedContext(PILOT_UID, { email_verified:true }).firestore()
  const path = 'rankingGames/acc/tracks/spa/pages/0'
  await testEnv.withSecurityRulesDisabled(c => setDoc(doc(c.firestore(),path),{version:1,rows:[]}))
  await assertSucceeds(getDocs(collection(pilot,'rankingGames/acc/tracks/spa/pages')))
  await assertFails(getDoc(doc(testEnv.unauthenticatedContext().firestore(),path)))
  await assertFails(getDoc(doc(testEnv.authenticatedContext('pending').firestore(),path)))
  await assertFails(setDoc(doc(pilot,path),{rows:[]}))
  await assertFails(deleteDoc(doc(pilot,path)))
  await assertFails(getDoc(doc(pilot,'rankingGames/acc/drivers/pilot/laps/id')))
  await assertFails(getDocs(collection(pilot,'rankingGames/evo/tracks/spa/pages')))
})
