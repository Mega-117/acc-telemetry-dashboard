// @vitest-environment jsdom
import { flushPromises, mount } from '@vue/test-utils'
import { setLocale } from '~/i18n'
import { ref } from 'vue'
import { afterEach, describe, expect, it, vi } from 'vitest'
import TrackCar from '~/components/cards/TrackCar.vue'
import { useCarLogo } from '~/composables/useCarLogo'
import PistePage from '~/components/pages/PistePage.vue'
import { useGameContext } from '~/composables/useGameContext'

const mock = vi.hoisted(() => ({ load: vi.fn() }))
vi.mock('~/composables/useTelemetryGateway', () => ({ useTelemetryGateway: () => ({ getVehicleHistory: mock.load }) }))
vi.mock('~/composables/usePilotContext', () => ({ usePilotContext: () => ref('pilot') }))
vi.mock('~/composables/usePublicPath', () => ({ usePublicPath: () => ({ getPublicPath: (path: string) => path }) }))
vi.stubGlobal('useState', (_key: string, init: () => unknown) => ref(init()))
const row = (id: string, game: string, track: string) => ({ sessionId: id, meta: { gameId: game, track, car: 'Ferrari', date_start: '2026-09-25', session_type: 0 }, summary: { laps: 1 } })
let wrapper: ReturnType<typeof mount> | undefined
afterEach(() => { wrapper?.unmount(); vi.clearAllMocks() })

// PIP-665: these checks read the Italian texts; the default would follow the system language.
setLocale('it')

describe('Piste racing grid', () => {
  it('discards old-game responses after switching while a load is pending', async () => {
    useGameContext().selectGame('acc')
    let oldResult!: (value: any) => void
    mock.load.mockImplementationOnce(() => new Promise(resolve => { oldResult=resolve }))
      .mockResolvedValueOnce([row('evo', 'evo', 'Monza')])
    wrapper=mount(PistePage,{global:{stubs:{LayoutPageContainer:{template:'<main><slot /></main>'}}}})
    useGameContext().selectGame('evo')
    await flushPromises()
    oldResult([row('acc', 'acc', 'OLD ACC')])
    await flushPromises()
    expect(wrapper.text()).toContain('Monza')
    expect(wrapper.text()).not.toContain('OLD ACC')
    wrapper.unmount()
    useGameContext().selectGame('acc')
  })
  it('hydrates filter data even when route preparation supplied cards', () => {
    mock.load.mockResolvedValue([])
    wrapper = mount(PistePage, { props: { initialTracks: [{ id: 'spa', name: 'Spa', sessions: 0 }] as any }, global: { stubs: { LayoutPageContainer: { template: '<main><slot /></main>' } } } })
    expect(wrapper.text()).toContain('Spa')
    expect(mock.load).toHaveBeenCalledTimes(1)
  })
  it('keeps played and unplayed cards accessible and opens the existing track route', async () => {
    mock.load.mockResolvedValue([
      row('imola-session', 'acc', 'imola'),
    ])
    wrapper = mount(PistePage, { global: { stubs: { LayoutPageContainer: { template: '<main><slot /></main>' } } } })
    await flushPromises()
    expect(wrapper.text()).toMatch(/1 piste visitate su \d+ totali/)
    expect(wrapper.findAll('.track-card').length).toBeGreaterThan(10)
    expect(wrapper.find('.view-toggle').exists()).toBe(false)
    expect(wrapper.find('.tracks-list').exists()).toBe(false)
    expect(wrapper.find('h1').exists()).toBe(false)
    const empty = wrapper.get('a[href="/piste/spa"]')
    expect(empty.classes()).toContain('track-card--unplayed')
    expect(wrapper.get('a[href="/piste/imola"]').classes()).not.toContain('track-card--unplayed')
    expect(empty.attributes('aria-label')).toBe('Dettaglio pista Spa-Francorchamps')
    await empty.trigger('click')
    expect(wrapper.emitted('go-to-track')).toEqual([['spa']])
    window.dispatchEvent(new CustomEvent('acc:telemetry-cache-invalidated', { detail: { uid: 'other' } }))
    await flushPromises()
    expect(mock.load).toHaveBeenCalledTimes(1)
    window.dispatchEvent(new CustomEvent('acc:telemetry-cache-invalidated', { detail: { uid: 'pilot' } }))
    await flushPromises()
    expect(mock.load).toHaveBeenCalledTimes(2)
    wrapper.unmount()
    window.dispatchEvent(new Event('acc:telemetry-cache-invalidated'))
    expect(mock.load).toHaveBeenCalledTimes(2)
  })
})

describe('PIP-829 track references', () => {
  const view = (fields: Record<string, string>) => {
    mock.load.mockResolvedValue([])
    wrapper = mount(PistePage, { props: { initialSessions: [], initialTracks: [{ id: 'spa', name: 'Spa', sessions: 2, bestQualy: '2:17.380', bestRace: '2:18.511', ...fields }] as any }, global: { stubs: { LayoutPageContainer: { template: '<main><slot /></main>' } } } })
    return wrapper
  }
  it('associates each time with its own car when the models differ', () => {
    const w = view({ bestQualyCar: 'ferrari_296_gt3', bestRaceCar: 'porsche_992_gt3_r' })
    const rows = w.findAll('.track-result')
    expect(rows).toHaveLength(2)
    expect(rows[0]!.text()).toMatch(/2:17.380.*Ferrari/i)
    expect(rows[1]!.text()).toMatch(/2:18.511.*Porsche/i)
    expect(rows[0]!.get('img').attributes('src')).toContain('ferrari')
    expect(rows[1]!.get('img').attributes('src')).toContain('porsche')
  })
  it('shows a logo for each best and keeps the model accessible on image error', async () => {
    const w = view({ bestQualyCar: 'ferrari_296_gt3', bestRaceCar: 'ferrari_296_gt3' })
    expect(w.findAll('.track-car')).toHaveLength(2)
    expect(w.get('.card-image-section .track-name').text()).toBe('Spa')
    expect(w.get('.card-image-section').text().match(/Spa/g)).toHaveLength(1)
    expect(w.get('.card-image-section .track-stats').text()).toContain('2')
    await w.get('.track-car img').trigger('error')
    expect(w.get('.track-car').text()).toMatch(/Ferrari/i)
    expect(w.findAll('.track-car img')).toHaveLength(1)
  })
  it('keeps an unknown model readable without inventing a missing race time', () => {
    const w = view({ bestQualyCar: 'Prototype', bestRace: '' })
    expect(w.get('.track-car').text()).toMatch(/Prototype/i)
    expect(w.find('.track-car img').exists()).toBe(false)
    expect(w.get('.track-result--race').text()).not.toContain('Prototype')
    expect(w.findAll('.track-result--empty')).toHaveLength(1)
    expect(w.get('.track-result--empty .sr-only').text()).toContain('Gara')
  })
})

it('recovers the local manufacturer logo when the car changes after an error', async () => {
  const logo = useCarLogo()
  expect(logo('Prototype')).toBeNull()
  const w = mount(TrackCar, { props: { car: 'ferrari_296_gt3' } })
  expect(w.text()).toBe('Ferrari 296 GT3')
  expect(w.get('img').attributes('src')).toContain('/manufacturers/small/')
  expect(w.get('img').attributes('src')).toContain('ferrari')
  await w.get('img').trigger('error')
  expect(w.find('img').exists()).toBe(false)
  await w.setProps({ car: 'porsche_992_gt3_r' })
  expect(w.get('img').attributes('src')).toContain('porsche')
  expect(w.text()).toBe('Porsche 992 GT3 R')
  w.unmount()
})
