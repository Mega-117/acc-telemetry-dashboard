// @vitest-environment jsdom
// PIP-793 (Sol 13/12): a lap clicked in the Sessione tab reaches the Telemetria also the second time, and the header
// best is the same as the tab's (laps without stops).
import { describe, expect, it, vi } from 'vitest'
import { flushPromises, mount } from '@vue/test-utils'
import { setLocale } from '~/i18n'
import IracingSessionDetailPage from '~/components/pages/IracingSessionDetailPage.vue'
import IracingSessionOverview from '~/components/session-detail/IracingSessionOverview.vue'

setLocale('it')
const session = { sessionId: 'iracing_20261208_132700', sessionToken: '20261208_132700', fileName: 'x.ibt', summary: { bestLap: 60000 },
  meta: { track: 'Summit Point Raceway', car: 'Mazda MX-5 Cup', date_start: '2026-12-08T13:27:00', session_type: 0 },
  laps: [{ lap_number: 1, lap_time_ms: 60000, pit: true, file: 'a' }, { lap_number: 2, lap_time_ms: 84137, pit: false, file: 'b' }, { lap_number: 3, lap_time_ms: 85000, pit: false, file: 'c' }] }

describe('iRacing detail page (PIP-793)', () => {
  it('passes the clicked lap to the Telemetria every time', async () => {
    ;(window as any).electronAPI = { iracingListSessions: vi.fn(async () => [session]), iracingReadLap: vi.fn() }
    const seen: unknown[] = []
    // The panel's own watcher on initialLap, as the real panel has it.
    const panelStub = { props: ['initialLap'], template: '<div class="panel-stub" />', watch: { initialLap(v: unknown) { seen.push(v) } } }
    const view = mount(IracingSessionDetailPage, { props: { sessionId: session.sessionId },
      global: { stubs: { SessionAnalysisPanel: panelStub }, directives: { rcSwitch: {} } } })
    await flushPromises()
    expect(view.text()).toContain('miglior giro 1:24.137') // not the 1:00.000 pit lap
    const overview = view.findComponent(IracingSessionOverview)
    overview.vm.$emit('openLap', 3); await flushPromises()
    overview.vm.$emit('openLap', 3); await flushPromises()
    expect(seen.filter(v => v === 3)).toHaveLength(2)
    delete (window as any).electronAPI
  })
})
