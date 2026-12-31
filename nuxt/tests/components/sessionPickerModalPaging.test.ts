// @vitest-environment jsdom
vi.mock('~/composables/usePublicPath',()=>({usePublicPath:()=>({getPublicPath:(src:string)=>src})}))
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { setLocale } from '~/i18n'
import { flushPromises, mount } from '@vue/test-utils'

const mocks = vi.hoisted(() => ({ page: vi.fn() }))
vi.mock('~/composables/useTelemetryGateway', () => ({ useTelemetryGateway: () => ({ getSessionsPage: mocks.page }) }))
vi.mock('~/composables/useFirebaseAuth', () => ({ useFirebaseAuth: () => ({ getUserProfile: vi.fn() }) }))

import SessionPickerModal from '~/components/ui/SessionPickerModal.vue'

const session = (id: string, track: string) => ({
  sessionId: id, fileHash: id, fileName: `${id}.json`, uploadedAt: null, rawChunkCount: 0, rawSizeBytes: 0,
  meta: { track, car: 'ferrari_296_gt3', date_start: '2026-10-01T10:00:00Z', date_end: null, session_type: 2, driver: null, gameId: 'acc' },
  summary: { laps: 5, lapsValid: 5, bestLap: null, avgCleanLap: null, totalTime: 600000, stintCount: 1 },
})
const mountPicker = () => mount(SessionPickerModal, {
  props: { isOpen: true, currentTrack: 'monza', gameId: 'acc', excludeSessionId: 'current' },
  global: { stubs: { Teleport: true } },
})

beforeEach(() => vi.clearAllMocks())

// PIP-665: these checks read the Italian texts; the default would follow the system language.
setLocale('it')

describe('session picker paging (PIP-591)', () => {
  it.each([['spa',2],['monza',1]] as const)('limits automatic stint lookup after %s', async (track,count) => {
    mocks.page.mockImplementation(async (_uid,_filters,page) => ({
      sessions:[session(String(page),page===1?track:'monza')],state:{hasNext:true,currentPage:page}
    }))
    const view=mount(SessionPickerModal,{props:{isOpen:true,currentTrack:'monza',gameId:'acc',stintTitle:'Stint B',showLibrary:true},global:{stubs:{Teleport:true}}})
    await flushPromises()
    expect(mocks.page).toHaveBeenCalledTimes(count)
    expect(view.findAll('.session-row')).toHaveLength(1)
    view.unmount()
  })
  it('shows other cars of the same category only and waits for history', async () => {
    const other = session('lamborghini', 'monza')
    other.meta.car = 'lamborghini_huracan_gt3_evo2'
    const gt4 = session('gt4', 'monza')
    gt4.meta.car = 'alpine_a110_gt4'
    mocks.page.mockResolvedValueOnce({ sessions:[other,gt4,session('wrong','spa')], state:{hasNext:false,currentPage:1} })
    const view=mount(SessionPickerModal,{attachTo:document.body,slots:{default:'<button class="active-tab" aria-pressed="true">Altre sessioni</button>'},props:{isOpen:true,currentTrack:'monza',currentTrackId:'monza',gameId:'acc',excludeSessionId:'current',category:'GT3',stintTitle:'Stint B',showLibrary:false},global:{stubs:{Teleport:true}}})
    await flushPromises()
    expect(mocks.page).not.toHaveBeenCalled()
    await view.setProps({showLibrary:true})
    await flushPromises()
    expect(view.findAll('.session-row')).toHaveLength(1)
    await view.get('.session-row').trigger('click')
    expect(view.emitted('select')).toEqual([['lamborghini']])
    expect(view.emitted('close')).toBeUndefined()
    ;(view.get('.session-row').element as HTMLElement).focus()
    await view.setProps({showLibrary:false})
    await flushPromises()
    expect(document.activeElement).toBe(view.get('.active-tab').element)
    view.unmount()
  })

  it('opens with one page, the same unfiltered read as before', async () => {
    mocks.page.mockResolvedValueOnce({ sessions: [session('m1', 'monza')], state: { hasNext: false, currentPage: 1 } })
    const view = mountPicker()
    await flushPromises()
    expect(mocks.page).toHaveBeenCalledTimes(1)
    expect(mocks.page.mock.calls[0]!.slice(1)).toEqual([{}, 1, 50, true])
    expect(view.findAll('.session-row')).toHaveLength(1)
    expect(view.find('.spm-load-more').exists()).toBe(false)
  })

  it('reaches an older comparable session with "Carica altre sessioni"', async () => {
    mocks.page
      .mockResolvedValueOnce({ sessions: Array.from({ length: 50 }, (_, i) => session(`o${i}`, 'spa')), state: { hasNext: true, currentPage: 1 } })
      .mockResolvedValueOnce({ sessions: [session('m1', 'monza')], state: { hasNext: false, currentPage: 2 } })
    const view = mountPicker()
    await flushPromises()
    expect(view.findAll('.session-row')).toHaveLength(0)
    expect(view.get('.spm-empty').text()).toContain('tra le più recenti')
    await view.get('.spm-load-more').trigger('click')
    await flushPromises()
    expect(mocks.page.mock.calls[1]!.slice(1)).toEqual([{}, 2, 50, false])
    expect(view.findAll('.session-row')).toHaveLength(1)
    expect(view.find('.spm-load-more').exists()).toBe(false)
  })

  it('a failed later page is retried, not skipped', async () => {
    mocks.page
      .mockResolvedValueOnce({ sessions: [session('o1', 'spa')], state: { hasNext: true, currentPage: 1 } })
      // Il pager assorbe l'errore: lista vuota e pagina corrente ancora 1.
      .mockResolvedValueOnce({ sessions: [], state: { hasNext: true, currentPage: 1 } })
      .mockResolvedValueOnce({ sessions: [session('m1', 'monza')], state: { hasNext: false, currentPage: 2 } })
    const view = mountPicker()
    await flushPromises()
    await view.get('.spm-load-more').trigger('click')
    await flushPromises()
    expect(view.text()).toContain('Caricamento non riuscito')
    await view.get('.spm-load-more').trigger('click')
    await flushPromises()
    expect(mocks.page.mock.calls.map(call => call[2])).toEqual([1, 2, 2])
    expect(view.findAll('.session-row')).toHaveLength(1)
    expect(view.text()).not.toContain('Caricamento non riuscito')
  })
})

describe('only your sessions (02/11)', () => {
  it('has no link field: a lap link belongs to the Telemetria, sessions are not shared any more', async () => {
    mocks.page.mockResolvedValue({ sessions: [], state: { hasNext: false, currentPage: 1 } })
    const view = mountPicker()
    await flushPromises()
    expect(view.find('#cmp-link-input').exists()).toBe(false)
    expect(view.text()).toContain("Affianca un'altra sessione")
  })
})
