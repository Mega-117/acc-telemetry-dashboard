// @vitest-environment jsdom
import { mount, flushPromises } from '@vue/test-utils'
import { setLocale } from '~/i18n'
import { ref, inject, shallowRef, watch, defineComponent, h, Suspense } from 'vue'
import { beforeEach, expect, it, vi } from 'vitest'
import Page from '~/components/pages/PanoramicaPage.vue'
import { buildCommonOverviewProjection } from '~/services/projections/buildCommonOverviewProjection'

const mocks = vi.hoisted(() => ({ detail: vi.fn(), acc: vi.fn(), evo: vi.fn(), push: vi.fn() }))
const game = ref('acc'), owner = ref('qa'), cloudReady = ref(true), pilot = ref<unknown>(null)
vi.mock('~/composables/useFirebaseAuth', () => ({ useFirebaseAuth: () => ({ cloudSessionReady: cloudReady }) }))
vi.mock('~/services/ui/pagePreparation', () => ({ preparePage: async (work: () => Promise<unknown>) => ({ ok: true, value: await work() }), preparePageFonts: async () => {}, rememberPage: () => {}, rememberedPage: () => undefined }))
vi.mock('~/repositories/raceCalendarRepository', () => ({ loadRaceCalendarEvents: async () => [] }))
vi.mock('~/composables/useGameContext', () => ({ useGameContext: () => ({ consultedGame: game }) }))
vi.mock('~/composables/usePilotContext', () => ({ usePilotContext: () => pilot, useTargetUserId: () => owner }))
vi.mock('~/composables/useTelemetryGateway', () => ({ useTelemetryGateway: () => ({ getSessionDetail: mocks.detail, getOverviewProjection: mocks.acc, getCommonOverviewProjection: mocks.evo }) }))
vi.mock('vue-router', () => ({ useRouter: () => ({ push: mocks.push }) }))
const projection = (name: string) => ({ ...buildCommonOverviewProjection([], 'evo'), lastCar: { rawName: name, displayName: name, lastUsedDate: 'Oggi' },
  lastTrack: { id: 'Monza', name: 'Monza', bestQualy: '1:20.000' }, lastSession: { id: name } })
beforeEach(() => { pilot.value = null; game.value = 'acc'; owner.value = 'qa'; cloudReady.value = true; vi.clearAllMocks() })
const stubs = { LayoutPageContainer: { template: '<main><slot /></main>' }, UiResponsiveImage: true, OverviewUpcomingRacesCard: true, CardsActivityCard: true, NuxtLink: true }
it('offers the first lap guide only for an empty personal overview', async () => {
  const props = { prepared: { uid: 'qa', projection: null, events: [] } }
  const page = mount(Page, { props, global: { stubs } })
  await flushPromises()
  expect(page.find('.first-lap').exists()).toBe(true)
  expect(page.find('.performance-table').exists()).toBe(false)
  page.unmount()
  pilot.value = 'qa'
  const other = mount(Page, { props, global: { stubs } })
  await flushPromises()
  expect(other.find('.first-lap').exists()).toBe(false)
  other.unmount()
})
it('PIP-829 shows the last session first and only the times that exist', async () => {
  const p = projection('Ferrari 296')
  const prepared = { uid: 'qa', events: [], projection: { ...p, performanceColumns: undefined, lastSession: { id: 'last', bestQualy: '--:--.---', bestRace: '1:27.532', bestAvgRace: '--:--.---' }, lastTrack: { ...p.lastTrack, bestRace: '1:27.502', bestRaceGrip: 'Optimum' } } }
  const page = mount(Page, { props: { prepared: prepared as never }, global: { stubs } })
  await flushPromises()
  expect(page.find('.performance-table').exists()).toBe(false)
  expect(page.get('.drive-times').text()).toContain('1:27.532')
  expect(page.text()).not.toContain('1:27.502')
  expect(page.text()).not.toContain('--:--')
  page.unmount()
})
const fullDrive = (session_type: number) => ({
  session_info: { session_type, track: 'monza', car: 'ferrari', date_start: '2026-12-27', laps_total: 28,
    start_weather: 'No Rain', start_track_grip: 'Optimum', start_air_temp: 24, start_road_temp: 31, session_best_lap: 108332 },
  static_data: { sectorCount: 3 },
  stints: [{ fuel_start: 62, laps: Array.from({ length: 10 }, (_, i) => ({
    lap_time_ms: i === 0 ? 108332 : 109332, lap_number: i + 23, fuel_start: 24 - i,
    is_valid: true, track_grip_status: 'Optimum', sector_source: 'acc.udp', sectors_reliable: true,
    sector_times_ms: i ? [34000, 38000, 37332] : [35000, 37000, 36332],
  })) }],
})
it('PIP-829 pairs the fastest lap with lap fuel and pace with the clean sample and departure fuel', async () => {
  const race = fullDrive(2)
  race.stints[0].laps.push({ ...race.stints[0].laps[0], lap_time_ms: 150000 })
  mocks.detail.mockResolvedValueOnce(race)
  mocks.acc.mockResolvedValue(projection('race'))
  const page = mount(Page, { global: { stubs } })
  await flushPromises()
  expect(mocks.detail).toHaveBeenCalledWith('race', 'qa', { isCoachAccess: false, warmupSessions: false })
  expect(page.get('.drive-times').text()).toContain('Giro 23 · 24 L')
  expect(page.get('.drive-times').text()).toContain('1:49.232')
  expect(page.get('.drive-times').text()).toContain('10 giri · 62 L iniziali')
  expect(page.get('.drive-weather').text()).toContain('Asciutto')
  page.unmount()
})
it('PIP-829 qualifying shows only the ideal from reliable sectors, ignoring a late race', async () => {
  let finish!: (value: unknown) => void
  mocks.detail.mockReturnValueOnce(new Promise(resolve => { finish = resolve }))
  mocks.acc.mockResolvedValue(projection('old'))
  const page = mount(Page, { global: { stubs } })
  await flushPromises()
  const qual = fullDrive(1)
  qual.stints[0].laps.push({ ...qual.stints[0].laps[0], sectors_reliable: false, sector_times_ms: [100, 100, 100] })
  mocks.detail.mockResolvedValueOnce(qual)
  mocks.acc.mockResolvedValue(projection('new'))
  owner.value = 'second'
  await flushPromises()
  finish(fullDrive(2))
  await flushPromises()
  expect(page.get('.drive-times').text()).toContain('1:47.332')
  expect(page.get('.drive-times').text()).not.toContain('62 L')
  page.unmount()
  owner.value = 'qa'
})
it('PIP-829 hides a slower ideal and unknown grip, retaining details on a failed refresh', async () => {
  const qual = fullDrive(1)
  qual.session_info.start_track_grip = 'Unknown'
  qual.stints[0].laps[0].sectors_reliable = false
  mocks.detail.mockResolvedValueOnce(qual).mockRejectedValueOnce(new Error('offline'))
  mocks.acc.mockResolvedValue(projection('same'))
  const page = mount(Page, { global: { stubs } })
  await flushPromises()
  expect(page.get('.drive-times div:last-child strong').text()).toBe('—')
  expect(page.get('.drive-weather').text()).not.toContain('Asciutto')
  cloudReady.value = false
  await flushPromises()
  expect(page.get('.drive-times').text()).toContain('Giro 23 · 24 L')
  page.unmount()
})
it('PIP-829 selects the fastest stint even with low fuel and keeps its own lap count', async () => {
  const race = fullDrive(0)
  const laps = race.stints[0].laps.slice(0, 5).map(lap => ({ ...lap, lap_time_ms: 108500 }))
  race.stints.push({ fuel_start: 18, laps })
  mocks.detail.mockResolvedValueOnce(race)
  mocks.acc.mockResolvedValue({ ...projection('practice'), lastSession: { id: 'practice', bestAvgRace: '1:49.232' } })
  const page = mount(Page, { global: { stubs } })
  await flushPromises()
  const pace = page.get('.drive-times div:last-child')
  expect(pace.text()).toContain('Miglior passo')
  expect(pace.text()).toContain('1:48.500')
  expect(pace.text()).toContain('5 giri · 18 L iniziali')
  page.unmount()
})
it('PIP-829 shows recorded session pace when only four clean laps remain', async () => {
  const race = fullDrive(2)
  race.stints[0].laps.length = 5
  race.stints[0].laps[4].lap_time_ms = 148000
  for (const flags of [{ pit_out_lap: true }, { has_pit_stop: true }, { capture_partial: true }, { completeness: 'partial' }]) {
    race.stints[0].laps.push({ ...race.stints[0].laps[0], ...flags })
  }
  Object.assign(race.session_info, { avg_clean_lap: 109082 })
  mocks.detail.mockResolvedValueOnce(race)
  mocks.acc.mockResolvedValue(projection('short'))
  const page = mount(Page, { global: { stubs } })
  await flushPromises()
  const pace = page.get('.drive-times div:last-child')
  expect(pace.text()).toContain('Passo medio')
  expect(pace.text()).toContain('1:49.082')
  expect(pace.text()).not.toContain('iniziali')
  page.unmount()
})
const cloudReadyEvent = () => window.dispatchEvent(new CustomEvent('acc:telemetry-cache-invalidated', { detail: { uid: 'qa', scope: 'cloud-ready' } }))
// PIP-665: these checks read the Italian texts; the default would follow the system language.
setLocale('it')

it('PIP-555: preparata prima del cloud senza dati resta in caricamento, poi carica al cloud-ready', async () => {
  cloudReady.value = false
  mocks.acc.mockResolvedValue(projection('Dal cloud'))
  const wrapper = mount(Page, { props: { prepared: { uid: 'qa', projection: null, events: [], pending: true } }, global: { stubs } })
  await flushPromises()
  expect(wrapper.text()).toContain('Caricamento dati…')
  expect(wrapper.find('.first-lap').exists()).toBe(false)
  expect(wrapper.get('.last-drive').classes()).toContain('overview-placeholder')
  expect(mocks.acc).not.toHaveBeenCalled()
  cloudReady.value = true
  cloudReadyEvent()
  await flushPromises()
  expect(mocks.acc).toHaveBeenCalledTimes(1)
  expect(mocks.acc).toHaveBeenCalledWith('qa')
  expect(wrapper.text()).toContain('Dal cloud')
  expect(wrapper.find('.first-lap').exists()).toBe(false)
  wrapper.unmount()
})
it('PIP-555: il cloud e\' gia\' pronto quando la pagina si monta (evento perso): carica subito', async () => {
  cloudReady.value = true
  mocks.acc.mockResolvedValue(projection('Subito'))
  const wrapper = mount(Page, { props: { prepared: { uid: 'qa', projection: null, events: [], pending: true } }, global: { stubs } })
  await flushPromises()
  expect(mocks.acc).toHaveBeenCalledTimes(1)
  expect(wrapper.text()).toContain('Subito')
  cloudReadyEvent()
  await flushPromises()
  expect(mocks.acc).toHaveBeenCalledTimes(1)
  wrapper.unmount()
})
it('PIP-555: il cloud diventa pronto senza evento: la pagina si carica da sola, una volta', async () => {
  cloudReady.value = false
  mocks.acc.mockResolvedValue(projection('Da stato cloud'))
  const wrapper = mount(Page, { props: { prepared: { uid: 'qa', projection: null, events: [], pending: true } }, global: { stubs } })
  await flushPromises()
  expect(mocks.acc).not.toHaveBeenCalled()
  cloudReady.value = true
  await flushPromises()
  cloudReadyEvent()
  await flushPromises()
  expect(mocks.acc).toHaveBeenCalledTimes(1)
  expect(wrapper.text()).toContain('Da stato cloud')
  wrapper.unmount()
})
it('PIP-555: preparata con il cloud, un cloud-ready non la ricarica; una sync si\'', async () => {
  mocks.acc.mockResolvedValue(projection('Aggiornata'))
  const wrapper = mount(Page, { props: { prepared: { uid: 'qa', projection: projection('Preparata'), events: [] } }, global: { stubs } })
  await flushPromises()
  cloudReadyEvent()
  await flushPromises()
  expect(mocks.acc).not.toHaveBeenCalled()
  expect(wrapper.text()).toContain('Preparata')
  window.dispatchEvent(new CustomEvent('acc:telemetry-cache-invalidated', { detail: { uid: 'qa', scope: 'sync' } }))
  await flushPromises()
  expect(mocks.acc).toHaveBeenCalledTimes(1)
  expect(wrapper.text()).toContain('Aggiornata')
  wrapper.unmount()
})
it('uses one layout, clears another game immediately and rejects its late response', async () => {
  let resolveAcc!: (value: unknown) => void
  mocks.acc.mockImplementation(() => new Promise(resolve => { resolveAcc = resolve }))
  mocks.evo.mockResolvedValue({ ...projection('Ferrari EVO'), performanceColumns: [{ label: 'Qualifica', best: '1:20.000', session: '--:--.---' }] })
  const wrapper = mount(Page, { global: { stubs: { LayoutPageContainer: { template: '<main><slot /></main>' },
    UiResponsiveImage: true, OverviewUpcomingRacesCard: true, CardsActivityCard: true, NuxtLink: true } } })
  game.value = 'evo'
  await flushPromises()
  expect(mocks.evo).toHaveBeenCalledWith('qa', 'evo')
  expect(wrapper.get('.last-drive__identity').text()).toContain('Ferrari EVO')
  expect(wrapper.get('th[scope="row"]').text()).toBe('Storico vettura')
  expect(wrapper.get('th[scope="col"]').text()).toBe('Qualifica')
  resolveAcc(projection('ACC delayed'))
  await flushPromises()
  expect(wrapper.text()).not.toContain('ACC delayed')
  await wrapper.get('.last-drive__actions .rc-btn--primary').trigger('click')
  expect(mocks.push).toHaveBeenCalledWith('/sessioni/Ferrari%20EVO')
  mocks.acc.mockResolvedValue({ ...projection('ACC current'), performanceColumns: undefined })
  game.value = 'acc'
  await flushPromises()
  expect(wrapper.find('.drive-times').exists()).toBe(true)
  expect(wrapper.find('.performance-table').exists()).toBe(false)
  expect(wrapper.text()).not.toContain('Ferrari EVO')
  wrapper.unmount()
})
it('keeps exactly one overview mounted through route-level ACC/EVO switches', async () => {
  vi.stubGlobal('definePageMeta', () => {})
  vi.stubGlobal('inject', inject)
  vi.stubGlobal('shallowRef', shallowRef)
  vi.stubGlobal('watch', watch)
  vi.stubGlobal('useRuntimeConfig', () => ({ app: { baseURL: '/' } }))
  mocks.acc.mockResolvedValue(null)
  game.value = 'evo'
  const Route = (await import('~/pages/panoramica.vue')).default
  const wrapper = mount(defineComponent({ render: () => h(Suspense, null, { default: () => h(Route) }) }), {
    global: { stubs: { PagesPanoramicaPage: { template: '<div class="overview-instance">Overview</div>' }, LayoutPagePreparationError: true } },
  })
  await flushPromises()
  expect(wrapper.findAll('.overview-instance')).toHaveLength(1)
  game.value = 'acc'
  await flushPromises()
  expect(wrapper.findAll('.overview-instance')).toHaveLength(1)
  game.value = 'evo'
  await flushPromises()
  expect(wrapper.findAll('.overview-instance')).toHaveLength(1)
  wrapper.unmount()
  vi.unstubAllGlobals()
})
it('06/11: entrata con i dati della visita prima (stale) mostra subito quelli e poi carica i nuovi; un nuovo non viene mai ricoperto dal vecchio', async () => {
  cloudReady.value = true
  let resolveFresh: (p: unknown) => void = () => {}
  mocks.acc.mockImplementation(() => new Promise(r => { resolveFresh = r }))
  const wrapper = mount(Page, { props: { prepared: { uid: 'qa', projection: projection('Visita prima') as never, events: [], stale: true } }, global: { stubs } })
  await flushPromises()
  expect(wrapper.text()).toContain('Visita prima')
  expect(mocks.acc).toHaveBeenCalledTimes(1)
  resolveFresh(projection('Sessione nuova'))
  await flushPromises()
  expect(wrapper.text()).toContain('Sessione nuova')
  expect(wrapper.text()).not.toContain('Visita prima')
  wrapper.unmount()
})
it('06/11: entrata preparata (non stale) non ricarica', async () => {
  cloudReady.value = true
  mocks.acc.mockResolvedValue(projection('Altro'))
  const wrapper = mount(Page, { props: { prepared: { uid: 'qa', projection: projection('Preparata') as never, events: [] } }, global: { stubs } })
  await flushPromises()
  expect(mocks.acc).not.toHaveBeenCalled()
  expect(wrapper.text()).toContain('Preparata')
  wrapper.unmount()
})
it('PIP-737 spy: after the fast entry the reload notes changed and never older; an older session is the KO', async () => {
  const notes: unknown[] = []
  vi.stubGlobal('electronAPI', { noteFeatureUse: (n: unknown) => notes.push(n) })
  ;(window as unknown as { electronAPI: unknown }).electronAPI = { noteFeatureUse: (n: unknown) => notes.push(n) }
  cloudReady.value = true
  mocks.acc.mockResolvedValue(projection('2026_11_04T10_00_00_Monza'))
  const old = mount(Page, { props: { prepared: { uid: 'qa', projection: projection('2026_11_05T10_00_00_Monza') as never, events: [], stale: true } }, global: { stubs } })
  await flushPromises()
  expect(notes.at(-1)).toEqual({ event: 'overview.remembered', changed: 1, older: 1 })
  old.unmount()
  mocks.acc.mockResolvedValue(projection('2026_11_06T10_00_00_Monza'))
  const fresh = mount(Page, { props: { prepared: { uid: 'qa', projection: projection('2026_11_05T10_00_00_Monza') as never, events: [], stale: true } }, global: { stubs } })
  await flushPromises()
  expect(notes.at(-1)).toEqual({ event: 'overview.remembered', changed: 1, older: 0 })
  fresh.unmount()
  delete (window as unknown as { electronAPI?: unknown }).electronAPI
  vi.unstubAllGlobals()
})

it('PIP-797: iRacing builds its overview from this PC, counts sessions, has no track detail; ACC keeps hours and the button', async () => {
  const item = { sessionId: 'iracing_1', sessionToken: '1', fileName: '', laps: [],
    meta: { gameId: 'iracing', track: 'Lime Rock', trackVariant: 'GP', car: 'mx5', date_start: new Date().toISOString(), session_type: 2 },
    summary: { bestLap: 61000, best_race_ms: 61000 } }
  ;(window as unknown as { electronAPI: unknown }).electronAPI = { localGameListSessions: async () => [item] }
  mocks.acc.mockResolvedValue(projection('ACC'))
  const wrapper = mount(Page, { global: { stubs } })
  await flushPromises()
  expect(wrapper.find('.last-drive__actions .rc-btn:not(.rc-btn--primary)').exists()).toBe(true) // ACC: Dettaglio pista
  expect(wrapper.findComponent({ name: 'CardsActivityCard' }).attributes('count-sessions')).toBe('false')
  game.value = 'iracing'
  await flushPromises()
  expect(mocks.evo).not.toHaveBeenCalled()
  expect(wrapper.get('.last-drive__identity').text()).toContain('Lime Rock · GP')
  expect(wrapper.find('.last-drive__actions .rc-btn:not(.rc-btn--primary)').exists()).toBe(false) // no Dettaglio pista
  expect(wrapper.text()).toContain('Giro migliore')
  const card = wrapper.findComponent({ name: 'CardsActivityCard' })
  expect(card.attributes('count-sessions')).toBe('true')
  wrapper.unmount()
  // A coach on a pilot's page: this PC's iRacing sessions are never shown as the pilot's (Astra 13/12).
  pilot.value = { uid: 'pilot' }
  owner.value = 'pilot'
  const coach = mount(Page, { global: { stubs } })
  await flushPromises()
  expect(coach.get('.last-drive__identity').text()).not.toContain('Lime Rock')
  delete (window as unknown as { electronAPI?: unknown }).electronAPI
  coach.unmount()
})
