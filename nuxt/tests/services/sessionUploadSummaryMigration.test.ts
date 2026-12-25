import { beforeEach, describe, expect, it, vi } from 'vitest'
import { BEST_RULES_VERSION, generateSessionId } from '~/utils/sessionParser'
import {
  calculateContentHash, calculateRawDataHash, calculateSummaryHash, createSessionUploadService,
  type RegistryCacheEntry
} from '~/services/sync/sessionUploadService'

const batch = vi.hoisted(() => ({
  set: vi.fn(), update: vi.fn(), delete: vi.fn(), commit: vi.fn(async () => {})
}))
vi.mock('firebase/firestore', () => ({
  collection: (_db: unknown, path: string) => path,
  doc: (parent: unknown, path: string) => typeof parent === 'string' ? `${parent}/${path}` : path,
  serverTimestamp: () => ({ serverTimestamp: true })
}))
vi.mock('~/composables/useFirebaseTracker', () => ({ trackedWriteBatch: () => batch }))

beforeEach(() => { vi.clearAllMocks() })

function recording(lapTime = 137000) {
  return {
    ownerId: 'pilot-a',
    session_info: { track: 'spa', car_model: 'amr_v8_vantage_gt3', date_start: '2026-09-08T00:00:00Z', session_type: 2, laps_total: 1 },
    stints: [{ laps: [{ lap_time_ms: lapTime, is_valid: true }] }],
    summaryRulesVersion: BEST_RULES_VERSION,
    summary: {
      best_rules_version: BEST_RULES_VERSION, laps: 1, lapsValid: 1, bestLap: 137000,
      avgCleanLap: 137000, totalTime: 137000, stintCount: 1
    }
  }
}

describe('calculateRawDataHash', () => {
  it('ignora il solo summary', async () => {
    const raw = recording()
    const changed = { ...raw, summary: { ...raw.summary, bestLap: 138000 } }
    expect(await calculateRawDataHash(changed)).toBe(await calculateRawDataHash(raw))
  })

  it('ignora la sola summaryRulesVersion alla radice', async () => {
    const raw = recording()
    const changed = { ...raw, summaryRulesVersion: BEST_RULES_VERSION - 1 }
    expect(await calculateRawDataHash(changed)).toBe(await calculateRawDataHash(raw))
  })

  it('ignora l’ordine delle chiavi alla radice e nei dati annidati', async () => {
    const raw = recording()
    const reverse = (obj: object) => Object.fromEntries(Object.entries(obj).reverse())
    const hash = await calculateRawDataHash(raw)
    expect(await calculateRawDataHash(reverse(raw))).toBe(hash)
    expect(await calculateRawDataHash({ ...raw, session_info: reverse(raw.session_info) })).toBe(hash)
  })

  it('distingue un millisecondo di differenza nel giro anche a riepilogo invariato', async () => {
    const changed = recording(137001)
    expect(await calculateRawDataHash(changed)).not.toBe(await calculateRawDataHash(recording()))
  })
})

type UploadOptions = {
  sameFile?: boolean
  rootVersion?: number
  rootVersionOnly?: boolean
  knownCloud?: boolean
  legacy?: boolean
  emptyCloudHash?: boolean
  registry?: Partial<RegistryCacheEntry>
}

async function upload(previous: ReturnType<typeof recording>, options: UploadOptions = {}) {
  const local = recording()
  const text = JSON.stringify(local)
  const oldText = options.sameFile ? text : JSON.stringify(previous, null, 2)
  const chunkSize = text.length
  const chunks = {
    rawChunkCount: Math.ceil(oldText.length / chunkSize),
    rawSizeBytes: oldText.length,
    rawEncoding: 'json-string-v1'
  }
  const summary: Partial<typeof previous.summary> = { ...previous.summary }
  if (options.rootVersionOnly) delete summary.best_rules_version
  const existing = {
    ...chunks, version: 7, summary, summaryRulesVersion: options.rootVersion ?? previous.summaryRulesVersion, isPublic: true,
    fileHash: options.emptyCloudHash ? '' : await calculateContentHash(oldText),
    ...(!options.legacy && { rawDataHash: await calculateRawDataHash(previous) }),
    summaryHash: await calculateSummaryHash(summary)
  }
  const registry: Record<string, RegistryCacheEntry> = {}
  if (options.registry || options.knownCloud) {
    const { date_start, track } = previous.session_info
    const sessionId = generateSessionId(date_start, track)
    registry['spa.json'] = {
      uploadedBy: previous.ownerId, sessionId,
      fileHash: existing.fileHash, mtime: 1, size: oldText.length, uploadedAt: date_start,
      ...(options.knownCloud && {
        cloud: {
          ...chunks, sessionId, fileHash: existing.fileHash, rawDataHash: existing.rawDataHash!,
          summaryRulesVersion: existing.summaryRulesVersion, sessionVersion: existing.version
        }
      }),
      ...options.registry
    }
  }
  const getExistingSession = vi.fn(async () => existing)
  const listExistingChunks = vi.fn(async () => Array.from({ length: chunks.rawChunkCount },
    (_, i) => ({ id: String(i), ref: `rawChunks/${i}` })))
  const service = createSessionUploadService({
    db: {}, chunkSize, getExistingSession, listExistingChunks,
    loadRegistryCache: async () => registry, canSkipViaRegistry: () => false
  })
  const result = await service.uploadOrUpdateSession(local, text, 'spa.json', local.ownerId)
  expect(result).toMatchObject({ status: 'updated', sessionId: expect.any(String) })
  const path = `users/${local.ownerId}/sessions/${result.sessionId}`
  if (options.knownCloud) expect(getExistingSession).not.toHaveBeenCalled()
  const fields = {
    fileHash: await calculateContentHash(text), rawDataHash: await calculateRawDataHash(local),
    summaryHash: await calculateSummaryHash(local.summary), summary: local.summary,
    summaryRulesVersion: BEST_RULES_VERSION, version: 8
  }
  expect(result.cloudState).toMatchObject({ fileHash: fields.fileHash, rawDataHash: fields.rawDataHash })
  return { result, path, chunks, listExistingChunks, fields, text, existing }
}

function olderRules(lapTime = 137000) {
  const previous = recording(lapTime)
  previous.summaryRulesVersion--
  previous.summary.best_rules_version--
  return previous
}

describe('migrazione delle regole del riepilogo ACC', () => {
  it.each([
    { scenario: 'testo diverso', sameFile: false },
    { scenario: 'riepilogo vecchio con versione corrente alla radice', sameFile: false, rootVersion: BEST_RULES_VERSION },
    { scenario: 'versione solo alla radice', sameFile: false, rootVersionOnly: true },
    { scenario: 'stato cloud nel registro', sameFile: false, knownCloud: true },
    { scenario: 'file identico', sameFile: true },
    { scenario: 'senza rawDataHash, registro coerente', sameFile: false, legacy: true, registry: {} }
  ])('aggiorna solo la sessione con regole vecchie: $scenario', async (options) => {
    const { sameFile } = options
    const { result, path, chunks, listExistingChunks, fields, text, existing } = await upload(olderRules(), options)
    expect(existing.fileHash === fields.fileHash).toBe(sameFile)
    if (!sameFile) {
      expect(chunks.rawChunkCount).toBeGreaterThan(1)
      expect(chunks.rawSizeBytes).not.toBe(text.length)
    }
    expect(result).toMatchObject({
      reason: 'summary_rules_migration',
      cloudState: { ...chunks, summaryRulesVersion: BEST_RULES_VERSION, sessionVersion: 8 }
    })
    expect(listExistingChunks).not.toHaveBeenCalled()
    expect(batch.delete).not.toHaveBeenCalled()
    expect(batch.update).not.toHaveBeenCalled()
    expectSessionWrite(path, { ...chunks, ...fields })
    expect(batch.set).toHaveBeenCalledOnce()
    const [, data, optionsWritten] = batch.set.mock.calls[0]!
    expect(data).not.toHaveProperty('isPublic')
    expect(optionsWritten.mergeFields).not.toContain('isPublic')
    expect(batch.commit).toHaveBeenCalledOnce()
  })

  it.each([
    { scenario: 'giro diverso con regole vecchie', previous: olderRules(137001), options: {} },
    { scenario: 'giro diverso anche con registro coerente', previous: olderRules(137001), options: { registry: {} } },
    { scenario: 'regole correnti solo alla radice', previous: recording(), options: { rootVersionOnly: true } },
    { scenario: 'riepilogo diverso con regole correnti', previous: recording(), options: {} }
  ])('riscrive i dati: $scenario', async ({ previous, options }) => {
    previous.summary.bestLap = 137001
    await expectRewrite(previous, options)
  })

  it.each([
    { scenario: 'registro assente', registry: undefined },
    { scenario: 'altro utente', registry: { uploadedBy: 'pilot-b' } },
    { scenario: 'altra sessione', registry: { sessionId: 'altra' } },
    { scenario: 'altro file', registry: { fileHash: 'altro' } },
    { scenario: 'impronte entrambe vuote', registry: { fileHash: '' }, emptyCloudHash: true }
  ])('senza rawDataHash riscrive i dati: $scenario', async (options) => {
    await expectRewrite(olderRules(), { legacy: true, ...options })
  })
})

function expectSessionWrite(path: string, fields: Record<string, unknown>) {
  expect(batch.set).toHaveBeenCalledWith(path, expect.objectContaining(fields),
    expect.objectContaining({ mergeFields: expect.arrayContaining(Object.keys(fields)) }))
}

async function expectRewrite(previous: ReturnType<typeof recording>, options: UploadOptions) {
  const { result, path, text, fields, listExistingChunks } = await upload(previous, options)
  expect(listExistingChunks).toHaveBeenCalledOnce()
  expect(result.reason).not.toBe('summary_rules_migration')
  expectSessionWrite(path, { ...fields, rawChunkCount: 1, rawSizeBytes: text.length })
  expect(batch.set).toHaveBeenCalledWith(`${path}/rawChunks/0`, expect.objectContaining({ chunk: text }), expect.anything())
  expect(batch.delete).toHaveBeenCalledWith('rawChunks/1')
  expect(batch.commit).toHaveBeenCalledOnce()
}
