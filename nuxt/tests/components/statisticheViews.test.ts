// @vitest-environment jsdom
import { flushPromises, mount } from '@vue/test-utils'
import { ref } from 'vue'
import { expect, it, vi } from 'vitest'
import { setLocale } from '~/i18n'
import Page from '~/components/pages/StatistichePage.vue'

vi.mock('~/composables/usePilotContext', () => ({ usePilotContext: () => ref('pilot'), useTargetUserId: () => ref('pilot') }))
vi.mock('~/composables/useHeaderBack', () => ({ useHeaderBack: () => ref(false) }))
vi.mock('~/composables/useTelemetryGateway', () => ({ useTelemetryGateway: () => ({ getVehicleHistory: async () => [
  { sessionId: 'a', meta: { track: 'monza', car: 'ferrari_296_gt3', date_start: new Date().toISOString(), session_type: 0 }, summary: { laps: 4, lapsValid: 3, totalTime: 600000, bestLap: 107000 } }] }) }))
vi.mock('~/repositories/statsRepository', () => ({ refreshOwnStats: vi.fn(), loadStatsSummary: async () => ({ schemaVersion: 3, sectorsRule: 2, updatedAt: '', counted: { a: 3 }, cloudReads: { day: '', count: 0 },
  combos: { 'monza|ferrari296gt3': { track: 'monza', car: 'ferrari_296_gt3', sessions: 1, lastDate: '2026-12-01', bestLapMs: 107000, bestSectorsMs: [35000, 37000, 36000], byAir: {}, byGrip: {} } } }) }))
setLocale('it')

it('PIP-829 splits the page in three views, keeps the filters between them and never shows a slower ideal lap', async () => {
  const w = mount(Page, { global: { stubs: { LayoutPageContainer: { template: '<main><slot /></main>' },
    StatsTrendCards: { template: '<i class="trend" />' }, StatsDrivingCalendar: { template: '<i class="calendar" />' },
    StatsPersonalRecords: { template: '<i class="records" />' }, StatsProgressChart: { template: '<i class="progress" />' } } } })
  await flushPromises()
  const shown = () => ['.trend', '.calendar', '#stats-time', '.records', '.progress', '#stats-compare', '#stats-sectors', '#stats-conditions'].filter(s => w.find(s).exists())
  const tabs = w.findAll('[role="tab"]')
  expect(tabs.map(x => x.text())).toEqual(['Attività', 'Record', 'Analisi'])
  expect(shown()).toEqual(['.trend', '.calendar', '#stats-time'])
  await w.get('.stats__toggle').trigger('click')
  expect(w.get('#stats-extra').classes()).toContain('is-open')
  await w.findAll('select')[1]!.setValue('monza')
  await tabs[1]!.trigger('click')
  expect(shown()).toEqual(['.records', '.progress'])
  // The records are of all time: the filters do not act there.
  expect(w.get('.stats__filters').attributes('inert')).toBeDefined()
  await tabs[2]!.trigger('click')
  expect(w.find('.stats__pair').exists()).toBe(false)
  expect(w.findAll('details').map(d => d.element.open)).toEqual([true, false, false])
  await w.get('#stats-sectors').trigger('click')
  expect(w.get('#stats-sectors').element.parentElement?.hasAttribute('open')).toBe(true)
  expect(shown()).toEqual(['#stats-compare', '#stats-sectors', '#stats-conditions'])
  expect((w.findAll('select')[1]!.element as HTMLSelectElement).value).toBe('monza')
  expect(w.get('#stats-sectors ~ .stats-list tbody tr').findAll('td').slice(4).map(x => x.text())).toEqual(['–', '1:47.000', '–'])
  w.unmount()
})

it('keeps totals and records on touch screens without the calendar or progress chart', async () => {
  vi.stubGlobal('matchMedia', () => ({ matches: true }))
  const w = mount(Page, { global: { stubs: {
    LayoutPageContainer: { template: '<main><slot /></main>' },
    StatsTrendCards: { template: '<i class="trend" />' }, StatsDrivingCalendar: { template: '<i class="calendar" />' },
    StatsPersonalRecords: { template: '<i class="records" />' }, StatsProgressChart: { template: '<i class="progress" />' },
  } } })
  try {
    await flushPromises()
    expect(w.find('.trend').exists()).toBe(true)
    expect(w.find('.weeks, .calendar').exists()).toBe(false)
    await w.findAll('[role="tab"]')[1]!.trigger('click')
    expect(w.find('.records').exists()).toBe(true)
    expect(w.find('.progress').exists()).toBe(false)
  } finally {
    w.unmount()
    vi.unstubAllGlobals()
  }
})
