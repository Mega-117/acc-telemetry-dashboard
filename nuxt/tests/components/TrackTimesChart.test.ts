// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { setLocale } from '~/i18n'
import { flushPromises, mount } from '@vue/test-utils'
import { ref } from 'vue'
import TrackTimesChart from '../../app/components/charts/TrackTimesChart.vue'
import TrackDetailPage from '../../app/components/pages/TrackDetailPage.vue'

const gateway = vi.hoisted(() => ({ getVehicleHistory: vi.fn() }))
vi.mock('~/composables/useTelemetryGateway', () => ({ useTelemetryGateway: () => gateway }))
vi.mock('~/composables/usePilotContext', () => ({ usePilotContext: () => ref(null) }))
vi.mock('~/composables/usePublicPath', () => ({ usePublicPath: () => ({ getPublicPath: (path: string) => path }) }))

vi.mock('vue-chartjs', () => ({ Line: { name: 'Line', props: ['data', 'options'], template: '<canvas />' } }))
const savedFilters = ref<Record<string, unknown>>({})
vi.stubGlobal('useState', (key: string, init: () => unknown) => key === 'track-history-filters' ? savedFilters : ref(init()))
const doc = (id: string, track: string, date: string, laps = 3, car = 'Ferrari') => ({sessionId: id, meta: { gameId: 'acc', track, car, date_start: date, session_type: 0 }, summary: { laps, lapsValid: laps, totalTime: 300000, best_race_ms: 114000 }})
const history = Array.from({ length: 20 }, (_, i) => ({
  sessionId: `2026_09_20T12_${String(i).padStart(2, '0')}_00_nurburgring`, date: '20 set', bestRace: i === 10 ? '2:41.500' : '1:54.000',
}))
beforeEach(() => { vi.useFakeTimers(); vi.setSystemTime(new Date(2026, 8, 24, 12)) })
afterEach(() => { savedFilters.value = {}; vi.useRealTimers() })

// PIP-665: these checks read the Italian texts; the default would follow the system language.
setLocale('it')

describe('TrackTimesChart controls and consumer data', () => {
  it('keeps the active GT4 filter from the track list and opens the last matching drive', async () => {
    savedFilters.value = { 'self:acc': { active: true, category: 'GT4', car: '' } }
    gateway.getVehicleHistory.mockResolvedValue([
      doc('other', 'imola', '2026-09-22T11:00:00'),
      doc('matching', 'imola', '2026-09-20T12:00:00', 3, 'Mercedes AMG GT4'),
    ])
    const w = mount(TrackDetailPage, { props: { trackId: 'imola' }, global: { stubs: { LayoutPageContainer: { template: '<main><slot /></main>' } } } })
    await flushPromises()
    expect((w.get('#track-category').element as HTMLSelectElement).value).toBe('GT4')
    expect(w.findAll('.session-row')).toHaveLength(1)
    await w.get('.last-visit').trigger('click')
    expect(w.emitted('go-to-session')?.at(-1)).toEqual(['matching', '/sessioni/matching'])
    w.unmount()
  })
  it('PIP-829 opens on every fuel load, the same records as the track list; a load without data goes back to all', async () => {
    const grip = { bestQualy: 99000, raceBestByFuelBucket: { '40-60': { timeMs: 101000, fuel: 45, date: '2026-09-19', sessionId: 'light' }, '100+': { timeMs: 103000, fuel: 110, date: '2026-09-19', sessionId: 'light' } },
      raceAvgByFuelBucket: { '60-80': { timeMs: 102500, fuel: 70, date: '2026-09-19', sessionId: 'light' } } }
    const light = doc('light', 'imola', '2026-09-19T12:00:00')
    const heavy = doc('heavy', 'imola', '2026-09-20T12:00:00', 3, 'Mercedes AMG GT4')
    gateway.getVehicleHistory.mockReset().mockResolvedValue([{ ...light, summary: { ...light.summary, best_by_grip: { Optimum: grip } } }, heavy])
    const w = mount(TrackDetailPage, { props: { trackId: 'imola' }, global: { stubs: { LayoutPageContainer: { template: '<main><slot /></main>' } } } })
    await flushPromises()
    const select = w.get('.race-reference-card__select').element as HTMLSelectElement
    const filters = w.get('.reference-filters')
    expect(filters.findAll('select').map(el => el.attributes('id'))).toEqual(['track-grip', 'track-fuel'])
    expect(filters.get('label[for="track-fuel"]').text()).toContain('Carburante')
    const qualy = w.get('.best-reference-card--qualy').text()
    expect(select.value).toBe('all')
    expect([...select.options].map(o => o.text)).toEqual(['Tutti', '40-60L', '60-80L', '80-100L', '100+L'])
    expect(w.find('.race-reference-card--empty').exists()).toBe(false)
    expect(w.get('.race-reference-metric--best').text()).toContain('1:41.000')
    expect(w.get('.race-reference-metric--avg').text()).toContain('1:42.500')
    await w.get('.race-reference-metric--best').trigger('click')
    expect(w.emitted('go-to-session')?.at(-1)).toEqual(['light', '/sessioni/light'])
    await w.get('.race-reference-card__select').setValue('100+')
    expect(w.get('.best-reference-card--qualy').text()).toBe(qualy)
    expect(w.get('.race-reference-metric--best').text()).toContain('1:43.000')
    // The Fast records do not have that load: back to all instead of an empty box.
    await w.get('#track-grip').setValue('Fast')
    await flushPromises()
    expect((w.get('.race-reference-card__select').element as HTMLSelectElement).value).toBe('all')
    w.unmount()
  })
  it('paginates nonempty track sessions newest first, groups days and resets when category changes', async () => {
    const rows = Array.from({ length: 27 }, (_, i) => ({
      id: `s${i}`, date: i < 26 ? '2026-09-20' : '2026-09-21',
      time: `12:${String(i).padStart(2, '0')}`, type: 'practice', car: 'Ferrari', laps: 3, stints: 1,
    }))
    gateway.getVehicleHistory.mockReset().mockResolvedValue([...rows.map(r => doc(r.id, 'imola', `${r.date}T${r.time}:00`)), doc('empty', 'imola', '2026-09-20T12:00:00', 0), doc('gt4', 'imola', '2026-09-20T12:00:00', 3, 'Mercedes AMG GT4')])
    HTMLElement.prototype.scrollTo = vi.fn()
    const wrapper = mount(TrackDetailPage, { props: { trackId: 'imola' }, global: { stubs: { LayoutPageContainer: { template: '<main data-page-scroll><slot /></main>' } } } })
    await flushPromises()
    expect(wrapper.findAll('.session-row')).toHaveLength(25)
    expect(wrapper.find('.session-track').exists()).toBe(false)
    expect(wrapper.findAll('thead th')).toHaveLength(14)
    expect(wrapper.get('.session-open').text()).toBe('Ferrari')
    expect(wrapper.findAll('caption').map(x => x.text())).toEqual(['21 SETTEMBRE 2026', '20 SETTEMBRE 2026'])
    expect(wrapper.get('.session-open').attributes('href')).toBe('/sessioni/s26')
    expect(wrapper.findAll('.session-open')[1]!.attributes('href')).toBe('/sessioni/s25')
    expect(wrapper.get('.pagination').text()).toContain('28 sessioni · Pagina 1 di 2')
    await wrapper.get('[aria-label="Pagina successiva"]').trigger('click')
    await flushPromises()
    // All categories includes the GT4 alongside the 27 non-empty Ferrari sessions.
    expect(wrapper.findAll('.session-row')).toHaveLength(3)
    expect(wrapper.get('.session-open').attributes('href')).toBe('/sessioni/s1')
    expect(wrapper.get('.last-visit').text()).toContain('Ferrari')
    await wrapper.get('.last-visit').trigger('click')
    expect(wrapper.emitted('go-to-session')?.at(-1)).toEqual(['s26', '/sessioni/s26'])
    expect(gateway.getVehicleHistory).toHaveBeenCalledTimes(1)
    await wrapper.get('#track-car').setValue('Ferrari')
    await flushPromises()
    expect(wrapper.get('#track-car').findAll('option').map(o => o.text())).toContain('Ferrari')
    await wrapper.get('#track-category').setValue('GT4')
    await flushPromises()
    expect(wrapper.findAll('.session-row')).toHaveLength(1)
    expect((wrapper.get('#track-car').element as HTMLSelectElement).value).toBe('')
    expect(wrapper.get('.session-open').attributes('href')).toBe('/sessioni/gt4')
    await wrapper.get('.last-visit').trigger('click')
    expect(wrapper.emitted('go-to-session')?.at(-1)).toEqual(['gt4', '/sessioni/gt4'])
    expect(gateway.getVehicleHistory).toHaveBeenCalledTimes(1)
    wrapper.unmount()
  })
  it('defaults to 30 days and Focus; exposes the original outside value and restores it with one click', async () => {
    const wrapper = mount(TrackTimesChart, { props: { history } })
    expect((wrapper.get('select').element as HTMLSelectElement).value).toBe('30')
    expect(wrapper.get('button[aria-pressed="true"]').text()).toBe('Focus')
    expect(wrapper.find('.track-times__notice').exists()).toBe(false)
    expect(wrapper.find('details').exists()).toBe(false)
    let chart = wrapper.findComponent({ name: 'Line' })
    expect(chart.props('data').datasets[2].pointRadius.every((radius: number) => radius === 0)).toBe(true)
    expect(chart.props('data').datasets[2].data[10].y).toBe(null)
    expect(chart.props('data').datasets[3].data[0].original).toBe(161.5)
    await wrapper.get('.track-times__toggle button:last-child').trigger('click')
    chart = wrapper.findComponent({ name: 'Line' })
    expect(wrapper.find('details').exists()).toBe(false)
    expect(wrapper.get('button[aria-pressed="true"]').text()).toBe('Completa')
    expect(chart.props('data').datasets[2].data[10].y).toBe(161.5)
    await wrapper.findAll('button')[0]!.trigger('click')
    expect(chart.props('data').datasets[3].data[0].original).toBe(161.5)
    wrapper.unmount()
  })
  it('handles empty recent periods and offers available history, with markers for sparse points', async () => {
    const wrapper = mount(TrackTimesChart, { props: { history: [{ ...history[0]!, dateStart: '2026-01-01T12:00:00' }] } })
    expect(wrapper.text()).toContain('Nessun tempo disponibile nel periodo selezionato')
    expect(wrapper.find('canvas').exists()).toBe(false)
    await wrapper.get('.track-times__empty button').trigger('click')
    expect((wrapper.get('select').element as HTMLSelectElement).value).toBe('all')
    expect(wrapper.text()).not.toContain('fino a 200 sessioni')
    expect(wrapper.findComponent({ name: 'Line' }).props('data').datasets[2].pointRadius).toEqual([3])
    wrapper.unmount()
  })
  it('changes only presentation state, reacts to incoming data and represents loading and truly empty data', async () => {
    const wrapper = mount(TrackTimesChart, { props: { history, loading: true } })
    expect(wrapper.text()).toContain('Caricamento tempi')
    await wrapper.setProps({ loading: false })
    await wrapper.get('select').setValue('90')
    expect(wrapper.findComponent({ name: 'Line' }).props('data').datasets[2].data).toHaveLength(20)
    await wrapper.setProps({ history: [] })
    await wrapper.get('select').setValue('all')
    expect(wrapper.text()).toContain('Nessun tempo disponibile.')
    expect(wrapper.emitted('update:history')).toBeUndefined()
    expect(history[10]?.bestRace).toBe('2:41.500')
    wrapper.unmount()
  })
  it('reports undated sessions instead of silently including them in recent periods', () => {
    const wrapper = mount(TrackTimesChart, { props: { history: [{ sessionId: 'unknown', date: '20 set', bestQualy: '1:54.000' }] } })
    expect(wrapper.text()).toContain('1 sessione senza data completa')
    wrapper.unmount()
  })
  it('keeps an isolated ordinary point visible between two clipped times in a dense series', () => {
    const data = history.map((point, i) => ({ ...point, bestRace: i === 9 || i === 11 ? '2:41.500' : '1:54.000' }))
    const wrapper = mount(TrackTimesChart, { props: { history: data } })
    const radii = wrapper.findComponent({ name: 'Line' }).props('data').datasets[2].pointRadius
    expect(radii[10]).toBe(3)
    expect(radii[0]).toBe(0)
    wrapper.unmount()
  })
  it('wires real page data without refetching or changing cards/list when chart controls change', async () => {
    gateway.getVehicleHistory.mockReset().mockResolvedValue([doc('session-link', 'nurburgring', '2026-09-20T12:00:00')])
    const wrapper = mount(TrackDetailPage, { props: { trackId: 'nurburgring' }, global: { stubs: { LayoutPageContainer: { template: '<main><slot /></main>' } } } })
    await flushPromises()
    expect(gateway.getVehicleHistory).toHaveBeenCalledTimes(1)
    const header = wrapper.get('.track-header-activity').text()
    const sessions = wrapper.get('.sessions-list').text()
    const cards = wrapper.get('aside').text()
    await wrapper.get('[aria-label="Periodo del grafico"]').setValue('7')
    await wrapper.get('.track-times__toggle button:last-child').trigger('click')
    await flushPromises()
    expect(gateway.getVehicleHistory).toHaveBeenCalledTimes(1)
    expect(wrapper.get('.track-header-activity').text()).toBe(header)
    expect(wrapper.get('.sessions-list').text()).toBe(sessions)
    expect(wrapper.get('aside').text()).toBe(cards)
    expect(wrapper.get('.session-open').attributes('href')).toBe('/sessioni/session-link')
    await wrapper.get('.session-open').trigger('click')
    expect(wrapper.emitted('go-to-session')).toEqual([['session-link', '/sessioni/session-link']])
    wrapper.unmount()
  })
})
