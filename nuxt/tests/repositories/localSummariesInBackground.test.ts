// @vitest-environment jsdom
// PIP-728 (owner 21/12): the session list never waits for the local summary refresh (565 ms measured in the desktop
// app with nothing to change); a real rewrite reloads the lists afterwards.
import { afterEach, describe, expect, it, vi } from 'vitest'

const reprocess = vi.fn()
vi.mock('~/utils/localCanonicalSummary', () => ({ ensureLocalTelemetrySummariesCanonical: () => reprocess() }))
const invalidate = vi.fn()

const { LOCAL_SUMMARIES_REWRITTEN, loadLocalTelemetrySessions, refreshLocalSummariesInBackground } = await import('~/repositories/telemetryLocalRepository')
window.addEventListener(LOCAL_SUMMARIES_REWRITTEN, (e) => invalidate((e as CustomEvent).detail))

const session = { ownerId: 'pilot', session_info: { date_start: '2026-12-19T15:06:32', track: 'donington', game: 'acc' }, laps: [] }
const api = { getTelemetryFiles: vi.fn(async () => [{ name: 'session_a.json' }]), readFile: vi.fn(async () => session), getRegistry: vi.fn(async () => ({})) }

afterEach(() => { reprocess.mockReset(); invalidate.mockReset() })

describe('local summaries refreshed in the background', () => {
  it('the list comes back while the refresh is still running', async () => {
    let finish!: (v: unknown) => void
    reprocess.mockReturnValue(new Promise((r) => { finish = r }))
    const list = await loadLocalTelemetrySessions({ electronAPI: api, ownerId: 'pilot', isOnline: false })
    expect(list).toHaveLength(1)
    expect(reprocess).toHaveBeenCalledOnce()
    finish({ ok: true, updated: 0 })
  })
  it('a real rewrite reloads the lists of that pilot; nothing rewritten, nothing reloaded', async () => {
    reprocess.mockResolvedValueOnce({ ok: true, updated: 2 })
    refreshLocalSummariesInBackground('pilot')
    await vi.waitFor(() => expect(invalidate).toHaveBeenCalledWith({ uid: 'pilot' }))
    reprocess.mockResolvedValueOnce({ ok: true, updated: 0 })
    refreshLocalSummariesInBackground('pilot')
    await new Promise((r) => setTimeout(r, 0))
    expect(invalidate).toHaveBeenCalledTimes(1)
  })
  it('a failed refresh is quiet: the files keep their summaries', async () => {
    reprocess.mockRejectedValueOnce(new Error('helper down'))
    expect(() => refreshLocalSummariesInBackground('pilot')).not.toThrow()
    await new Promise((r) => setTimeout(r, 0))
    expect(invalidate).not.toHaveBeenCalled()
  })
})
