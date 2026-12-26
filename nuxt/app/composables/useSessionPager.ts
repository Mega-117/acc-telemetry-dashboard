import { simulatorById } from '~/simulators/registry'
import type { IracingSession, LocalGameBridge } from '~/services/telemetry/lapSources'
import type { SimulatorModule } from '~/simulators/contracts'
import { computed, ref } from 'vue'
import { sessionGame, sessionFilterType, sessionCarCategory } from '~/services/telemetry/gameIdentity'
import {
    collection,
    doc,
    limit,
    orderBy,
    query,
    startAfter,
    where,
    type DocumentData,
    type QueryConstraint,
    type QueryDocumentSnapshot
} from 'firebase/firestore'
import { trackedGetCountFromServer, trackedGetDoc, trackedGetDocs } from './useFirebaseTracker'
import { checkFirebaseCacheFreshness } from '~/services/monitoring/firebaseOpsJournal'
import { ownerDataCacheTtlFor } from '~/services/cache/cachePolicy'
import { useFirebaseAuth } from './useFirebaseAuth'
import { db } from '~/config/firebase'
import { formatCarName, formatTrackName, type CarCategory } from '~/utils/telemetryFormat'
import type { SessionDocument } from '~/types/telemetry'
import { loadLocalTelemetrySessions } from '~/repositories/telemetryLocalRepository'
// PIP-442: `users/{uid}` e' letto una volta per avvio e condiviso con gli altri chiamanti.
import { loadOwnerDocument } from '~/repositories/ownerDocumentRepository'
import {
    buildLogicalSessionKey,
    dedupeCloudSessions,
    mergePendingLocal,
    mergeLocalFirst
} from '~/services/telemetry/telemetryMergeService'
import {
    clearSessionListProjectionCache,
    loadSessionListProjection
} from '~/services/sync/sessionListProjectionService'

const CALLER = 'SessionPager'
const DEFAULT_PAGE_SIZE = 25
const CLOUD_IDENTITY_CACHE_TTL_MS = 3000

type SessionSyncState = 'synced' | 'pending_sync' | 'local_only' | 'sync_failed'

export type SessionPagerFilters = {
    gameId?: string | null
    sessionTypes?: number[]
    fromDateIso?: string | null
    toDateIso?: string | null
    track?: string | null
    car?: string | null
    carCategory?: CarCategory | null
    hideEmpty?: boolean
}

type PageLoadOptions = {
    page?: number
    pageSize?: number
    reset?: boolean
    filters?: SessionPagerFilters
}

type PageCacheEntry = {
    cachedAt: number
    sessions: SessionDocument[]
    state: Pick<PagerState, 'currentPage' | 'hasNext' | 'hasPrev' | 'totalItems' | 'diagnostics'>
}

type PagerState = {
    currentPage: number
    pageSize: number
    hasNext: boolean
    hasPrev: boolean
    totalItems: number | null
    loading: boolean
    diagnostics: {
        source: 'cloud_page' | 'mixed' | 'local_offline' | 'session_list_projection' | 'session_index'
        cloudCount: number
        localCount: number
        localOverlayCount: number
        pendingLocalCount: number
    }
}

let pageRequestRevision = 0
const globalSessions = ref<SessionDocument[]>([])
/** PIP-793 (Sol 13/12): every track and car of the imported iRacing sessions, for the filters (not only the page's). */
export const iracingFacets = ref<{ tracks: string[], cars: string[] }>({ tracks: [], cars: [] })
const globalState = ref<PagerState>({
    currentPage: 1,
    pageSize: DEFAULT_PAGE_SIZE,
    hasNext: false,
    hasPrev: false,
    totalItems: null,
    loading: false,
    diagnostics: {
        source: 'cloud_page',
        cloudCount: 0,
        localCount: 0,
        localOverlayCount: 0,
        pendingLocalCount: 0
    }
})
const globalError = ref<string | null>(null)
const globalOnline = ref(true)
const globalFilters = ref<SessionPagerFilters>({})
const globalTargetUser = ref<string | null>(null)
const globalCursorMap: Map<number, QueryDocumentSnapshot<DocumentData> | null> = new Map([[1, null]])
const globalPageCache = ref<Record<number, PageCacheEntry>>({})
const globalInitialized = ref(false)
const globalCloudIdentityCache = new Map<string, {
    cachedAt: number
    ids: Set<string>
    logicalKeys: Set<string>
}>()

// eslint-disable-next-line @typescript-eslint/no-explicit-any -- TODO: add precise type
async function getDocTracked(ref: any) { return trackedGetDoc(ref, CALLER) }
// eslint-disable-next-line @typescript-eslint/no-explicit-any -- TODO: add precise type
async function getDocsTracked(q: any) { return trackedGetDocs(q, CALLER) }
// eslint-disable-next-line @typescript-eslint/no-explicit-any -- TODO: add precise type
async function getCountTracked(q: any) { return trackedGetCountFromServer(q, CALLER) }

function normalizeIso(input?: string | null): string | null {
    if (!input) return null
    const date = new Date(input)
    if (Number.isNaN(date.getTime())) return null
    return date.toISOString()
}

function sameFilters(a: SessionPagerFilters, b: SessionPagerFilters): boolean {
    return JSON.stringify(a || {}) === JSON.stringify(b || {})
}

function sessionMs(session: SessionDocument): number {
    const date = session.meta?.date_start || ''
    const parsed = Date.parse(date)
    return Number.isFinite(parsed) ? parsed : 0
}

function normalizeFilterToken(input?: string | null): string {
    return String(input || '')
        .trim()
        .toLowerCase()
        .replace(/&/g, 'and')
        .replace(/[^a-z0-9]+/g, '_')
        .replace(/^_+|_+$/g, '')
}

function matchesToken(filterValue: string | null | undefined, candidates: Array<string | null | undefined>): boolean {
    const normalizedFilter = normalizeFilterToken(filterValue)
    if (!normalizedFilter) return true
    return candidates.some((candidate) => normalizeFilterToken(candidate) === normalizedFilter)
}

function matchesClientFilters(session: SessionDocument, filters: SessionPagerFilters): boolean {
    if (filters.gameId && sessionGame(session) !== filters.gameId) return false
    const types = (filters.sessionTypes || []).filter((t) => Number.isFinite(t))
    const type = sessionFilterType(session)
    if (types.length > 0 && (type === null || !types.includes(type))) return false

    const fromMs = normalizeIso(filters.fromDateIso) ? Date.parse(normalizeIso(filters.fromDateIso) as string) : null
    const toMs = normalizeIso(filters.toDateIso) ? Date.parse(normalizeIso(filters.toDateIso) as string) : null
    const ms = sessionMs(session)
    if (fromMs !== null && ms < fromMs) return false
    if (toMs !== null && ms > toMs) return false

    if (filters.hideEmpty && Number(session.summary?.laps || 0) === 0) return false

    if (filters.carCategory && sessionCarCategory(session) !== filters.carCategory) {
        return false
    }

    if (!matchesToken(filters.track, [
        session.meta?.track,
        formatTrackName(session.meta?.track || '')
    ])) {
        return false
    }

    if (!matchesToken(filters.car, [
        session.meta?.car,
        formatCarName(session.meta?.car || '')
    ])) {
        return false
    }

    return true
}

function applyClientFilters(list: SessionDocument[], filters: SessionPagerFilters): SessionDocument[] {
    return list.filter((session) => matchesClientFilters(session, filters))
}

export function buildMergedSessionPage(
    localSessions: SessionDocument[],
    cloudSessions: SessionDocument[],
    requestedPage: number,
    pageSize: number
): {
    mergedAll: SessionDocument[]
    pageSlice: SessionDocument[]
    safePage: number
    total: number
} {
    const mergedAll = mergeLocalFirst(localSessions, dedupeCloudSessions(cloudSessions))
    const total = mergedAll.length
    const safePage = Math.min(Math.max(1, requestedPage), Math.max(1, Math.ceil(total / pageSize)))
    const start = (safePage - 1) * pageSize
    return {
        mergedAll,
        pageSlice: mergedAll.slice(start, start + pageSize),
        safePage,
        total
    }
}

function normalizeCloudDoc(docSnap: QueryDocumentSnapshot<DocumentData>): SessionDocument {
    const data = docSnap.data()
    return {
        sessionId: docSnap.id,
        fileHash: data.fileHash || '',
        fileName: data.fileName || '',
        uploadedAt: data.uploadedAt || null,
        meta: data.meta || {},
        summary: data.summary || {},
        rawChunkCount: data.rawChunkCount || 0,
        rawSizeBytes: data.rawSizeBytes || 0,
        source: 'cloud',
        syncState: 'synced'
    } as SessionDocument
}

async function getLocalSessionsForUser(currentUid: string): Promise<SessionDocument[]> {
    // eslint-disable-next-line @typescript-eslint/no-explicit-any -- TODO: add precise type
    const electronAPI = (window as any).electronAPI
    return loadLocalTelemetrySessions({
        electronAPI,
        ownerId: currentUid,
        isOnline: globalOnline.value
    })
}

function ensureInit() {
    if (globalInitialized.value) return
    globalInitialized.value = true
    if (typeof window !== 'undefined') {
        globalOnline.value = navigator.onLine
        window.addEventListener('online', () => { globalOnline.value = true })
        window.addEventListener('offline', () => { globalOnline.value = false })
    }
}

function resetPager(pageSize: number, filters: SessionPagerFilters, targetUserId: string) {
    // PIP-823: the rows of one pilot never stay on screen under the name of another, not even when the new list fails.
    if (globalTargetUser.value !== targetUserId) globalSessions.value = []
    globalState.value.currentPage = 1
    globalState.value.pageSize = pageSize
    globalState.value.hasNext = false
    globalState.value.hasPrev = false
    globalState.value.totalItems = null
    globalFilters.value = filters
    globalTargetUser.value = targetUserId
    globalCursorMap.clear()
    globalCursorMap.set(1, null)
    globalPageCache.value = {}
}

function writePageCache(page: number, sessions: SessionDocument[]) {
    globalPageCache.value = {
        ...globalPageCache.value,
        [page]: {
            cachedAt: Date.now(),
            sessions,
            state: {
                currentPage: globalState.value.currentPage,
                hasNext: globalState.value.hasNext,
                hasPrev: globalState.value.hasPrev,
                totalItems: globalState.value.totalItems,
                diagnostics: { ...globalState.value.diagnostics }
            }
        }
    }
}

function readFreshPageCache(page: number, targetUserId: string): PageCacheEntry | null {
    const cached = globalPageCache.value[page]
    if (!cached) return null
    // PIP-442: pagine dell'owner corrente senza scadenza; di un altro pilota (coach) 15 minuti.
    if (!checkFirebaseCacheFreshness('sessionPager.page', cached.cachedAt, ownerDataCacheTtlFor(targetUserId))) return null
    return cached
}

export function clearSessionPagerCache(uid?: string) {
    if (!uid || globalTargetUser.value === uid) {
        globalCursorMap.clear()
        globalCursorMap.set(1, null)
        globalPageCache.value = {}
    }

    if (uid) {
        globalCloudIdentityCache.delete(uid)
        clearSessionListProjectionCache(uid)
        return
    }

    globalCloudIdentityCache.clear()
    clearSessionListProjectionCache()
}

function pageFromAllSessions(
    allSessions: SessionDocument[],
    requestedPage: number,
    pageSize: number
): { pageSessions: SessionDocument[]; currentPage: number; hasPrev: boolean; hasNext: boolean; totalItems: number } {
    const totalItems = allSessions.length
    const currentPage = Math.min(Math.max(1, requestedPage), Math.max(1, Math.ceil(totalItems / pageSize)))
    const start = (currentPage - 1) * pageSize
    return {
        pageSessions: allSessions.slice(start, start + pageSize),
        currentPage,
        hasPrev: currentPage > 1,
        hasNext: start + pageSize < totalItems,
        totalItems
    }
}

function identitiesFromSessions(sessions: SessionDocument[]): { ids: Set<string>; logicalKeys: Set<string> } {
    return {
        ids: new Set(sessions.map((session) => session.sessionId).filter(Boolean)),
        logicalKeys: new Set(sessions.map((session) => buildLogicalSessionKey(session.meta || {})).filter(Boolean))
    }
}

// eslint-disable-next-line @typescript-eslint/no-explicit-any -- TODO: add precise type
function sessionFromIndexEntry(entry: any): SessionDocument {
    return {
        sessionId: entry.id,
        fileHash: '',
        fileName: '',
        uploadedAt: null,
        meta: {
            gameId: entry.gameId ?? 'acc',
            sourceSessionId: entry.sourceSessionId,
            trackVariant: entry.trackVariant ?? null,
            sessionKind: entry.sessionKind,
            track: entry.track,
            car: entry.car,
            date_start: entry.date,
            date_end: null,
            session_type: entry.type,
            driver: null
        },
        summary: {
            laps: entry.laps || 0,
            lapsValid: entry.lapsValid || 0,
            bestLap: entry.bestLap || null,
            avgCleanLap: null,
            totalTime: entry.totalTime || 0,
            stintCount: entry.stintCount || 0,
            best_qualy_ms: entry.bestQualyMs || null,
            best_session_race_ms: entry.bestSessionRaceMs || null,
            best_race_ms: entry.bestRaceMs || null,
            best_rules_version: entry.bestRulesVersion || 0
        },
        rawChunkCount: 0,
        rawSizeBytes: 0,
        source: 'cloud',
        syncState: 'synced'
    } as SessionDocument
}

async function loadCompleteSessionIndex(targetUserId: string): Promise<SessionDocument[] | null> {
    const snap = await loadOwnerDocument(targetUserId, { caller: CALLER })
    if (!snap.exists) return null
    const data = snap.data || {}
    const sessionIndex = data.sessionIndex || {}
    const list = Array.isArray(sessionIndex.sessionsList) ? sessionIndex.sessionsList : []
    const totalSessions = Number(sessionIndex.totalSessions ?? list.length)
    if (totalSessions > list.length) return null
    return list.map(sessionFromIndexEntry)
}

export async function loadLightweightSessionSource(targetUserId: string): Promise<{
    sessions: SessionDocument[]
    source: 'session_list_projection' | 'session_index'
} | null> {
    const projectionSessions = await loadSessionListProjection({
        db,
        uid: targetUserId,
        getDocFn: getDocTracked,
        docFn: doc
    })
    if (projectionSessions) {
        return { sessions: projectionSessions, source: 'session_list_projection' }
    }

    const indexSessions = await loadCompleteSessionIndex(targetUserId)
    if (indexSessions) {
        return { sessions: indexSessions, source: 'session_index' }
    }

    return null
}

async function resolveTotals(targetUserId: string, filters: SessionPagerFilters): Promise<number | null> {
    try {
        if (!filters.gameId && !filters.track && !filters.car && !filters.carCategory && !filters.sessionTypes?.length) {
            const sessionsRef = collection(db, `users/${targetUserId}/sessions`)
            const constraints: QueryConstraint[] = []
            const types = (filters.sessionTypes || []).filter((t) => Number.isFinite(t))

            if (types.length === 1) {
                constraints.push(where('meta.session_type', '==', types[0]!))
            } else if (types.length > 1 && types.length <= 10) {
                constraints.push(where('meta.session_type', 'in', types))
            }

            const fromIso = normalizeIso(filters.fromDateIso)
            const toIso = normalizeIso(filters.toDateIso)
            if (fromIso) constraints.push(where('meta.date_start', '>=', fromIso))
            if (toIso) constraints.push(where('meta.date_start', '<=', toIso))
            if (filters.hideEmpty) constraints.push(where('summary.laps', '>', 0))

            if (constraints.length > 0) {
                try {
                    const countSnap = await getCountTracked(query(sessionsRef, ...constraints))
                    return Number(countSnap.data().count || 0)
                } catch {
                    // Fall back to sessionIndex-derived count below when a composite index is missing.
                }
            }
        }

        const snap = await loadOwnerDocument(targetUserId, { caller: CALLER })
        if (!snap.exists) return null
        const data = snap.data || {}
        const stats = data.stats || {}
        const sessionIndex = data.sessionIndex || {}

        const hasServerFilters = (filters.sessionTypes?.length || 0) > 0
            || !!filters.fromDateIso
            || !!filters.toDateIso
            || !!filters.gameId
            || !!filters.track
            || !!filters.car
            || !!filters.carCategory
            || !!filters.hideEmpty
        if (!hasServerFilters) {
            return Number(stats.totalSessions ?? sessionIndex.totalSessions ?? null) || null
        }

        const list = Array.isArray(sessionIndex.sessionsList) ? sessionIndex.sessionsList : []
        const totalSessions = Number(sessionIndex.totalSessions ?? list.length)
        const listIsComplete = totalSessions <= list.length
        if (!listIsComplete) return null

        // eslint-disable-next-line @typescript-eslint/no-explicit-any -- TODO: add precise type
        const pseudoSessions: SessionDocument[] = list.map((entry: any) => ({
            sessionId: entry.id,
            fileHash: '',
            fileName: '',
            uploadedAt: null,
            meta: {
                gameId: entry.gameId ?? 'acc',
                sessionKind: entry.sessionKind,
                track: entry.track,
                car: entry.car,
                date_start: entry.date,
                date_end: null,
                session_type: entry.type,
                driver: null
            },
            summary: {
                laps: entry.laps || 0,
                lapsValid: entry.lapsValid || 0,
                bestLap: entry.bestLap || null,
                avgCleanLap: null,
                totalTime: entry.totalTime || 0,
                stintCount: entry.stintCount || 0
            },
            rawChunkCount: 0,
            rawSizeBytes: 0
        } as SessionDocument))

        return applyClientFilters(pseudoSessions, filters).length
    } catch {
        return null
    }
}

async function resolveCloudTotalsOnly(targetUserId: string, filters: SessionPagerFilters): Promise<number | null> {
    try {
        if (filters.gameId || filters.track || filters.car || filters.carCategory || filters.sessionTypes?.length) return null

        const sessionsRef = collection(db, `users/${targetUserId}/sessions`)
        const constraints: QueryConstraint[] = []
        const types = (filters.sessionTypes || []).filter((t) => Number.isFinite(t))

        if (types.length === 1) {
            constraints.push(where('meta.session_type', '==', types[0]!))
        } else if (types.length > 1 && types.length <= 10) {
            constraints.push(where('meta.session_type', 'in', types))
        }

        const fromIso = normalizeIso(filters.fromDateIso)
        const toIso = normalizeIso(filters.toDateIso)
        if (fromIso) constraints.push(where('meta.date_start', '>=', fromIso))
        if (toIso) constraints.push(where('meta.date_start', '<=', toIso))
        if (filters.hideEmpty) constraints.push(where('summary.laps', '>', 0))

        const countSnap = await getCountTracked(query(sessionsRef, ...constraints))
        return Number(countSnap.data().count || 0)
    } catch {
        return null
    }
}

async function queryCloudPage(
    targetUserId: string,
    pageSize: number,
    startCursor: QueryDocumentSnapshot<DocumentData> | null,
    filters: SessionPagerFilters
): Promise<{ sessions: SessionDocument[]; hasNext: boolean; lastDoc: QueryDocumentSnapshot<DocumentData> | null }> {
    const sessionsRef = collection(db, `users/${targetUserId}/sessions`)

    const baseConstraints: QueryConstraint[] = [orderBy('meta.date_start', 'desc')]
    const filteredConstraints: QueryConstraint[] = []

    // Cross-game reads must not discard named kinds before the common client filter.
    const types = filters.gameId === 'acc' ? (filters.sessionTypes || []).filter((t) => Number.isFinite(t)) : []
    if (types.length === 1) {
        filteredConstraints.push(where('meta.session_type', '==', types[0]!))
    } else if (types.length > 1 && types.length <= 10) {
        filteredConstraints.push(where('meta.session_type', 'in', types))
    }

    const fromIso = normalizeIso(filters.fromDateIso)
    const toIso = normalizeIso(filters.toDateIso)
    if (fromIso) filteredConstraints.push(where('meta.date_start', '>=', fromIso))
    if (toIso) filteredConstraints.push(where('meta.date_start', '<=', toIso))
    if (filters.hideEmpty) {
        filteredConstraints.push(where('summary.laps', '>', 0))
    }

    const visiblePairs: Array<{ docSnap: QueryDocumentSnapshot<DocumentData>; session: SessionDocument }> = []
    let cursor = startCursor
    let hasMoreRaw = true
    let useFallback = false
    let fallbackWarned = false

    while (visiblePairs.length < pageSize + 1 && hasMoreRaw) {
        const pageConstraints: QueryConstraint[] = [
            ...baseConstraints,
            ...(useFallback ? [] : filteredConstraints)
        ]
        if (cursor) pageConstraints.push(startAfter(cursor))
        pageConstraints.push(limit(pageSize + 1))

        // eslint-disable-next-line @typescript-eslint/no-explicit-any -- TODO: add precise type
        let snapshot: any
        try {
            snapshot = await getDocsTracked(query(sessionsRef, ...pageConstraints))
        } catch (e) {
            const fallbackConstraints: QueryConstraint[] = [...baseConstraints]
            if (cursor) fallbackConstraints.push(startAfter(cursor))
            fallbackConstraints.push(limit(pageSize + 1))
            snapshot = await getDocsTracked(query(sessionsRef, ...fallbackConstraints))
            useFallback = true
            if (!fallbackWarned) {
                console.warn('[PAGER] Falling back to unfiltered query (missing index or unsupported filter combo).', e)
                fallbackWarned = true
            }
        }

        const docs = snapshot.docs || []
        if (docs.length === 0) {
            hasMoreRaw = false
            break
        }

        for (const docSnap of docs) {
            const session = normalizeCloudDoc(docSnap)
            if (!matchesClientFilters(session, filters)) continue
            visiblePairs.push({ docSnap, session })
            if (visiblePairs.length >= pageSize + 1) break
        }

        hasMoreRaw = docs.length > pageSize
        cursor = docs[docs.length - 1] || null
    }

    const hasNext = visiblePairs.length > pageSize
    const pagePairs = hasNext ? visiblePairs.slice(0, pageSize) : visiblePairs
    const lastDoc = pagePairs.length > 0 ? pagePairs[pagePairs.length - 1]!.docSnap : null
    return {
        sessions: pagePairs.map((pair) => pair.session),
        hasNext,
        lastDoc
    }
}

async function ensureCursorForPage(
    targetUserId: string,
    page: number,
    pageSize: number,
    filters: SessionPagerFilters,
    isCurrent = () => true
): Promise<number> {
    if (page <= 1) return 1
    let reachablePage = 1
    for (let p = 1; p < page; p++) {
        if (!globalCursorMap.has(p)) break
        reachablePage = p
        if (globalCursorMap.has(p + 1)) {
            reachablePage = p + 1
            continue
        }

        const startCursor = globalCursorMap.get(p) || null
        const result = await queryCloudPage(targetUserId, pageSize, startCursor, filters)
        if (!isCurrent()) return 1
        if (result.hasNext && result.lastDoc) {
            globalCursorMap.set(p + 1, result.lastDoc)
            reachablePage = p + 1
        } else {
            return p
        }
    }
    return Math.min(page, reachablePage)
}

async function loadCloudIdentitySet(targetUserId: string): Promise<{ ids: Set<string>; logicalKeys: Set<string> }> {
    const cached = globalCloudIdentityCache.get(targetUserId)
    if (checkFirebaseCacheFreshness('sessionPager.cloudIdentity', cached?.cachedAt, CLOUD_IDENTITY_CACHE_TTL_MS) && cached) {
        return {
            ids: cached.ids,
            logicalKeys: cached.logicalKeys
        }
    }

    const ids = new Set<string>()
    const logicalKeys = new Set<string>()

    try {
        const snap = await loadOwnerDocument(targetUserId, { caller: CALLER })
        if (snap.exists) {
            const data = snap.data || {}
            const list = Array.isArray(data.sessionIndex?.sessionsList) ? data.sessionIndex.sessionsList : []
            for (const entry of list) {
                if (entry?.id) ids.add(String(entry.id))
                const logicalKey = buildLogicalSessionKey({
                    gameId: entry?.gameId,
                    date_start: entry?.date,
                    track: entry?.track
                })
                if (logicalKey) logicalKeys.add(logicalKey)
            }
        }
    } catch {
        // If the lightweight index is unavailable, keep the page resilient and
        // avoid falling back to one read per local session.
    }

    globalCloudIdentityCache.set(targetUserId, {
        cachedAt: Date.now(),
        ids,
        logicalKeys
    })

    return { ids, logicalKeys }
}

function countLocalOnlySessions(
    localSessions: SessionDocument[],
    cloudIdentities: { ids: Set<string>; logicalKeys: Set<string> }
): number {
    return selectLocalOverlaySessions(localSessions, cloudIdentities).length
}

function selectLocalOverlaySessions(
    localSessions: SessionDocument[],
    cloudIdentities: { ids: Set<string>; logicalKeys: Set<string> }
): SessionDocument[] {
    return localSessions.filter((session) => {
        if (session.syncState === 'synced') return false
        if (!session.sessionId) return true
        if (cloudIdentities.ids.has(session.sessionId)) return false
        const logicalKey = buildLogicalSessionKey(session.meta || {})
        if (logicalKey && cloudIdentities.logicalKeys.has(logicalKey)) return false
        return true
    })
}

async function buildMergedOnlineOwnerPage(
    targetUserId: string,
    requestedPage: number,
    pageSize: number,
    filters: SessionPagerFilters,
    localSessions: SessionDocument[]
): Promise<{
    pageSessions: SessionDocument[]
    currentPage: number
    hasPrev: boolean
    hasNext: boolean
    totalItems: number | null
}> {
    const localFiltered = applyClientFilters(localSessions, filters)

    const [cloudTotal, cloudIdentities] = await Promise.all([
        resolveCloudTotalsOnly(targetUserId, filters),
        loadCloudIdentitySet(targetUserId)
    ])
    const localOverlay = selectLocalOverlaySessions(localFiltered, cloudIdentities)
    const localOnlyCount = countLocalOnlySessions(localFiltered, cloudIdentities)

    const mergedTotal = cloudTotal !== null ? cloudTotal + localOnlyCount : null
    const requestedSafePage = mergedTotal !== null
        ? Math.min(requestedPage, Math.max(1, Math.ceil(mergedTotal / pageSize)))
        : Math.max(1, requestedPage)
    const endExclusive = requestedSafePage * pageSize

    let accumulatedCloud: SessionDocument[] = []
    let startCursor: QueryDocumentSnapshot<DocumentData> | null = null
    let cloudHasNext = true
    let fetchedAtLeastOneCloudPage = false

    while (true) {
        if (!fetchedAtLeastOneCloudPage) {
            const cloudResult = await queryCloudPage(targetUserId, pageSize, startCursor, filters)
            accumulatedCloud = dedupeCloudSessions([...accumulatedCloud, ...cloudResult.sessions])
            startCursor = cloudResult.lastDoc
            cloudHasNext = cloudResult.hasNext
            fetchedAtLeastOneCloudPage = true
            continue
        }

        const mergedPreview = buildMergedSessionPage(localOverlay, accumulatedCloud, requestedSafePage, pageSize)
        if (mergedPreview.total > endExclusive || !cloudHasNext) {
            let finalPage = requestedSafePage
            let finalTotal = mergedTotal
            if (!cloudHasNext) {
                finalTotal = mergedPreview.total
                finalPage = Math.min(finalPage, Math.max(1, Math.ceil(finalTotal / pageSize)))
            }
            const finalMerged = buildMergedSessionPage(localOverlay, accumulatedCloud, finalPage, pageSize)
            const start = (finalMerged.safePage - 1) * pageSize
            const hasNext = finalTotal !== null
                ? start + pageSize < finalTotal
                : finalMerged.total > start + pageSize || cloudHasNext

            return {
                pageSessions: finalMerged.pageSlice,
                currentPage: finalMerged.safePage,
                hasPrev: finalMerged.safePage > 1,
                hasNext,
                totalItems: finalTotal
            }
        }

        const cloudResult = await queryCloudPage(targetUserId, pageSize, startCursor, filters)
        accumulatedCloud = dedupeCloudSessions([...accumulatedCloud, ...cloudResult.sessions])
        startCursor = cloudResult.lastDoc
        cloudHasNext = cloudResult.hasNext
    }
}

/** PIP-793: a local game's sessions (read from this PC) as session documents, filtered and paged on the PC. */
export function iracingSessionDocuments(items: IracingSession[], filters: SessionPagerFilters, gameId = 'iracing'): SessionDocument[] {
    const from = filters.fromDateIso ? Date.parse(filters.fromDateIso) : null
    const to = filters.toDateIso ? Date.parse(filters.toDateIso) : null
    return items.flatMap((item) => {
        const meta = item.meta as Record<string, unknown>
        const start = String(meta.date_start || '')
        const at = Date.parse(start)
        if (from !== null && !(at >= from)) return []
        if (to !== null && !(at <= to)) return []
        if (filters.sessionTypes?.length && !filters.sessionTypes.includes(Number(meta.session_type))) return []
        if (filters.track && meta.track !== filters.track) return []
        if (filters.car && meta.car !== filters.car) return []
        return [{
            sessionId: item.sessionId, fileHash: '', fileName: item.fileName, uploadedAt: null,
            // The local index says the kind as a number (0 practice, 1 qualifying, 2 race): the common name too,
            // so the shared projections (Panoramica's 7 days) count it in its column (PIP-797).
            meta: { ...meta, gameId, sessionKind: typeof meta.sessionKind === 'string' ? meta.sessionKind
                : ({ 0: 'practice', 1: 'qualify', 2: 'race' } as Record<number, string>)[Number(meta.session_type)] } as unknown as SessionDocument['meta'],
            summary: item.summary as unknown as SessionDocument['summary'],
            rawChunkCount: 0, rawSizeBytes: 0, source: 'local' as const, syncState: 'local_only' as const,
        }]
    })
}

/** PIP-796: one page of a local game's sessions, read from this PC through the game's module. */
async function loadLocalGamePage(game: SimulatorModule, targetUserId: string, filters: SessionPagerFilters, page: number, pageSize: number,
    isCurrent: () => boolean, ownList: boolean): Promise<SessionDocument[]> {
    const bridge = (typeof window === 'undefined' ? null : (window as Window & { electronAPI?: LocalGameBridge }).electronAPI) ?? null
    globalFilters.value = { ...filters }
    globalTargetUser.value = targetUserId
    globalState.value.loading = true
    try {
        const items = ownList && bridge && game.local ? await game.local.list(bridge) : []
        if (!isCurrent()) return globalSessions.value
        const values = (key: 'track' | 'car') => [...new Set(items.map(i => String(i.meta?.[key] ?? '')).filter(Boolean))].sort()
        iracingFacets.value = { tracks: values('track'), cars: values('car') }
        const all = iracingSessionDocuments(items, filters, game.id)
        const pages = Math.max(1, Math.ceil(all.length / pageSize))
        const current = Math.min(page, pages)
        globalSessions.value = all.slice((current - 1) * pageSize, current * pageSize)
        globalState.value = { ...globalState.value, currentPage: current, pageSize, hasNext: current < pages, hasPrev: current > 1,
            totalItems: all.length, diagnostics: { ...globalState.value.diagnostics, source: 'local_offline', localCount: all.length, cloudCount: 0 } }
        return globalSessions.value
    } finally {
        if (isCurrent()) globalState.value.loading = false
    }
}

export function useSessionPager() {
    const { profileUser: currentUser, cloudSessionReady } = useFirebaseAuth()
    const canReadCloud = computed(() => globalOnline.value && cloudSessionReady.value)
    ensureInit()

    const isElectron = computed(() => {
        if (typeof window === 'undefined') return false
        // eslint-disable-next-line @typescript-eslint/no-explicit-any -- TODO: add precise type
        return !!(window as any).electronAPI
    })

    async function loadPage(targetUserIdInput?: string, options: PageLoadOptions = {}): Promise<SessionDocument[]> {
        const requestRevision = ++pageRequestRevision
        const isCurrent = () => pageRequestRevision === requestRevision
        const targetUserId = targetUserIdInput || currentUser.value?.uid
        if (!targetUserId) return []

        const pageSize = options.pageSize || globalState.value.pageSize || DEFAULT_PAGE_SIZE
        const requestedPage = Math.max(1, Number(options.page || globalState.value.currentPage || 1))
        const filters = options.filters || globalFilters.value || {}
        // PIP-793: iRacing sessions live only on this PC (imported from the .ibt files): no cloud, no sync.
        // PIP-793 (Astra 13/12): the iRacing sessions are this PC's, so only your own list shows them, never a pilot's.
        // PIP-794: a local game (its module says so) is read from this PC, never from the app's session store.
        const localGame = simulatorById(filters.gameId)
        if (localGame?.sessionSource === 'local') return loadLocalGamePage(localGame, targetUserId, filters, requestedPage, pageSize, isCurrent, targetUserId === currentUser.value?.uid)
        const resetNeeded = !!options.reset
            || globalTargetUser.value !== targetUserId
            || globalState.value.pageSize !== pageSize
            || !sameFilters(filters, globalFilters.value)

        if (resetNeeded) {
            resetPager(pageSize, filters, targetUserId)
        } else {
            const cached = readFreshPageCache(requestedPage, targetUserId)
            if (cached) {
                globalSessions.value = cached.sessions
                globalState.value.currentPage = cached.state.currentPage
                globalState.value.hasNext = cached.state.hasNext
                globalState.value.hasPrev = cached.state.hasPrev
                globalState.value.totalItems = cached.state.totalItems
                globalState.value.diagnostics = { ...cached.state.diagnostics }
                // This answer replaces a request still on its way, which will not close itself any more (PIP-823).
                globalState.value.loading = false
                globalError.value = null
                return globalSessions.value
            }
        }

        globalError.value = null
        globalState.value.loading = true

        try {
            const isOwner = targetUserId === currentUser.value?.uid
            const localSessions = (isElectron.value ? await getLocalSessionsForUser(targetUserId) : [])
            if (!isCurrent()) return []
            const lightweightSource = canReadCloud.value ? await loadLightweightSessionSource(targetUserId) : null
            if (!isCurrent()) return []

            if (lightweightSource) {
                const filteredCloudSessions = applyClientFilters(lightweightSource.sessions, filters)
                const localOverlay = (isOwner && isElectron.value)
                    ? selectLocalOverlaySessions(applyClientFilters(localSessions, filters), identitiesFromSessions(lightweightSource.sessions))
                    : []
                const mergedAll = mergeLocalFirst(localOverlay, filteredCloudSessions)
                const pageResult = pageFromAllSessions(mergedAll, requestedPage, pageSize)

                globalSessions.value = pageResult.pageSessions
                globalState.value.currentPage = pageResult.currentPage
                globalState.value.hasPrev = pageResult.hasPrev
                globalState.value.hasNext = pageResult.hasNext
                globalState.value.totalItems = pageResult.totalItems
                globalState.value.diagnostics = {
                    source: localOverlay.length > 0 ? 'mixed' : lightweightSource.source,
                    cloudCount: filteredCloudSessions.length,
                    localCount: localSessions.length,
                    localOverlayCount: localOverlay.length,
                    pendingLocalCount: localSessions.filter((session) => session.syncState !== 'synced').length
                }
                writePageCache(pageResult.currentPage, globalSessions.value)
                return globalSessions.value
            }

            if (isOwner && isElectron.value && canReadCloud.value) {
                const mergedResult = await buildMergedOnlineOwnerPage(
                    targetUserId,
                    requestedPage,
                    pageSize,
                    filters,
                    localSessions
                )

                if (!isCurrent()) return []
                globalSessions.value = mergedResult.pageSessions
                globalState.value.currentPage = mergedResult.currentPage
                globalState.value.hasPrev = mergedResult.hasPrev
                globalState.value.hasNext = mergedResult.hasNext
                globalState.value.totalItems = mergedResult.totalItems
                globalState.value.diagnostics = {
                    source: mergedResult.pageSessions.some((session) => session.source === 'local') ? 'mixed' : 'cloud_page',
                    cloudCount: mergedResult.pageSessions.filter((session) => session.source !== 'local').length,
                    localCount: localSessions.length,
                    localOverlayCount: mergedResult.pageSessions.filter((session) => session.source === 'local').length,
                    pendingLocalCount: localSessions.filter((session) => session.syncState !== 'synced').length
                }
                writePageCache(mergedResult.currentPage, globalSessions.value)
                return globalSessions.value
            }

            if (isOwner && isElectron.value && !canReadCloud.value) {
                const localAll = applyClientFilters(localSessions, filters)
                const total = localAll.length
                const safePage = Math.min(requestedPage, Math.max(1, Math.ceil(total / pageSize)))
                const start = (safePage - 1) * pageSize
                const pageSlice = localAll.slice(start, start + pageSize).map((session) => ({
                    ...session,
                    syncState: session.syncState || 'local_only' as SessionSyncState
                }))

                globalSessions.value = pageSlice
                globalState.value.currentPage = safePage
                globalState.value.hasPrev = safePage > 1
                globalState.value.hasNext = start + pageSize < total
                globalState.value.totalItems = total
                globalState.value.diagnostics = {
                    source: 'local_offline',
                    cloudCount: 0,
                    localCount: localSessions.length,
                    localOverlayCount: pageSlice.length,
                    pendingLocalCount: localAll.filter(session => session.syncState !== 'synced').length
                }
                writePageCache(safePage, globalSessions.value)
                return globalSessions.value
            }

            if (!canReadCloud.value) return []
            const reachablePage = await ensureCursorForPage(targetUserId, requestedPage, pageSize, filters, isCurrent)
            if (!isCurrent()) return []
            const startCursor = globalCursorMap.get(reachablePage) || null
            const cloudResult = await queryCloudPage(targetUserId, pageSize, startCursor, filters)
            if (!isCurrent()) return []
            const totalItems = await resolveTotals(targetUserId, filters)
            if (!isCurrent()) return []

            if (cloudResult.hasNext && cloudResult.lastDoc) {
                globalCursorMap.set(reachablePage + 1, cloudResult.lastDoc)
            }

            let pageSessions = cloudResult.sessions
            if (isOwner && isElectron.value && reachablePage === 1) {
                pageSessions = mergePendingLocal(pageSessions, applyClientFilters(localSessions, filters), true)
            }

            globalSessions.value = pageSessions
            globalState.value.currentPage = reachablePage
            globalState.value.hasPrev = reachablePage > 1
            globalState.value.hasNext = cloudResult.hasNext
            globalState.value.totalItems = totalItems
            globalState.value.diagnostics = {
                source: pageSessions.some((session) => session.source === 'local') ? 'mixed' : 'cloud_page',
                cloudCount: pageSessions.filter((session) => session.source !== 'local').length,
                localCount: localSessions.length,
                localOverlayCount: pageSessions.filter((session) => session.source === 'local').length,
                pendingLocalCount: localSessions.filter((session) => session.syncState !== 'synced').length
            }
            writePageCache(reachablePage, globalSessions.value)
            return globalSessions.value
        // eslint-disable-next-line @typescript-eslint/no-explicit-any -- TODO: add precise type
        } catch (e: any) {
            if (!isCurrent()) return []
            globalError.value = e?.message || 'Errore caricamento sessioni paginato'
            console.error('[PAGER] loadPage error:', e)
            return []
        } finally {
            if (isCurrent()) globalState.value.loading = false
        }
    }

    async function nextPage(targetUserIdInput?: string): Promise<SessionDocument[]> {
        if (!globalState.value.hasNext) return globalSessions.value
        return loadPage(targetUserIdInput, { page: globalState.value.currentPage + 1 })
    }

    async function prevPage(targetUserIdInput?: string): Promise<SessionDocument[]> {
        if (!globalState.value.hasPrev) return globalSessions.value
        return loadPage(targetUserIdInput, { page: globalState.value.currentPage - 1 })
    }

    return {
        sessions: globalSessions,
        state: computed(() => globalState.value),
        isOnline: canReadCloud,
        error: globalError,
        loadPage,
        nextPage,
        prevPage
    }
}
