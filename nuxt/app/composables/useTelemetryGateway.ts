import { computed, ref } from 'vue'
import { useGameContext } from './useGameContext'
import { sessionGame, sessionCarCategory } from '~/services/telemetry/gameIdentity'
import { scopeSessionIndex, buildCommonHistoryOverview } from '~/services/telemetry/gameProjection'
import { buildCommonOverviewProjection } from '~/services/projections/buildCommonOverviewProjection'
import { buildCommonTrackOverview } from '~/services/projections/buildCommonTrackOverview'
import { filterHistory, historyTrackId } from '~/services/projections/vehicleHistory'
import { readFuelHistory } from '~/services/telemetry/fuelHistorySummary'
import { classifyStintTypeFromFuel, stintDepartureFuel } from '~/services/telemetry/raceFuelClassification'
import { mergePendingLocal } from '~/services/telemetry/telemetryMergeService'
import { useTelemetryData } from './useTelemetryData'
import {
    type CarCategory,
    formatLapTime,
    formatDriveTime,
    formatCarName,
    formatTrackName,
    formatDate,
    getSessionTypeLabel,
    getCarCategory
} from '~/utils/telemetryFormat'
import type { FullSession, LoadSessionsSourceMode, SessionDocument } from '~/types/telemetry'
import { useSessionPager, loadLightweightSessionSource, type SessionPagerFilters } from './useSessionPager'
import { useFirebaseAuth } from './useFirebaseAuth'
import { buildTrackOverviewProjection } from '~/services/projections/buildTrackOverviewProjection'
import { buildTrackDetailProjection } from '~/services/projections/buildTrackDetailProjection'
import { selectOverviewLastSession, buildOverviewSessionPerformance } from '~/services/projections/overviewLastSession'
import { buildOverviewProjection } from '~/services/projections/buildOverviewProjection'
import { TRACK_METADATA, resolveTrackMetadata } from '~/services/projections/trackMetadata'
import {
    TRACK_DETAIL_PROJECTION_SCHEMA_VERSION,
    type TrackDetailProjection,
    type TrackDetailProjectionDocument,
    type TrackOverviewProjectionItem
} from '~/types/trackProjections'
import type { OverviewProjection } from '~/types/overviewProjections'
import { loadSessionDetailViewModel } from '~/services/session-detail/loadSessionDetailViewModel'
import type { SessionDetailViewModel } from '~/types/sessionDetailViewModel'
import { endFirebaseScenario, startFirebaseScenario } from './useFirebaseTracker'
import { checkFirebaseCacheFreshness, recordFirebaseCacheHit } from '~/services/monitoring/firebaseOpsJournal'
// PIP-442: cache dell'owner corrente senza scadenza (controllo di revisione); di un altro
// pilota (coach) 15 minuti.
import { ownerDataCacheTtlFor } from '~/services/cache/cachePolicy'
import { findNewestLocalSession, loadLocalTelemetrySessions } from '~/repositories/telemetryLocalRepository'
import { peekSessionListProjectionCache } from '~/services/sync/sessionListProjectionService'
import { OverviewNotReadyError, selectOfflineOverviewSessions, shouldWaitForCloud } from '~/services/gateway/offlineOverviewPolicy'
import {
    loadOverviewSessionSummary,
    loadTrackBest,
    loadTrackBestsMap,
    loadTrackDetailProjectionDoc,
    loadUserProjection
} from '~/repositories/telemetryProjectionRepository'
import {
    normalizeTrackKey,
    trackMatches,
    isProjectionIndexReady,
    buildTrackStatsFromSessionIndex,
    mergePendingTrackStats
} from '~/services/gateway/gatewayHelpers'
import {
    type TrackBestTimes,
    buildOverviewBestTimesFromTrackBestDoc,
    buildTrackBestsMapFromDocs,
    mergePendingBestsByTrack,
    mergePendingOverviewBestsByTrack
} from '~/services/gateway/bestTimesBuilders'
import {
    buildActivity7dFromSessionIndex,
    buildActivityTotalsFromSessionIndex,
    sumActivityDataMinutes,
    sumActivityTotalMinutes,
    isActivityProjectionInconsistent,
    overlayPendingActivity
} from '~/services/gateway/activityProjectionBuilders'
import {
    getNewestSessionEntry,
    buildTrackDetailFromProjectionDocument
} from '~/services/gateway/trackDetailProjectionBuilder'

export type PipelineSource =
    | 'cloud_fresh'
    | 'index_cache'
    | 'local_first'
    | 'cloud_fallback'
    | 'cloud_page'
    | 'local_pending'
    | 'local_offline'
    | 'mixed'

export interface PipelineDiagnosticEvent {
    at: string
    source: PipelineSource
    action: string
    targetUserId: string | null
    details?: Record<string, unknown>
}

export interface OverviewSnapshot {
    sessions: SessionDocument[]
    lastSession: SessionDocument | null
    lastUsedCar: string | null
    lastUsedTrack: string | null
    trackStats: ReturnType<typeof useTelemetryData>['trackStats']['value']
    // eslint-disable-next-line @typescript-eslint/no-explicit-any -- TODO: add precise type
    activity7d: ReturnType<typeof useTelemetryData>['getActivityData'] extends (...args: any[]) => infer R ? R : never
    activityTotals: ReturnType<typeof useTelemetryData>['activityTotals']['value']
}

const PENDING_LOCAL_OVERLAY_CACHE_TTL_MS = 3000
const overviewSnapshotInFlight = new Map<string, Promise<OverviewSnapshot | null>>()
const overviewSnapshotCache = new Map<string, { cachedAt: number; snapshot: OverviewSnapshot | null }>()

export interface SessionsPageSnapshot {
    sessions: SessionDocument[]
    state: ReturnType<typeof useSessionPager>['state']['value']
}

export interface TrackSnapshot {
    trackId: string
    normalizedTrackId: string
    sessions: SessionDocument[]
    trackStat: ReturnType<typeof useTelemetryData>['trackStats']['value'][number] | null
    bestsByGrip: Record<string, any>
}

const MAX_DIAGNOSTICS = 300
const globalGatewayDiagnostics = ref<PipelineDiagnosticEvent[]>([])
let gatewayCacheGeneration = 0
const trackDetailProjectionCache = new Map<string, { cachedAt: number; detail: TrackDetailProjectionDocument; trackBest: any | null }>()
const pendingLocalOverlayCache = new Map<string, { cachedAt: number; sessions: SessionDocument[] }>()

export function clearTelemetryGatewayCache(uid?: string) {
    gatewayCacheGeneration += 1
    const clearByPrefix = <T>(cache: Map<string, T>) => {
        if (!uid) {
            cache.clear()
            return
        }

        for (const key of Array.from(cache.keys())) {
            if (key.startsWith(`${uid}:`)) cache.delete(key)
        }
    }

    clearByPrefix(overviewSnapshotCache)
    clearByPrefix(overviewSnapshotInFlight)
    clearByPrefix(trackDetailProjectionCache)
    clearByPrefix(pendingLocalOverlayCache)
}

function pushGatewayDiagnostic(event: Omit<PipelineDiagnosticEvent, 'at'>): void {
    const withTimestamp: PipelineDiagnosticEvent = {
        ...event,
        at: new Date().toISOString()
    }
    globalGatewayDiagnostics.value = [withTimestamp, ...globalGatewayDiagnostics.value].slice(0, MAX_DIAGNOSTICS)
    const detailText = withTimestamp.details ? ` details=${JSON.stringify(withTimestamp.details)}` : ''
    console.log(`[PIPELINE] source=${withTimestamp.source} action=${withTimestamp.action} user=${withTimestamp.targetUserId || 'none'}${detailText}`)
}

export function useTelemetryGateway(explicitGameId?: string) {
    const gameId = explicitGameId ?? useGameContext().consultedGame.value
    const telemetry = useTelemetryData(gameId)
    const pager = useSessionPager()
    const { profileUser: currentUser, userDisplayName, cloudSessionReady } = useFirebaseAuth()
    const canReadCloud = () => cloudSessionReady.value && (typeof navigator === 'undefined' || navigator.onLine !== false)

    const isElectron = computed(() => {
        if (typeof window === 'undefined') return false
        // eslint-disable-next-line @typescript-eslint/no-explicit-any -- TODO: add precise type
        return !!(window as any).electronAPI
    })

    function resolveTargetUserId(targetUserId?: string): string | null {
        return targetUserId || currentUser.value?.uid || null
    }

    function resolveOverviewSource(targetUserId: string): LoadSessionsSourceMode {
        void targetUserId
        return 'auto'
    }

    async function loadPendingLocalOverlay(targetUserId: string): Promise<SessionDocument[]> {
        if (!isElectron.value || typeof window === 'undefined' || !navigator.onLine) return []
        // eslint-disable-next-line @typescript-eslint/no-explicit-any -- TODO: add precise type
        const electronAPI = (window as any).electronAPI
        if (!electronAPI) return []
        const cacheKey = `${targetUserId}:${gameId}:pending`
        const cached = pendingLocalOverlayCache.get(cacheKey)
        if (cached && Date.now() - cached.cachedAt <= PENDING_LOCAL_OVERLAY_CACHE_TTL_MS) {
            return cached.sessions
        }
        const localSessions = await loadLocalTelemetrySessions({
            electronAPI,
            ownerId: targetUserId,
            isOnline: true
        })
        const pendingSessions = localSessions.filter((session) => sessionGame(session) === gameId && session.syncState && session.syncState !== 'synced')
        pendingLocalOverlayCache.set(cacheKey, {
            cachedAt: Date.now(),
            sessions: pendingSessions
        })
        return pendingSessions
    }

    function pushProjectionFallback(targetUserId: string | null, action: string, details: Record<string, unknown>): void {
        pushGatewayDiagnostic({
            source: 'cloud_fallback',
            action: 'projectionFallback',
            targetUserId,
            details: {
                action,
                ...details
            }
        })
    }

    async function getOverviewSnapshot(targetUserId?: string): Promise<OverviewSnapshot | null> {
        const resolvedUserId = resolveTargetUserId(targetUserId)
        if (!resolvedUserId) return null

        const sourceMode = resolveOverviewSource(resolvedUserId)
        const isOnline = canReadCloud()
        const cacheKey = [
            resolvedUserId,
            gameId,
            sourceMode,
            isElectron.value ? 'electron' : 'web',
            isOnline ? 'online' : 'offline'
        ].join(':')

        const cached = overviewSnapshotCache.get(cacheKey)
        const snapshotTtlMs = ownerDataCacheTtlFor(resolvedUserId)
        if (checkFirebaseCacheFreshness('gateway.overviewSnapshot', cached?.cachedAt, snapshotTtlMs) && cached) {
            pushGatewayDiagnostic({
                source: isOnline ? 'cloud_fresh' : 'local_offline',
                action: 'getOverviewSnapshot.cacheHit',
                targetUserId: resolvedUserId,
                details: {
                    sessionCount: cached.snapshot?.sessions.length || 0,
                    sourceMode,
                    ttlMs: snapshotTtlMs
                }
            })
            return cached.snapshot
        }

        const existingRequest = overviewSnapshotInFlight.get(cacheKey)
        if (existingRequest) {
            recordFirebaseCacheHit('gateway.overviewSnapshot.inFlight')
            pushGatewayDiagnostic({
                source: isOnline ? 'cloud_fresh' : 'local_offline',
                action: 'getOverviewSnapshot.inFlightReuse',
                targetUserId: resolvedUserId,
                details: { sourceMode }
            })
            return existingRequest
        }

        const request = (async (): Promise<OverviewSnapshot | null> => {
            await telemetry.loadSessions(resolvedUserId, true, {
                sourceMode,
                context: 'gateway_overview'
            })

            const source: PipelineSource = !isOnline && isElectron.value ? 'local_offline' : 'cloud_fresh'
            pushGatewayDiagnostic({
                source,
                action: 'getOverviewSnapshot',
                targetUserId: resolvedUserId,
                details: {
                    sessionCount: telemetry.sessions.value.length,
                    isElectron: isElectron.value,
                    sourceMode
                }
            })

            return {
                sessions: telemetry.sessions.value,
                lastSession: telemetry.lastSession.value || null,
                lastUsedCar: telemetry.lastUsedCar.value,
                lastUsedTrack: telemetry.lastUsedTrack.value,
                trackStats: telemetry.trackStats.value,
                activity7d: telemetry.getActivityData(7),
                activityTotals: telemetry.activityTotals.value
            }
        })()

        overviewSnapshotInFlight.set(cacheKey, request)
        try {
            const snapshot = await request
            if (overviewSnapshotInFlight.get(cacheKey) === request) {
                overviewSnapshotCache.set(cacheKey, { cachedAt: Date.now(), snapshot })
            }
            return snapshot
        } finally {
            if (overviewSnapshotInFlight.get(cacheKey) === request) overviewSnapshotInFlight.delete(cacheKey)
        }
    }

    async function collectTrackBestTimes(trackIds: string[], targetUserId: string | undefined, category: CarCategory): Promise<Record<string, TrackBestTimes>> {
        if (!canReadCloud()) return {}
        if (gameId !== 'acc') return {}
        const uniqueTrackIds = Array.from(new Set(trackIds.map((trackId) => normalizeTrackKey(trackId)).filter(Boolean)))
        if (uniqueTrackIds.length === 0) return {}
        const resolvedUserId = resolveTargetUserId(targetUserId)
        if (!resolvedUserId) return {}

        const results = await Promise.all(
            uniqueTrackIds.map(async (trackId) => {
                const trackBestDoc = await loadTrackBest(resolvedUserId, trackId)
                return [
                    trackId,
                    buildOverviewBestTimesFromTrackBestDoc(trackBestDoc, category)
                ] as const
            })
        )

        return Object.fromEntries(results)
    }

    async function getOverviewProjectionFallback(targetUserId?: string): Promise<OverviewProjection | null> {
        const snapshot = await getOverviewSnapshot(targetUserId)
        if (!snapshot) return null

        const relevantTrackIds = snapshot.trackStats
            .slice()
            .sort((a, b) => (b.lastSession || '').localeCompare(a.lastSession || ''))
            .slice(0, 2)
            .map((track) => track.track)

        const category = getCarCategory(snapshot.lastSession?.meta.car || snapshot.lastUsedCar || '')
        const bestsByTrack = await collectTrackBestTimes(relevantTrackIds, targetUserId, category)
        return buildOverviewProjection({
            lastSession: snapshot.lastSession ? buildOverviewSessionPerformance({
                id: snapshot.lastSession.sessionId, car: snapshot.lastSession.meta.car, type: snapshot.lastSession.meta.session_type,
                track: snapshot.lastSession.meta.track, date: snapshot.lastSession.meta.date_start,
            }, snapshot.lastSession.summary, gameId) : null,
            lastUsedCar: snapshot.lastUsedCar,
            lastSessionDate: snapshot.lastSession?.meta.date_start || null,
            trackStats: snapshot.trackStats,
            bestsByTrack,
            activity7d: snapshot.activity7d,
            activityTotals: snapshot.activityTotals,
            normalizeTrackId: normalizeTrackKey,
            formatLapTime,
            formatCarName,
            formatTrackName,
            // Cached projection: the stored date stays Italian (PanoramicaPage localizes it at display time).
            formatDate: (date: string) => formatDate(date, 'it')
        })
    }

    async function getOverviewProjection(targetUserId?: string): Promise<OverviewProjection | null> {
        const resolvedUserId = resolveTargetUserId(targetUserId)
        if (resolvedUserId && !canReadCloud()) return getCommonOverviewProjection(resolvedUserId, gameId)
        const scenarioId = startFirebaseScenario('page.panoramica.projection', { targetUserId: resolvedUserId })
        try {
            if (!resolvedUserId) return null
            const userProjection = await loadUserProjection(resolvedUserId)
            if (!isProjectionIndexReady(userProjection)) {
                pushProjectionFallback(resolvedUserId, 'getOverviewProjection', {
                    reason: 'missing_or_old_sessionIndex',
                    schemaVersion: userProjection?.sessionIndex?.schemaVersion || 0
                })
                return await getOverviewProjectionFallback(targetUserId)
            }

            const pendingSessions = await loadPendingLocalOverlay(resolvedUserId)
            const sessionIndex = scopeSessionIndex(userProjection?.sessionIndex || {}, gameId)
            if (sessionIndex.activityRequiresFallback) {
                pushProjectionFallback(resolvedUserId, 'getOverviewProjection', {
                    reason: 'activity_window_not_covered_by_index'
                })
                return await getOverviewProjectionFallback(targetUserId)
            }
            const trackStats = mergePendingTrackStats(buildTrackStatsFromSessionIndex(sessionIndex), pendingSessions)
            const reference = selectOverviewLastSession(sessionIndex.sessionsList || [], pendingSessions)
            const newest = getNewestSessionEntry(sessionIndex, pendingSessions)
            const category = getCarCategory(reference?.car || newest.car || '')
            const relevantTrackIds = [...new Set([
                ...(reference?.track ? [normalizeTrackKey(reference.track)] : []),
                ...trackStats.slice(0, 2).map((track) => normalizeTrackKey(track.track)),
            ])].slice(0, 2)
            const bestDocs = gameId === 'acc' ? await Promise.all(relevantTrackIds.map((trackId) => loadTrackBest(resolvedUserId, trackId))) : []
            const bestsByTrack = mergePendingOverviewBestsByTrack(
                Object.fromEntries(relevantTrackIds.map((trackId, index) => [normalizeTrackKey(trackId), buildOverviewBestTimesFromTrackBestDoc(bestDocs[index], category)])),
                pendingSessions, category
            )
            const baseActivity7d = buildActivity7dFromSessionIndex(sessionIndex)
            const baseActivityTotals = buildActivityTotalsFromSessionIndex(sessionIndex)
            if (isActivityProjectionInconsistent(baseActivity7d, baseActivityTotals)) {
                pushProjectionFallback(resolvedUserId, 'getOverviewProjection', {
                    reason: 'stale_activity7d_totals_mismatch',
                    activityMinutes: sumActivityDataMinutes(baseActivity7d),
                    totalMinutes: sumActivityTotalMinutes(baseActivityTotals)
                })
                return await getOverviewProjectionFallback(targetUserId)
            }
            const activity = overlayPendingActivity(
                baseActivity7d,
                baseActivityTotals,
                pendingSessions
            )
            const pendingSummary = pendingSessions.find(s => s.sessionId === reference?.id)?.summary
            const lastSummary = reference
                ? pendingSummary || await loadOverviewSessionSummary(resolvedUserId, reference.id)
                : null
            const lastSession = reference ? buildOverviewSessionPerformance(reference, lastSummary, gameId) : null

            pushGatewayDiagnostic({
                source: pendingSessions.length > 0 ? 'mixed' : 'index_cache',
                action: 'getOverviewProjection.projectionFirst',
                targetUserId: resolvedUserId,
                details: {
                    trackCount: trackStats.length,
                    enrichedTrackCount: Object.keys(bestsByTrack).length,
                    pendingOverlayCount: pendingSessions.length
                }
            })

            return buildOverviewProjection({
                lastSession,
                lastUsedCar: reference?.car || newest.car,
                lastSessionDate: reference?.date || newest.date,
                trackStats,
                bestsByTrack,
                activity7d: activity.activity7d,
                activityTotals: activity.activityTotals,
                normalizeTrackId: normalizeTrackKey,
                formatLapTime,
                formatCarName,
                formatTrackName,
                formatDate: (date: string) => formatDate(date, 'it')
            })
        } finally {
            endFirebaseScenario(scenarioId)
        }
    }

    async function getTracksOverviewProjectionFallback(targetUserId?: string): Promise<TrackOverviewProjectionItem[]> {
        const snapshot = await getOverviewSnapshot(targetUserId)
        if (!snapshot) return []

        const bestsByTrack = await Promise.all(
            snapshot.trackStats.map(async (stat) => {
                const trackId = normalizeTrackKey(stat.track)
                const bests = await telemetry.getTrackBests(trackId, 'GT3', targetUserId)
                const optimum = bests?.Optimum
                return [
                    trackId,
                    {
                        bestQualy: optimum?.bestQualy || null,
                        bestRace: optimum?.bestRace || null
                    }
                ] as const
            })
        )

        return buildTrackOverviewProjection({
            trackMetadata: Object.fromEntries(Object.entries(TRACK_METADATA).map(([id, metadata]) => [id, {
                name: metadata.name,
                country: metadata.countryCode,
                length: metadata.length,
                image: metadata.image
            }])),
            trackStats: snapshot.trackStats,
            trackBestsMap: Object.fromEntries(bestsByTrack),
            normalizeTrackId: normalizeTrackKey,
            formatLapTime
        })
    }

    async function getTracksOverviewProjection(targetUserId?: string): Promise<TrackOverviewProjectionItem[]> {
        // This projection includes ACC's fixed track catalogue and best rules.
        if (gameId !== 'acc' || !canReadCloud()) {
            const uid = resolveTargetUserId(targetUserId)
            if (!uid) return []
            const sessions = await loadCommonOverviewSessions(uid)
            if (!sessions) throw new Error('Complete session index unavailable')
            return buildCommonTrackOverview(sessions, gameId)
        }
        const resolvedUserId = resolveTargetUserId(targetUserId)
        const scenarioId = startFirebaseScenario('page.piste.projection', { targetUserId: resolvedUserId })
        try {
            if (!resolvedUserId) return []
            const userProjection = await loadUserProjection(resolvedUserId)
            if (!isProjectionIndexReady(userProjection)) {
                pushProjectionFallback(resolvedUserId, 'getTracksOverviewProjection', {
                    reason: 'missing_or_old_sessionIndex',
                    schemaVersion: userProjection?.sessionIndex?.schemaVersion || 0
                })
                return await getTracksOverviewProjectionFallback(targetUserId)
            }

            const [trackBestDocs, pendingSessions] = await Promise.all([
                gameId === 'acc' ? loadTrackBestsMap(resolvedUserId) : Promise.resolve({}),
                loadPendingLocalOverlay(resolvedUserId)
            ])
            const trackStats = mergePendingTrackStats(buildTrackStatsFromSessionIndex(scopeSessionIndex(userProjection?.sessionIndex || {}, gameId)), pendingSessions)
            const trackBestsMap = mergePendingBestsByTrack(buildTrackBestsMapFromDocs(trackBestDocs), pendingSessions)

            pushGatewayDiagnostic({
                source: pendingSessions.length > 0 ? 'mixed' : 'index_cache',
                action: 'getTracksOverviewProjection.projectionFirst',
                targetUserId: resolvedUserId,
                details: {
                    trackCount: trackStats.length,
                    trackBestsCount: Object.keys(trackBestsMap).length,
                    pendingOverlayCount: pendingSessions.length
                }
            })

            return buildTrackOverviewProjection({
                trackMetadata: Object.fromEntries(Object.entries(TRACK_METADATA).map(([id, metadata]) => [id, {
                    name: metadata.name,
                    country: metadata.countryCode,
                    length: metadata.length,
                    image: metadata.image
                }])),
                trackStats,
                trackBestsMap,
                normalizeTrackId: normalizeTrackKey,
                formatLapTime
            })
        } finally {
            endFirebaseScenario(scenarioId)
        }
    }

    async function loadCommonOverviewSessions(targetUserId: string) {
        const uid = resolveTargetUserId(targetUserId)
        if (!uid) return null
        const local = isElectron.value && uid === currentUser.value?.uid
            ? await loadLocalTelemetrySessions({ electronAPI: (window as any).electronAPI, ownerId: uid,
                isOnline: canReadCloud() }) : []
        // PIP-555: before the cloud is ready, the list already in cache (disk, same owner
        // revision) stands in for it; without it, the archive on this computer alone.
        if (!canReadCloud()) return selectOfflineOverviewSessions(peekSessionListProjectionCache(uid), local)
        const source = await loadLightweightSessionSource(uid)
        if (!source) return null // A bounded fallback cannot prove whole-archive totals.
        return mergePendingLocal(source.sessions, local, true)
    }

    /**
     * PIP-767: the newest session with a lap on this computer, for the Panoramica's "Ultima sessione".
     * Own data in the program only (a coach or the browser: `local: null, checked: false`); an answer
     * later than `timeoutMs` or a failure is `checked: false`, and the caller keeps the session it shows.
     */
    async function findNewestOwnSession(targetUserId: string | null | undefined, selectedGame: string, timeoutMs = 2000): Promise<{ local: { id: string; date: string } | null; newestStart: string | null; checked: boolean }> {
        const uid = resolveTargetUserId(targetUserId || undefined)
        if (!uid || !isElectron.value || uid !== currentUser.value?.uid) return { local: null, newestStart: null, checked: false }
        let timer: ReturnType<typeof setTimeout> | undefined
        try {
            const found = await Promise.race([
                findNewestLocalSession({ electronAPI: (window as Window & { electronAPI?: Parameters<typeof findNewestLocalSession>[0]['electronAPI'] }).electronAPI, ownerId: uid, gameId: selectedGame }),
                new Promise<never>((_, reject) => { timer = setTimeout(() => reject(new Error('recent-sessions-timeout')), timeoutMs) }),
            ])
            // Incomplete (a file not readable as a session): still the best found, but not "checked".
            return { local: found.session, newestStart: found.newestStart, checked: found.complete }
        } catch {
            return { local: null, newestStart: null, checked: false }
        } finally {
            if (timer) clearTimeout(timer)
        }
    }

    async function getVehicleHistory(targetUserId?: string, trackId?: string, references = false): Promise<SessionDocument[]> {
        const uid = resolveTargetUserId(targetUserId)
        if (!uid) return []
        const source = await loadCommonOverviewSessions(uid)
        if (!source) throw new Error('Indice completo delle sessioni non disponibile')
        const sessions = filterHistory(source, gameId, {}, trackId)
        if (!references) return sessions
        return hydrateHistorySummaries(uid, sessions)
    }

    async function hydrateHistorySummaries(uid: string, sessions: SessionDocument[]): Promise<SessionDocument[]> {
        if (!canReadCloud()) return sessions
        // Older list projections omitted grip/fuel records. Hydrate summary documents
        // only for the requested track; no raw lap chunks or cloud writes.
        const result: SessionDocument[] = []
        for (let offset = 0; offset < sessions.length; offset += 6) {
            result.push(...await Promise.all(sessions.slice(offset, offset + 6).map(async session => {
                if (session.summary.best_by_grip !== undefined) return session
                const summary = await loadOverviewSessionSummary(uid, session.sessionId)
                return summary ? { ...session, summary: { ...session.summary, ...summary, ...readFuelHistory(summary, sessionGame(session) || 'unknown') } } : session
            })))
        }
        return result
    }

    async function getCommonOverviewProjection(targetUserId: string, selectedGame: string) {
        const sessions = await loadCommonOverviewSessions(targetUserId)
        if (!sessions) throw new Error('Complete session index unavailable')
        const history = filterHistory(sessions, selectedGame)
        // PIP-555: nothing known yet and the cloud still to come: wait, do not answer "empty".
        if (shouldWaitForCloud({ sessions: history.length, cloudReady: cloudSessionReady.value,
            browserOnline: typeof navigator === 'undefined' || navigator.onLine !== false })) {
            throw new OverviewNotReadyError()
        }
        const latest = history[0]
        if (!latest) return buildCommonOverviewProjection([], selectedGame)
        const references = await hydrateHistorySummaries(targetUserId,
            filterHistory(sessions, selectedGame, { car: latest.meta.car }, historyTrackId(latest.meta.track, latest.meta.trackVariant)))
        const summaries = new Map(references.map(s => [s.sessionId, s.summary]))
        return buildCommonOverviewProjection(sessions.map(s => ({ ...s, summary: summaries.get(s.sessionId) ?? s.summary })), selectedGame)
    }

    async function getCommonHistoryOverview(targetUserId: string, selectedGame: string, track?: string) {
        const sessions = await loadCommonOverviewSessions(targetUserId)
        return sessions ? buildCommonHistoryOverview(sessions, selectedGame, track) : null
    }

    async function getSessionsPage(
        targetUserId?: string,
        filters: SessionPagerFilters = {},
        cursor: number = 1,
        pageSize: number = 25,
        reset: boolean = false
    ): Promise<SessionsPageSnapshot> {
        const resolvedUserId = resolveTargetUserId(targetUserId)
        const scenarioId = startFirebaseScenario('page.sessioni.loadPage', {
            targetUserId: resolvedUserId,
            page: cursor,
            pageSize,
            reset
        })
        try {
            if (!resolvedUserId) {
                return { sessions: [], state: pager.state.value }
            }

            const sessions = await pager.loadPage(resolvedUserId, {
                page: cursor,
                pageSize,
                reset,
                filters
            })

            const isOnline = canReadCloud()
            const hasLocalSource = sessions.some((item) => item.source === 'local')
            const source: PipelineSource = hasLocalSource ? 'mixed' : (isOnline ? 'cloud_page' : 'local_offline')
            pushGatewayDiagnostic({
                source,
                action: 'getSessionsPage',
                targetUserId: resolvedUserId,
                details: {
                    page: cursor,
                    pageSize,
                    count: sessions.length,
                    hasNext: pager.state.value.hasNext,
                    hasPrev: pager.state.value.hasPrev
                }
            })

            return { sessions, state: pager.state.value }
        } finally {
            endFirebaseScenario(scenarioId)
        }
    }

    async function getTrackSnapshot(trackId: string, targetUserId?: string, category: CarCategory = 'GT3'): Promise<TrackSnapshot | null> {
        const resolvedUserId = resolveTargetUserId(targetUserId)
        if (!resolvedUserId) return null

        await getOverviewSnapshot(resolvedUserId)

        const normalizedTrackId = normalizeTrackKey(trackId)
        const sessions = telemetry.sessions.value.filter((session) => trackMatches(session.meta.track, normalizedTrackId))
        const trackStat = telemetry.trackStats.value.find((stat) => trackMatches(stat.track, normalizedTrackId)) || null
        const bestsByGrip = await telemetry.getTrackBests(trackId, category, resolvedUserId)

        pushGatewayDiagnostic({
            source: 'mixed',
            action: 'getTrackSnapshot',
            targetUserId: resolvedUserId,
            details: {
                trackId: normalizedTrackId,
                sessionCount: sessions.length,
                category
            }
        })

        return {
            trackId,
            normalizedTrackId,
            sessions,
            trackStat,
            bestsByGrip
        }
    }

    function findBestLapFuel(fullSession: FullSession | null, bestTimeMs: number, isQualy: boolean): number | null {
        if (!fullSession || !bestTimeMs) return null
        const stints = fullSession?.stints || []
        for (const stint of stints) {
            // PIP-649: the class from the departure fuel, as the summary: a raw file saved before the fix keeps 'Qualify'.
            const stintType = stint.type === 'Qualify' || stint.type === 'Race'
                ? classifyStintTypeFromFuel(stintDepartureFuel(stint), fullSession.session_info?.session_type) : stint.type
            const stintIsQualy = stintType === 'Qualify'
            if (stintIsQualy !== isQualy) continue
            const laps = stint.laps || []
            for (const lap of laps) {
                if (lap.is_valid && !lap.has_pit_stop && lap.lap_time_ms === bestTimeMs) {
                    return lap.fuel_remaining ?? null
                }
            }
        }
        return null
    }

    async function getTrackDetailProjectionFallback(
        trackId: string,
        targetUserId: string | undefined,
        category: CarCategory,
        selectedGrip: string
    ): Promise<TrackDetailProjection | null> {
        const snapshot = await getTrackSnapshot(trackId, targetUserId, category)
        if (!snapshot) return null

        const visibleSessions = snapshot.sessions
            // eslint-disable-next-line @typescript-eslint/no-explicit-any -- TODO: add precise type
            .filter((session) => Number((session.summary as any)?.laps || 0) > 0)
            .filter((session) => sessionCarCategory(session) === category)
            .sort((a, b) => (b.meta.date_start || '').localeCompare(a.meta.date_start || ''))

        const metadata = resolveTrackMetadata(snapshot.normalizedTrackId || trackId)
        const bestFuelData = { qualyFuel: null as number | null, raceFuel: null as number | null }
        const gripBests = snapshot.bestsByGrip?.[selectedGrip] || {}
        const sessionsToFetch = new Map<string, Array<{ type: 'qualy' | 'race'; bestTime: number }>>()

        if (gripBests.bestQualySessionId && gripBests.bestQualy) {
            sessionsToFetch.set(gripBests.bestQualySessionId, [{ type: 'qualy', bestTime: gripBests.bestQualy }])
        }
        if (gripBests.bestRaceSessionId && gripBests.bestRace) {
            const existing = sessionsToFetch.get(gripBests.bestRaceSessionId) || []
            existing.push({ type: 'race', bestTime: gripBests.bestRace })
            sessionsToFetch.set(gripBests.bestRaceSessionId, existing)
        }

        await Promise.all(Array.from(sessionsToFetch.entries()).map(async ([sessionId, lookups]) => {
            const fullSession = await telemetry.fetchSessionFull(sessionId, targetUserId)
            if (!fullSession) return
            for (const lookup of lookups) {
                if (lookup.type === 'qualy') {
                    bestFuelData.qualyFuel = findBestLapFuel(fullSession, lookup.bestTime, true)
                } else {
                    bestFuelData.raceFuel = findBestLapFuel(fullSession, lookup.bestTime, false)
                }
            }
        }))

        return buildTrackDetailProjection({
            trackId: snapshot.normalizedTrackId,
            metadata,
            visibleSessions,
            selectedGrip,
            selectedCategory: category,
            recalculatedBestByGrip: snapshot.bestsByGrip,
            bestFuelData,
            formatLapTime,
            formatDriveTime,
            formatCarName,
            getSessionTypeLabel,
            currentTrackStat: snapshot.trackStat
        })
    }

    async function getTrackDetailProjection(
        trackId: string,
        targetUserId?: string,
        options: { category?: CarCategory; grip?: string } = {}
    ): Promise<TrackDetailProjection | null> {
        const resolvedUserId = resolveTargetUserId(targetUserId)
        if (gameId !== 'acc') return null
        const category = options.category || 'GT3'
        const selectedGrip = options.grip || 'Optimum'
        if (!canReadCloud()) return getTrackDetailProjectionFallback(trackId, targetUserId, category, selectedGrip)
        const scenarioId = startFirebaseScenario('page.trackDetail.projection', {
            targetUserId: resolvedUserId,
            trackId,
            category,
            grip: selectedGrip
        })
        try {
            if (!resolvedUserId) return null
            const normalizedTrackId = normalizeTrackKey(trackId)
            const cacheKey = `${resolvedUserId}:${gameId}:${normalizedTrackId}`
            let cached = trackDetailProjectionCache.get(cacheKey)
            if (!checkFirebaseCacheFreshness('gateway.trackDetail', cached?.cachedAt, ownerDataCacheTtlFor(resolvedUserId))) cached = undefined
            const generation = gatewayCacheGeneration
            if (!cached) {
                const [detailResult, trackBestResult] = await Promise.allSettled([
                    loadTrackDetailProjectionDoc(resolvedUserId, normalizedTrackId),
                    loadTrackBest(resolvedUserId, normalizedTrackId)
                ])
                const detail = detailResult.status === 'fulfilled' ? detailResult.value : null
                const trackBest = trackBestResult.status === 'fulfilled' ? trackBestResult.value : null
                if (detailResult.status === 'rejected' || trackBestResult.status === 'rejected') {
                    pushProjectionFallback(resolvedUserId, 'getTrackDetailProjection', {
                        reason: 'projection_read_failed',
                        trackId: normalizedTrackId,
                        detailError: detailResult.status === 'rejected' ? String(detailResult.reason?.message || detailResult.reason) : null,
                        trackBestError: trackBestResult.status === 'rejected' ? String(trackBestResult.reason?.message || trackBestResult.reason) : null
                    })
                    return await getTrackDetailProjectionFallback(trackId, targetUserId, category, selectedGrip)
                }
                if (!detail || Number(detail.schemaVersion || 0) !== TRACK_DETAIL_PROJECTION_SCHEMA_VERSION) {
                    pushProjectionFallback(resolvedUserId, 'getTrackDetailProjection', {
                        reason: 'missing_or_old_trackDetailProjection',
                        trackId: normalizedTrackId,
                        schemaVersion: detail?.schemaVersion || 0
                    })
                    return await getTrackDetailProjectionFallback(trackId, targetUserId, category, selectedGrip)
                }
                cached = { cachedAt: Date.now(), detail, trackBest }
                if (generation === gatewayCacheGeneration) trackDetailProjectionCache.set(cacheKey, cached)
            }

            const pendingSessions = await loadPendingLocalOverlay(resolvedUserId)
            const projection = buildTrackDetailFromProjectionDocument({
                detailDoc: cached.detail,
                trackBestDoc: cached.trackBest,
                trackId: normalizedTrackId,
                category,
                selectedGrip,
                pendingSessions
            })

            pushGatewayDiagnostic({
                source: pendingSessions.length > 0 ? 'mixed' : 'index_cache',
                action: 'getTrackDetailProjection.projectionFirst',
                targetUserId: resolvedUserId,
                details: {
                    trackId: normalizedTrackId,
                    category,
                    grip: selectedGrip,
                    pendingOverlayCount: pendingSessions.filter((session) => trackMatches(session.meta?.track, normalizedTrackId)).length
                }
            })

            return projection
        } finally {
            endFirebaseScenario(scenarioId)
        }
    }

    async function getSessionDetail(
        sessionId: string,
        targetUserId?: string,
        options: { isCoachAccess?: boolean; warmupSessions?: boolean } = {}
    ): Promise<FullSession | null> {
        const resolvedUserId = resolveTargetUserId(targetUserId)
        if (!resolvedUserId) return null

        const warmup = options.warmupSessions !== false
        if (warmup) {
            await telemetry.loadSessions(resolvedUserId, false, {
                sourceMode: 'auto',
                context: 'gateway_session_detail_warmup'
            })
        }

        const fullSession = await telemetry.fetchSessionFull(
            sessionId,
            resolvedUserId,
            options.isCoachAccess || false
        )

        pushGatewayDiagnostic({
            source: 'mixed',
            action: 'getSessionDetail',
            targetUserId: resolvedUserId,
            details: {
                sessionId,
                loaded: !!fullSession,
                warmup
            }
        })

        return fullSession
    }

    async function getSessionDetailViewModel(params: {
        sessionId: string
        externalUserId?: string
        targetUserId?: string | null
    }): Promise<SessionDetailViewModel> {
        const scenarioId = startFirebaseScenario('page.sessionDetail.viewModel', {
            sessionId: params.sessionId,
            targetUserId: params.externalUserId || params.targetUserId || currentUser.value?.uid || null,
            isCoachAccess: !!params.targetUserId && !params.externalUserId
        })
        try {
            const result = await loadSessionDetailViewModel({
                sessionId: params.sessionId,
                externalUserId: params.externalUserId,
                targetUserId: params.targetUserId,
                currentUser,
                currentUserDisplayName: userDisplayName.value || currentUser.value?.displayName || 'Tu',
                telemetryGateway: {
                    getSessionDetail
                }
            })

            return {
                sessionId: params.sessionId,
                userId: result.userIdToLoad,
                isShared: !!params.externalUserId,
                isCoachAccess: !!params.targetUserId && !params.externalUserId,
                isLoading: false,
                loadError: result.loadError,
                currentUserNickname: result.currentUserNickname,
                fullSession: result.fullSession
            }
        } finally {
            endFirebaseScenario(scenarioId)
        }
    }

    function clearGatewayDiagnostics(): void {
        globalGatewayDiagnostics.value = []
    }

    return {
        getOverviewSnapshot,
        getOverviewProjection,
        getSessionsPage,
        getVehicleHistory,
        getCommonHistoryOverview,
        getCommonOverviewProjection,
        findNewestOwnSession,
        getTrackSnapshot,
        getTracksOverviewProjection,
        getTrackDetailProjection,
        getSessionDetail,
        getSessionDetailViewModel,
        gatewayDiagnostics: computed(() => globalGatewayDiagnostics.value),
        clearGatewayDiagnostics,
        ...telemetry,
        pagerSessions: pager.sessions,
        pagerState: pager.state,
        pagerIsOnline: pager.isOnline,
        pagerError: pager.error,
        pagerLoadPage: pager.loadPage,
        pagerNextPage: pager.nextPage,
        pagerPrevPage: pager.prevPage
    }
}


