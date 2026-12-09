// ============================================
// useElectronSync - Telemetry file sync to Firebase
// ============================================
// Public Electron sync facade used by the desktop UI.
// Internally this now separates:
// - scan (detect pending files)
// - queue (upload only pending files)
// - projection refresh (only after real changes)
// Destructive maintenance is intentionally outside this normal sync facade.

import { ref, computed } from 'vue'
import { collection, doc } from 'firebase/firestore'
import { useFirebaseAuth } from './useFirebaseAuth'
import { useTelemetryData } from './useTelemetryData'
import { endFirebaseScenario, startFirebaseScenario, trackedGetDoc, trackedGetDocs, trackedSetDoc, trackedWriteBatch } from './useFirebaseTracker'
import { db } from '~/config/firebase'
import { BEST_RULES_VERSION } from '~/utils/sessionParser'
import { ensureLocalTelemetrySummariesCanonical } from '~/utils/localCanonicalSummary'
import {
    createSessionUploadService,
    calculateContentHash,
    type RegistryCacheEntry,
    type RegistryCloudState
} from '~/services/sync/sessionUploadService'
import type { TrackBestProjectionDelta } from '~/services/sync/trackBestsProjectionService'
import {
    setupAutoSyncController,
    type CloudOwnerLease
} from '~/services/sync/autoSyncController'
import { createSyncScanService, type PendingSyncFile, type TelemetryFileDescriptor, type SyncScanResult } from '~/services/sync/syncScanService'
import { createSyncQueueService } from '~/services/sync/syncQueueService'
import { syncFailureCode, syncOutcomeCounts } from '~/services/sync/syncOutcome'
import { noteFeatureUse } from '~/services/usage/featureUseNote'
import {
    createSyncMutationJournal,
    recoverPartialSyncMutations,
    runLocalMutationBoundary,
    type SyncMutationJournal
} from '~/services/sync/syncMutationJournal'
import { refreshSyncProjections, type ProjectionWrite } from '~/services/sync/syncProjectionRefreshService'
import type { UserProjectionDelta } from '~/services/sync/syncUserProjectionDeltaService'
import { resolveSyncTriggerAction, type SyncTrigger } from '~/services/sync/syncTriggerPolicy'
import { createOwnerOperationTracker } from '~/services/sync/ownerOperationTracker'
import { useOwnerDataMaintenance } from './useOwnerDataMaintenance'
import { getRecentActivityDateKeys, getTelemetryActivityDateKey } from '~/services/telemetry/activityProjectionService'
import { invalidateTelemetryCaches } from '~/services/cache/telemetryCacheInvalidationService'
import { loadOwnerDocument, rememberOwnerDocumentWrite, type OwnerDocumentSnapshot } from '~/repositories/ownerDocumentRepository'
// PIP-444: mirror locale dei riepiloghi (0 riletture con la stessa revisione) e sua pubblicazione.
import {
    SYNC_MIRROR_CACHE_KEY,
    getSyncMirror,
    invalidateSyncMirror,
    refPath,
    setSyncMirror
} from '~/services/sync/syncMirrorService'
import { notifyOwnerCacheChanged } from '~/services/cache/ownerCacheSignals'
import { recordFirebaseJournalEvent } from '~/services/monitoring/firebaseOpsJournal'
import { refreshOwnStats } from '~/repositories/statsRepository'
import { createRuntimeBootstrapCoordinator } from '~/services/runtime/runtimeBootstrapCoordinator'
import {
    buildRendererBootstrapContext,
    cacheRendererMaintenanceCompatibility,
    canRunBootstrapSync,
    recordRendererBootstrapEvent,
    resolveMaintenanceMigrationResult,
    resolveRendererUpdateResult,
    shouldPublishRuntimeBootstrapSnapshot
} from '~/services/runtime/rendererRuntimeBootstrapAdapter'
import {
    OWNER_DATA_MIGRATION_VERSION,
    type OwnerDataMaintenanceReport
} from '~/services/sync/ownerDataMaintenanceService'
import {
    isRuntimeWindowOwner,
    requestRuntimeWindowManualSync
} from '~/services/runtime/runtimeWindowBridge'

const SYNC_CALLER = 'ElectronSync'
// eslint-disable-next-line @typescript-eslint/no-explicit-any -- TODO: add precise type
async function getDoc(ref: any) { return trackedGetDoc(ref, SYNC_CALLER) }
// eslint-disable-next-line @typescript-eslint/no-explicit-any -- TODO: add precise type
async function getDocs(q: any) { return trackedGetDocs(q, SYNC_CALLER) }
// eslint-disable-next-line @typescript-eslint/no-explicit-any -- TODO: add precise type
async function setDoc(ref: any, data: any, options?: any) {
    if (options) return trackedSetDoc(ref, data, options, SYNC_CALLER)
    return trackedSetDoc(ref, data, SYNC_CALLER)
}
const CHUNK_SIZE = 400000

let localRegistryCache: Record<string, RegistryCacheEntry> | null = null
// Point 2 of the dev.14 plan: how many cycles in a row each session failed to reach Firebase.
const sessionFailureStreaks = new Map<string, number>()
const isOffline = () => typeof navigator !== 'undefined' && navigator.onLine === false
let deferredChangedFiles: TelemetryFileDescriptor[] = []
let lastFullAutoScanCompletedAt = 0
const runtimeBootstrapCoordinator = createRuntimeBootstrapCoordinator()

const FULL_AUTO_SCAN_DEDUPE_MS = 5000
type LeaseGuard = () => boolean

function assertLeaseCurrent(isCurrent?: LeaseGuard) {
    if (isCurrent && !isCurrent()) throw new Error('cloud_owner_lease_stale')
}

interface SyncResult {
    status: 'created' | 'updated' | 'unchanged' | 'skipped' | 'error'
    fileName: string
    reason?: string
    error?: string
    sessionId?: string
    projectionDelta?: TrackBestProjectionDelta
    committedStatus?: 'created' | 'updated'
    /** PIP-444: stato cloud della sessione da conservare nel registro locale. */
    cloudState?: RegistryCloudState | null
}

function mapUnchangedScanResult(file: SyncScanResult['unchangedFiles'][number]): SyncResult {
    return {
        status: 'unchanged',
        fileName: file.fileName,
        sessionId: file.sessionId,
        reason: 'registry_cache_hit'
    }
}

function mapSkippedScanResult(file: SyncScanResult['skippedFiles'][number]): SyncResult {
    if (file.reason === 'read_error') {
        return {
            status: 'error',
            fileName: file.fileName,
            error: file.error || 'read_error'
        }
    }

    return {
        status: 'skipped',
        fileName: file.fileName,
        reason: file.reason
    }
}

function shouldPersistRegistry(result: SyncResult): boolean {
    return result.status === 'created'
        || result.status === 'updated'
        || result.status === 'unchanged'
}

// eslint-disable-next-line @typescript-eslint/no-explicit-any -- TODO: add precise type
function getTrackIdFromRaw(rawObj: any): string | null {
    return rawObj?.session_info?.track || rawObj?.track || null
}

function getSessionIdActivityDateKey(sessionId: string | null | undefined): string | null {
    if (!sessionId) return null
    const match = String(sessionId).match(/^(\d{4})_(\d{2})_(\d{2})T/)
    if (!match) return null
    return `${match[1]}-${match[2]}-${match[3]}`
}

function getSyncResultActivityDateKey(result: SyncResult): string | null {
    return getSessionIdActivityDateKey(result.sessionId) || getTelemetryActivityDateKey(result.projectionDelta?.dateStart)
}

/** Sessioni invariate degli ultimi 7 giorni: devono comparire nell'indice sessioni dell'owner. */
function selectRecentUnchangedSessionIds(results: SyncResult[]): string[] {
    const recentDateKeys = new Set(getRecentActivityDateKeys(7))
    return Array.from(new Set(
        results
            .filter((result) => result.status === 'unchanged' && !!result.sessionId)
            .filter((result) => {
                const dateKey = getSyncResultActivityDateKey(result)
                return !!dateKey && recentDateKeys.has(dateKey)
            })
            .map((result) => result.sessionId as string)
    ))
}

/**
 * PIP-444: usa la copia fresca di `users/{uid}` gia' letta dal ciclo (l'unica lettura),
 * niente seconda lettura. Senza documento tutte le candidate risultano mancanti.
 */
function findMissingRecentSessionIndexIds(
    candidateIds: string[],
    ownerSnapshot: OwnerDocumentSnapshot | null
): string[] {
    if (candidateIds.length === 0) return []
    if (!ownerSnapshot?.exists) return candidateIds

    const sessionIndexList = ownerSnapshot.data?.sessionIndex?.sessionsList
    const indexedIds = new Set(
        (Array.isArray(sessionIndexList) ? sessionIndexList : [])
            // eslint-disable-next-line @typescript-eslint/no-explicit-any -- TODO: add precise type
            .map((entry: any) => String(entry?.id || ''))
            .filter(Boolean)
    )
    return candidateIds.filter((sessionId) => !indexedIds.has(sessionId))
}

/**
 * PIP-444: dopo un ciclo andato a buon fine il mirror dei riepiloghi viene sostituito con
 * quello ricostruito dal piano committato e la copia condivisa di `users/{uid}` con il
 * documento appena scritto (revisione nuova compresa): la cache persistente lo salva
 * su disco con quella revisione. Il journal dev registra hit/stale/cold e le letture.
 */
function publishSyncMirror(params: {
    uid: string
    outcome: Awaited<ReturnType<typeof refreshSyncProjections>>
    ownerSnapshot: OwnerDocumentSnapshot | null
    ownerDocumentKnown: boolean
}) {
    const { uid, outcome, ownerSnapshot, ownerDocumentKnown } = params
    if (!outcome.mirrorCycle) return
    setSyncMirror(uid, outcome.mirror)
    recordFirebaseJournalEvent({
        kind: 'cache',
        cache: SYNC_MIRROR_CACHE_KEY,
        reason: outcome.mirrorCycle.state,
        docs: outcome.mirrorCycle.stats.mirrorHits,
        reads: outcome.mirrorCycle.stats.freshReads,
        writes: outcome.writes.length
    })
    const usersWrite = outcome.writes.find((write) => refPath(write.ref) === `users/${uid}`)
    if (usersWrite && ownerDocumentKnown) {
        rememberOwnerDocumentWrite(uid, ownerSnapshot?.data ?? null, usersWrite.data)
    }
    notifyOwnerCacheChanged(uid)
}

// eslint-disable-next-line @typescript-eslint/no-explicit-any -- TODO: add precise type
function getElectronApi(): any | null {
    if (typeof window === 'undefined') return null
    // eslint-disable-next-line @typescript-eslint/no-explicit-any -- TODO: add precise type
    return (window as any).electronAPI || null
}

export function useElectronSync() {
    const { currentUser, cloudSessionReady: canEnterApp } = useFirebaseAuth()
    const { resetAllTrackBests, clearTrackDerivedCaches } = useTelemetryData()
    const ownerDataMaintenance = useOwnerDataMaintenance()

    const isSyncing = ref(false)
    const syncProgress = ref(0)
    const syncResults = ref<SyncResult[]>([])
    const lastSyncTime = ref<Date | null>(null)
    const pendingNotification = ref<SyncResult[] | null>(null)
    const runtimeBootstrapState = ref(runtimeBootstrapCoordinator.getSnapshot())
    let activeCoordinatorKey: string | null = null
    const ownerOperations = createOwnerOperationTracker()

    const isElectron = computed(() => {
        if (typeof window === 'undefined') return false
        // eslint-disable-next-line @typescript-eslint/no-explicit-any -- TODO: add precise type
        return !!(window as any).electronAPI
    })

    const queueService = createSyncQueueService()

    async function getExistingSession(uid: string, sessionId: string) {
        const sessionRef = doc(db, `users/${uid}/sessions/${sessionId}`)
        const snap = await getDoc(sessionRef)
        return snap.exists() ? { id: sessionId, ...snap.data() } : null
    }

    async function loadRegistryCache(): Promise<Record<string, RegistryCacheEntry>> {
        if (localRegistryCache) return localRegistryCache
        try {
            const electronAPI = getElectronApi()
            if (electronAPI?.getRegistry) {
                localRegistryCache = await electronAPI.getRegistry() || {}
            } else {
                localRegistryCache = {}
            }
        } catch {
            localRegistryCache = {}
        }
        return localRegistryCache!
    }

    function canSkipViaRegistry(
        registry: Record<string, RegistryCacheEntry>,
        fileName: string,
        hashes: { fileHash: string; rawDataHash: string; summaryHash: string },
        uid: string
    ): boolean {
        const entry = registry[fileName]
        if (!entry) return false
        return entry.fileHash === hashes.fileHash
            && entry.uploadedBy === uid
            && Number(entry.bestRulesVersion || 0) >= BEST_RULES_VERSION
            && (!entry.rawDataHash || entry.rawDataHash === hashes.rawDataHash)
            && (!entry.summaryHash || entry.summaryHash === hashes.summaryHash)
    }

    function getUploadService(isCurrent?: LeaseGuard) {
        return createSessionUploadService({
            db,
            chunkSize: CHUNK_SIZE,
            getExistingSession,
            loadRegistryCache,
            canSkipViaRegistry,
            listExistingChunks: async (uid, sessionId) => {
                assertLeaseCurrent(isCurrent)
                const snapshot = await getDocs(collection(db, `users/${uid}/sessions/${sessionId}/rawChunks`))
                assertLeaseCurrent(isCurrent)
                return snapshot.docs.map((chunkDoc: any) => ({ id: chunkDoc.id, ref: chunkDoc.ref }))
            },
            assertActive: () => assertLeaseCurrent(isCurrent)
        })
    }

    function getScanService() {
        return createSyncScanService({
            electronAPI: getElectronApi(),
            loadRegistryCache,
            calculateContentHash
        })
    }

    async function persistRegistryEntry(
        uid: string,
        item: PendingSyncFile,
        result: SyncResult,
        isCurrent?: LeaseGuard
    ): Promise<boolean> {
        const electronAPI = getElectronApi()
        if (!electronAPI?.updateRegistry) return false
        const entry: Omit<RegistryCacheEntry, 'uploadedBy' | 'uploadedAt'> = {
            fileHash: item.fileHash,
            rawDataHash: item.rawDataHash,
            summaryHash: item.summaryHash,
            sessionId: result.sessionId || item.sessionId,
            mtime: item.file.mtime,
            size: item.file.size,
            bestRulesVersion: BEST_RULES_VERSION,
            // PIP-444: stato cloud della sessione (versione, hash, chunk): il prossimo
            // caricamento dello stesso file non rilegge sessions/{id} ne' i raw chunk.
            ...(result.cloudState ? { cloud: result.cloudState } : {})
        }
        assertLeaseCurrent(isCurrent)
        const canonicalEntry = await electronAPI.updateRegistry(item.fileName, entry)
        assertLeaseCurrent(isCurrent)
        if (canonicalEntry?.uploadedBy === uid) {
            if (localRegistryCache) localRegistryCache[item.fileName] = canonicalEntry
            return true
        } else {
            localRegistryCache = null
            return false
        }
    }

    async function processPendingFiles(
        uid: string,
        pendingFiles: PendingSyncFile[],
        isCurrent: LeaseGuard | undefined,
        mutationJournal: SyncMutationJournal
    ): Promise<{
        results: SyncResult[]
        changedCount: number
        dirtySessionIds: string[]
        dirtyTracks: string[]
        trackBestDeltas: TrackBestProjectionDelta[]
        userProjectionDeltas: UserProjectionDelta[]
        localStateChanged: boolean
    }> {
        if (pendingFiles.length === 0) {
            syncProgress.value = 100
            return {
                results: [],
                changedCount: 0,
                dirtySessionIds: [],
                dirtyTracks: [],
                trackBestDeltas: [],
                userProjectionDeltas: [],
                localStateChanged: false
            }
        }

        assertLeaseCurrent(isCurrent)
        const requestedFileNames = pendingFiles.map((file) => file.fileName)
        const reprocessResult = await runLocalMutationBoundary({
            journal: mutationJournal,
            run: () => ensureLocalTelemetrySummariesCanonical({
                fileNames: requestedFileNames
            }),
            didMutate: result => Number(result?.updated || 0) > 0
        })
        if (reprocessResult?.ok !== true) {
            throw new Error(reprocessResult?.error || 'local-reprocess-failed')
        }
        assertLeaseCurrent(isCurrent)

        const rescanned = await getScanService().scanPendingFiles({
            ownerId: uid,
            fileNames: requestedFileNames
        })
        assertLeaseCurrent(isCurrent)

        const preResults: SyncResult[] = [
            ...rescanned.unchangedFiles.map(mapUnchangedScanResult),
            ...rescanned.skippedFiles.map(mapSkippedScanResult)
        ]

        // PIP-790: what the scan covered and no longer finds pending leaves the queue first.
        queueService.forgetNotPending(
            new Set(rescanned.pendingFiles.map((file) => file.fileName || file.sessionId).filter(Boolean) as string[]),
            requestedFileNames?.length ? new Set(requestedFileNames) : null
        )
        queueService.enqueue(rescanned.pendingFiles)
        const totalToUpload = Math.max(1, queueService.size())
        let processed = 0
        let registryStateChanged = false
        const uploadService = getUploadService(isCurrent)

        const drainResult = await queueService.drain<SyncResult>(async (item) => {
            assertLeaseCurrent(isCurrent)
            syncProgress.value = Math.round((processed / totalToUpload) * 100)
            const result: SyncResult = await uploadService.uploadOrUpdateSession(
                item.rawObj,
                item.rawText,
                item.fileName,
                uid,
                { precomputedHash: item.fileHash }
            )
            const dirtyTrack = result.projectionDelta?.trackId || getTrackIdFromRaw(item.rawObj)
            mutationJournal.recordUploadMutation({
                status: result.status,
                committedStatus: result.committedStatus,
                sessionId: result.sessionId || item.sessionId,
                dirtyTrack,
                projectionDelta: result.projectionDelta
            })
            assertLeaseCurrent(isCurrent)
            if (shouldPersistRegistry(result)) {
                const persisted = await persistRegistryEntry(uid, item, result, isCurrent)
                if (persisted) mutationJournal.recordLocalMutation()
                registryStateChanged = persisted || registryStateChanged
            }
            processed++
            syncProgress.value = Math.round((processed / totalToUpload) * 100)

            return {
                result,
                didChange: result.status === 'created' || result.status === 'updated' || !!result.committedStatus,
                dirtySessionId: result.sessionId || item.sessionId,
                dirtyTrack
            }
        })

        const trackBestDeltas = drainResult.results
            .map((result) => result.projectionDelta)
            .filter((delta): delta is TrackBestProjectionDelta => !!delta)
        const userProjectionDeltas: UserProjectionDelta[] = drainResult.results
            .filter((result) => (
                result.status === 'created'
                || result.status === 'updated'
                || !!result.committedStatus
            ) && !!result.projectionDelta)
            .map((result) => ({
                ...result.projectionDelta!,
                status: (result.committedStatus || result.status) as 'created' | 'updated'
            }))

        syncProgress.value = 100
        return {
            results: [...preResults, ...drainResult.results],
            changedCount: drainResult.changedCount,
            dirtySessionIds: drainResult.dirtySessionIds,
            dirtyTracks: drainResult.dirtyTracks,
            trackBestDeltas,
            userProjectionDeltas,
            localStateChanged: Number(reprocessResult?.updated || 0) > 0 || registryStateChanged
        }
    }

    async function executeSyncTrigger(
        trigger: SyncTrigger,
        payload?: {
            files?: TelemetryFileDescriptor[]
            uid?: string
        },
        shouldCompleteMaintenanceAfterLocalSync = false,
        isCurrent?: LeaseGuard
    ): Promise<SyncResult[]> {
        if (!isElectron.value) {
            console.log('[SYNC] Not running in Electron, skipping sync trigger:', trigger)
            return []
        }

        const uid = payload?.uid || currentUser.value?.uid
        if (!uid) {
            console.log('[SYNC] No user logged in, skipping sync trigger:', trigger)
            return []
        }
        if (!canEnterApp.value) {
            console.log('[SYNC] Email not verified, skipping sync trigger:', trigger)
            return []
        }
        assertLeaseCurrent(isCurrent)

        if (
            (trigger === 'windowFocused' || trigger === 'initialFiles')
            && Date.now() - lastFullAutoScanCompletedAt < FULL_AUTO_SCAN_DEDUPE_MS
        ) {
            console.log('[SYNC] Full auto scan recently completed, skipping duplicate trigger:', trigger)
            return []
        }

        if (ownerDataMaintenance.blocksSync.value && trigger !== 'authReady' && trigger !== 'manualForceSync') {
            if (trigger === 'filesChanged' && payload?.files?.length) {
                deferredChangedFiles.push(...payload.files)
            }
            console.log('[SYNC] Data maintenance is running, deferring trigger:', trigger)
            return []
        }

        if (isSyncing.value) {
            if (trigger === 'filesChanged' && payload?.files?.length) {
                deferredChangedFiles.push(...payload.files)
            }
            console.log('[SYNC] Already syncing, skipping trigger:', trigger)
            return []
        }

        const action = resolveSyncTriggerAction(trigger)

        if (action.scanMode === 'none') {
            console.log('[SYNC] Lightweight trigger acknowledged without scan:', trigger)
            return []
        }

        const reasonPrefix = `sync_${trigger}`
        const scenarioId = startFirebaseScenario(`sync.${trigger}`, {
            trigger,
            pendingCount: payload?.files?.length ?? null,
            interactive: action.interactive
        })

        isSyncing.value = true
        syncProgress.value = 0
        syncResults.value = []
        queueService.setStatus('idle')

        const allResults: SyncResult[] = []
        let changedCount = 0
        let needsTrackBestsRebuild = false
        let trackBestDeltas: TrackBestProjectionDelta[] = []
        let userProjectionDeltas: UserProjectionDelta[] = []
        let localStateChanged = false
        const mutationJournal = createSyncMutationJournal()
        const commitProjectionWrites = async (writes: ProjectionWrite[]) => {
            assertLeaseCurrent(isCurrent)
            if (!writes.length) return
            // Never split the index from the projections that consume its delta.
            if (writes.length > 500) throw new Error('projection_batch_exceeds_500_documents')
            const batch = trackedWriteBatch(db, SYNC_CALLER)
            for (const write of writes) batch.set(write.ref, write.data, write.options)
            await batch.commit()
            assertLeaseCurrent(isCurrent)
        }

        try {
            if (trigger === 'filesChanged') {
                localRegistryCache = null
            }

            queueService.setStatus('scanning')
            const scanResult = await getScanService().scanPendingFiles({
                ownerId: uid,
                fileNames: action.scanMode === 'changed'
                    ? (payload?.files || []).map(file => String(file?.name || ''))
                    : undefined
            })
            assertLeaseCurrent(isCurrent)

            if (trigger === 'authReady' || trigger === 'initialFiles' || trigger === 'windowFocused') {
                lastFullAutoScanCompletedAt = Date.now()
            }

            allResults.push(
                ...scanResult.unchangedFiles.map(mapUnchangedScanResult),
                ...scanResult.skippedFiles.map(mapSkippedScanResult)
            )

            if (action.processPending) {
                const pendingOutcome = await processPendingFiles(
                    uid,
                    scanResult.pendingFiles,
                    isCurrent,
                    mutationJournal
                )
                allResults.push(...pendingOutcome.results)
                changedCount += pendingOutcome.changedCount
                trackBestDeltas = [...trackBestDeltas, ...pendingOutcome.trackBestDeltas]
                userProjectionDeltas = [...userProjectionDeltas, ...pendingOutcome.userProjectionDeltas]
                localStateChanged = localStateChanged || pendingOutcome.localStateChanged
            }

            // PIP-444: `users/{uid}` letto fresco UNA volta per ciclo (l'unica lettura del
            // percorso caldo): serve sia al controllo dell'indice sessioni recenti sia, come
            // revisione e contenuto, al piano delle proiezioni letto dal mirror locale.
            const recentCandidateIds = selectRecentUnchangedSessionIds(allResults)
            const hasProjectionWork = changedCount > 0 || trackBestDeltas.length > 0 || userProjectionDeltas.length > 0
            let ownerSnapshot: OwnerDocumentSnapshot | null = null
            if (recentCandidateIds.length > 0 || hasProjectionWork) {
                assertLeaseCurrent(isCurrent)
                // A no-op boot scan shares the revision just read by provisioning.
                // A write cycle still checks a fresh server revision before its mirror.
                ownerSnapshot = await loadOwnerDocument(uid, { fresh: hasProjectionWork, caller: SYNC_CALLER })
                assertLeaseCurrent(isCurrent)
            }
            const missingRecentIndexedIds = findMissingRecentSessionIndexIds(recentCandidateIds, ownerSnapshot)
            if (missingRecentIndexedIds.length > 0) {
                changedCount += 1
                userProjectionDeltas = []
                console.warn(`[SYNC] SessionIndex stale: ${missingRecentIndexedIds.length} recent uploaded sessions missing, forcing user projection rebuild`)
            }

            queueService.setStatus('reconciling')
            const guardedSetDoc = async (ref: any, data: any, options?: any) => {
                assertLeaseCurrent(isCurrent)
                const result = await setDoc(ref, data, options)
                assertLeaseCurrent(isCurrent)
                return result
            }
            assertLeaseCurrent(isCurrent)
            const projectionOutcome = await refreshSyncProjections({
                db,
                uid,
                changedCount,
                loadFullHistory: async (owner) => (await import('~/services/sync/ownerDataRepairService')).loadOwnerSessions(owner),
                clearTrackDerivedCaches,
                resetAllTrackBests,
                getDocFn: getDoc,
                setDocFn: guardedSetDoc,
                commitWrites: commitProjectionWrites,
                bestRulesVersion: BEST_RULES_VERSION,
                reason: `${reasonPrefix}_projection_refresh`,
                rebuildTrackBests: needsTrackBestsRebuild,
                trackBestDeltas,
                userProjectionDeltas,
                mirror: {
                    entry: getSyncMirror(uid),
                    ownerDocument: ownerSnapshot
                        ? { exists: ownerSnapshot.exists, data: ownerSnapshot.data, revision: ownerSnapshot.revision }
                        : null
                }
            })
            assertLeaseCurrent(isCurrent)

            if (shouldCompleteMaintenanceAfterLocalSync) {
                queueService.setStatus('maintaining')
                assertLeaseCurrent(isCurrent)
                await ownerDataMaintenance.completeAfterLocalSync(uid, {
                    assertActive: () => assertLeaseCurrent(isCurrent)
                })
                assertLeaseCurrent(isCurrent)
                invalidateTelemetryCaches({ uid, scope: 'sync' })
            }

            syncResults.value = allResults
            lastSyncTime.value = new Date()

            if (changedCount > 0 || localStateChanged) {
                invalidateTelemetryCaches({ uid, scope: 'sync' })
            }

            // PIP-444: il mirror si pubblica DOPO le invalidazioni (che non lo toccano) e la
            // copia condivisa di users/{uid} torna allineata al documento appena scritto,
            // salvo quando la manutenzione ha scritto campi che qui non si conoscono.
            publishSyncMirror({
                uid,
                outcome: projectionOutcome,
                ownerSnapshot,
                ownerDocumentKnown: !shouldCompleteMaintenanceAfterLocalSync
            })

            const created = allResults.filter((r) => r.status === 'created').length
            const updated = allResults.filter((r) => r.status === 'updated').length
            const unchanged = allResults.filter((r) => r.status === 'unchanged').length
            const skipped = allResults.filter((r) => r.status === 'skipped').length
            const errors = allResults.filter((r) => r.status === 'error').length
            console.log(`[SYNC] Trigger ${trigger} complete: ${created} created, ${updated} updated, ${unchanged} unchanged, ${skipped} skipped, ${errors} errors`)
            const outcome = syncOutcomeCounts(allResults, sessionFailureStreaks, isOffline())
            // Cycles with nothing sent and nothing failed stay out: the diary keeps 20 lines an hour per event.
            if (outcome.uploaded + outcome.errors > 0) noteFeatureUse({ event: 'sync.sessions', ...outcome })

            return allResults
        // eslint-disable-next-line @typescript-eslint/no-explicit-any -- TODO: add precise type
        } catch (error: any) {
            queueService.setStatus('error')
            console.error(`[SYNC] Trigger ${trigger} failed:`, error)
            // PIP-444: un ciclo fallito (commit del piano, lease, rete) rende il mirror
            // inaffidabile: il ciclo seguente rilegge i riepiloghi dal cloud.
            invalidateSyncMirror(uid)
            try {
                await recoverPartialSyncMutations({
                    snapshot: mutationJournal.snapshot(),
                    isCurrent: () => !isCurrent || isCurrent(),
                    invalidate: () => {
                        localRegistryCache = null
                        invalidateTelemetryCaches({ uid, scope: 'sync' })
                    },
                    reconcileCloud: async (partial) => {
                        await refreshSyncProjections({
                            db,
                            uid,
                            changedCount: partial.cloudChangedCount,
                            loadFullHistory: async (owner) => (await import('~/services/sync/ownerDataRepairService')).loadOwnerSessions(owner),
                            clearTrackDerivedCaches,
                            resetAllTrackBests,
                            getDocFn: getDoc,
                            setDocFn: setDoc,
                            commitWrites: commitProjectionWrites,
                            bestRulesVersion: BEST_RULES_VERSION,
                            reason: `${reasonPrefix}_partial_recovery`,
                            rebuildTrackBests: false,
                            // A prior interrupted cycle may have advanced individual
                            // projections. Recover from authoritative full history.
                            trackBestDeltas: [],
                            userProjectionDeltas: []
                        })
                    }
                })
            } catch (recoveryError) {
                console.warn(`[SYNC] Partial mutation recovery failed for ${trigger}:`, recoveryError)
            }
            const result = [{ status: 'error' as const, fileName: trigger, error: error?.message || 'sync_trigger_failed' }]
            noteFeatureUse({ event: 'sync.sessions', ...syncOutcomeCounts([], sessionFailureStreaks, isOffline()), cycleFailed: 1, failCode: syncFailureCode(error) })
            syncResults.value = result
            return result
        } finally {
            queueService.setStatus('idle')
            syncProgress.value = 100
            isSyncing.value = false
            endFirebaseScenario(scenarioId)

            if ((!isCurrent || isCurrent()) && deferredChangedFiles.length > 0) {
                const files = deferredChangedFiles
                deferredChangedFiles = []
                const followUp = new Promise<void>((resolve) => {
                    window.setTimeout(async () => {
                        try {
                            if (isCurrent && !isCurrent()) return
                            const results = await executeTrigger('filesChanged', { files, uid }, isCurrent)
                            notifyIfChanged(results)
                        } catch (error) {
                            if (!isCurrent || isCurrent()) {
                                console.warn('[SYNC] Deferred filesChanged failed:', error)
                            }
                        } finally {
                            resolve()
                        }
                    }, 0)
                })
                void ownerOperations.track(followUp)
            }
        }
    }

    async function executeRuntimeBootstrap(
        payload?: { uid?: string; backgroundRetry?: boolean },
        isCurrent?: LeaseGuard
    ): Promise<SyncResult[]> {
        const backgroundRetry = payload?.backgroundRetry === true
        const electronAPI = getElectronApi()
        const context = await buildRendererBootstrapContext({
            electronAPI,
            uid: payload?.uid,
            canEnterApp: canEnterApp.value,
            isOnline: typeof navigator === 'undefined' || navigator.onLine !== false,
            targetMigrationVersion: OWNER_DATA_MIGRATION_VERSION,
            targetBestRulesVersion: BEST_RULES_VERSION,
            compatibilityStorage: typeof window === 'undefined' ? null : window.localStorage
        })
        assertLeaseCurrent(isCurrent)
        activeCoordinatorKey = context.coordinatorKey
        const result = await runtimeBootstrapCoordinator.run(context, {
            checkUpdate: async () => resolveRendererUpdateResult(
                await electronAPI?.getSuiteVersion?.()
            ),
            migrate: async (publishProgress) => {
                assertLeaseCurrent(isCurrent)
                queueService.setStatus('maintaining')
                const report = await ownerDataMaintenance.runGate(payload!.uid!, {
                    electronAPI,
                    presentationMode: backgroundRetry ? 'background' : 'foreground',
                    assertActive: () => assertLeaseCurrent(isCurrent),
                    onProgress: (progress) => {
                        if (backgroundRetry) return
                        void publishProgress({
                            phase: progress.phase === 'final_audit'
                                ? 'final_verification'
                                : progress.phase,
                            progress: progress.progress,
                            status: progress.status,
                            code: progress.error || null,
                            resumedFrom: progress.resumedFrom || null
                        })
                    }
                })
                assertLeaseCurrent(isCurrent)
                cacheRendererMaintenanceCompatibility({
                    storage: typeof window === 'undefined' ? null : window.localStorage,
                    uid: payload!.uid!,
                    report,
                    targetMigrationVersion: OWNER_DATA_MIGRATION_VERSION,
                    targetBestRulesVersion: BEST_RULES_VERSION
                })
                return resolveMaintenanceMigrationResult(report as OwnerDataMaintenanceReport)
            },
            sync: async () => {
                assertLeaseCurrent(isCurrent)
                const results = await executeSyncTrigger('authReady', payload, false, isCurrent)
                if (results.some((item) => item.status === 'error')) {
                    throw new Error('sync_results_contain_errors')
                }
                return results
            },
            onEvent: async (event) => {
                if (isCurrent && !isCurrent()) return
                if (shouldPublishRuntimeBootstrapSnapshot(backgroundRetry)) {
                    runtimeBootstrapState.value = runtimeBootstrapCoordinator.getSnapshot()
                }
                await recordRendererBootstrapEvent(electronAPI, event)
            }
        })

        assertLeaseCurrent(isCurrent)
        runtimeBootstrapState.value = result
        return Array.isArray(result.syncResult) ? result.syncResult : []
    }

    async function executeTrigger(
        trigger: SyncTrigger,
        payload?: { files?: TelemetryFileDescriptor[]; uid?: string; backgroundRetry?: boolean },
        isCurrent?: LeaseGuard
    ): Promise<SyncResult[]> {
        assertLeaseCurrent(isCurrent)
        if (trigger === 'authReady') return executeRuntimeBootstrap(payload, isCurrent)
        if (!canRunBootstrapSync(runtimeBootstrapState.value)) {
            if (trigger === 'filesChanged' && payload?.files?.length) {
                deferredChangedFiles.push(...payload.files)
            }
            console.log('[SYNC] Runtime bootstrap cloud capability pending, deferring trigger:', trigger)
            return []
        }
        return executeSyncTrigger(trigger, payload, false, isCurrent)
    }

    async function syncTelemetryFiles(specificFiles?: TelemetryFileDescriptor[]): Promise<SyncResult[]> {
        const electronAPI = getElectronApi()
        const response = await requestRuntimeWindowManualSync(electronAPI)
        if (response) {
            return [{
                status: 'skipped',
                fileName: specificFiles?.length ? 'filesChanged' : 'manualForceSync',
                reason: `primary_owner_${response.status}`
            }]
        }
        return []
    }

    function notifyIfChanged(results: SyncResult[]) {
        const synced = results.filter((r) => r.status === 'created' || r.status === 'updated')
        if (synced.length > 0) {
            console.log(`[SYNC] Auto-sync completed: ${synced.length} files synced to Firebase`)
            pendingNotification.value = results
            // PIP-619: nuove sessioni -> riepilogo Statistiche dai file locali (una scrittura solo se cambia).
            const uid = currentUser.value?.uid
            if (uid) {
                void refreshOwnStats({ uid, electronAPI: getElectronApi() })
                    .then(result => { if (result?.written) console.log('[STATS] summary written', Object.keys(result.summary?.counted ?? {}).length) })
                    .catch(error => console.warn('[STATS] summary refresh failed', error))
            }
        }
    }

    function setupAutoSync(options: {
        lease: CloudOwnerLease
        isLeaseCurrent: (lease: CloudOwnerLease) => boolean
    }): () => void {
        if (!isElectron.value) return () => {}

        const electronAPI = getElectronApi()
        if (!electronAPI || !isRuntimeWindowOwner(electronAPI)) return () => {}

        const isCurrent = () => options.isLeaseCurrent(options.lease)

        const disposeController = setupAutoSyncController({
            isElectron: isElectron.value,
            electronAPI,
            lease: options.lease,
            isLeaseCurrent: options.isLeaseCurrent,
            handleTrigger: async (trigger, payload) => {
                const results = await ownerOperations.track(executeTrigger(trigger, payload, isCurrent))
                notifyIfChanged(results)
                if (trigger === 'filesChanged' && results.some((item) => item.status === 'error')) {
                    throw new Error('files_changed_sync_failed')
                }
                if (
                    trigger === 'authReady'
                    && (runtimeBootstrapState.value.phase !== 'ready' || results.some((item) => item.status === 'error'))
                ) {
                    throw new Error(`auth_ready_${runtimeBootstrapState.value.phase}`)
                }
            },
            onInitialRegistry: (data) => {
                localRegistryCache = data?.registry && typeof data.registry === 'object'
                    ? data.registry as Record<string, RegistryCacheEntry>
                    : {}
                console.log(`[SYNC] Initial files: ${Array.isArray(data?.files) ? data.files.length : 0}`)
            }
        })

        console.log(`[SYNC] Primary cloud owner setup complete generation=${options.lease.generation}`)
        return () => {
            disposeController()
            if (activeCoordinatorKey) runtimeBootstrapCoordinator.invalidate(activeCoordinatorKey)
            queueService.clear()
            deferredChangedFiles = []
        }
    }

    async function waitForOwnerIdle() {
        await ownerOperations.drain()
    }

    return {
        isElectron,
        isSyncing,
        syncProgress,
        syncResults,
        lastSyncTime,
        pendingNotification,
        runtimeBootstrapState,
        dataMaintenance: ownerDataMaintenance,
        syncTelemetryFiles,
        setupAutoSync,
        waitForOwnerIdle
    }
}
