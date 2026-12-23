// @vitest-environment jsdom
import { mount, flushPromises } from '@vue/test-utils'
import { ref } from 'vue'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import Spotter from '~/pages/spotter.vue'
import RacingSwitch from '~/components/ui/RacingSwitch.vue'
import { useGameContext } from '~/composables/useGameContext'
import { setLocale } from '~/i18n'

// Screen texts are asserted in Italian; jsdom starts in English.
setLocale('it')

const fake = vi.hoisted(() => ({ settings: {} as any, points: [] as any[], coachOn: true }))
vi.mock('~/composables/useFirebaseAuth', () => ({ useFirebaseAuth: () => ({ isAdmin: ref(false) }) }))
vi.mock('~/composables/usePublicPath', () => ({ usePublicPath: () => ({ getPublicPath: (path: string) => path }) }))
vi.mock('~/composables/useSpotterVoiceSettings', () => ({
  // 06/11 switch: on here so the coach row keeps its tests; the last test turns it off.
  get ADAPTIVE_COACH_AVAILABLE() { return fake.coachOn },
  useSpotterVoiceSettings: () => fake.settings,
  spotterVoiceOptions: [{ id: 'if_sara', label: 'Sara' }, { id: 'im_nicola', label: 'Nicola' }],
}))
vi.mock('~/composables/useVoiceLabRuntime', () => ({ useVoiceLabRuntime: () => ({
  readVoicePoints: async () => ({ tracks: ['Spa'], points: fake.points }),
  kokoroReady: async () => ({ state: 'online', message: 'Motore online' }),
}) }))
let wrapper: ReturnType<typeof mount> | undefined
beforeEach(() => {
  useGameContext().selectGame('acc')
  fake.points = []
  localStorage.removeItem('rc:voice-lab-opened')
  vi.stubGlobal('definePageMeta', vi.fn())
  vi.stubGlobal('useState', (_key: string, init: () => unknown) => ref(init()))
  fake.settings = { selectedVoice: ref('if_sara'), voiceLabel: ref('Sara'), adaptiveCoachMode: ref('focus') }
  for (const name of ['referencesEnabled', 'coachEnabled', 'adaptiveCoachEnabled', 'pressureWarningsEnabled']) fake.settings[name] = ref(true)
  for (const name of ['referenceSessionModes', 'adaptiveCoachSessionModes', 'lapTimeSessionModes', 'pressureWarningSessionModes', 'targetLapSessionModes']) fake.settings[name] = ref(['practice'])
  for (const name of ['toggleReferences', 'toggleCoach', 'toggleAdaptiveCoach', 'togglePressureWarnings', 'selectVoice', 'setAdaptiveCoachMode', 'setReferenceSessionModes', 'setAdaptiveCoachSessionModes', 'setLapTimeSessionModes', 'setPressureWarningSessionModes', 'setTargetLapSessionModes', 'setSpotterRadioEnabled']) fake.settings[name] = vi.fn()
  fake.settings.spotterRadioEnabled = ref(false)
})
afterEach(() => { wrapper?.unmount(); vi.unstubAllGlobals() })

it('"New" by the Voice Lab goes once it has been opened (PIP-817 R12)', async () => {
  localStorage.setItem('rc:voice-lab-opened', '1')
  wrapper = mount(Spotter, { global: { stubs: { LayoutPageContainer: { template: '<main><slot /></main>' }, NuxtLink: { template: '<a><slot /></a>' } } } })
  await flushPromises()
  expect(wrapper.find('.lab-new').exists()).toBe(false)
  expect(wrapper.find('.reference-panel a').exists()).toBe(true)
})

describe('Spotter racing controls', () => {
  it('separates legacy ACC references and same-name game variants, including the editor link', async () => {
    fake.points = [
      { id: 'legacy', track: 'Spa', type: 'braking_reference', normalized_car_position: 0.1 },
      { id: 'evo-long', game_id: 'evo', track_variant: 'long', track: 'Spa', type: 'braking_reference', normalized_car_position: 0.2 },
      { id: 'evo-short', game_id: 'evo', track_variant: 'short', track: 'Spa', type: 'braking_reference', normalized_car_position: 0.3 },
    ]
    wrapper = mount(Spotter, { global: { stubs: { LayoutPageContainer: { template: '<main><slot /></main>' }, NuxtLink: { props: ['to'], template: '<a :href="to"><slot /></a>' } } } })
    await flushPromises()
    expect(wrapper.findAll('.reference-metrics dd')[0]!.text()).toBe('1')
    useGameContext().selectGame('evo')
    await flushPromises()
    expect(wrapper.findAll('.reference-metrics dd')[0]!.text()).toBe('0')
    await wrapper.get('select[aria-label="Variante riferimenti"]').setValue('long')
    expect(wrapper.findAll('.reference-metrics dd')[0]!.text()).toBe('1')
    expect(wrapper.get('.reference-panel a').attributes('href')).toContain('game=evo&variant=long&track=Spa')
    await wrapper.get('select[aria-label="Variante riferimenti"]').setValue('short')
    expect(wrapper.findAll('.reference-metrics dd')[0]!.text()).toBe('1')
    useGameContext().selectGame('acc')
    await flushPromises()
    expect(wrapper.findAll('.reference-metrics dd')[0]!.text()).toBe('1')
    expect(wrapper.get('.reference-panel a').attributes('href')).toContain('game=acc&variant=&track=Spa')
  })
  it('PIP-533: sessions only (no global switch), target included, voice and coach mode wired', async () => {
    wrapper = mount(Spotter, { global: { components: { UiRacingSwitch: RacingSwitch }, stubs: { LayoutPageContainer: { template: '<main><slot /></main>' }, NuxtLink: { template: '<a><slot /></a>' } } } })
    await flushPromises()
    // PIP-774: the only switch of the alerts is Spotter beta (one on/off, no session list).
    const switches = wrapper.findAll('.features [role="switch"]')
    expect(switches).toHaveLength(1)
    expect(switches[0]!.attributes('aria-label')).toBe('Spotter beta')
    expect(switches[0]!.attributes('aria-checked')).toBe('false')
    await switches[0]!.trigger('click')
    expect(fake.settings.setSpotterRadioEnabled).toHaveBeenCalledWith(true)
    const groups = wrapper.findAll('.session-mode-picker')
    expect(groups).toHaveLength(5)
    for (const [index, handler] of ['setReferenceSessionModes', 'setAdaptiveCoachSessionModes', 'setLapTimeSessionModes', 'setPressureWarningSessionModes', 'setTargetLapSessionModes'].entries()) {
      await groups[index]!.findAll('button')[1]!.trigger('click')
      expect(fake.settings[handler]).toHaveBeenCalledWith(['practice', 'qualify'])
    }
    await wrapper.findAll('.voice-card')[1]!.trigger('click')
    expect(fake.settings.selectVoice).toHaveBeenCalledWith('im_nicola')
    await wrapper.get('select[aria-label="Modalità feedback coach"]').setValue('all')
    expect(fake.settings.setAdaptiveCoachMode).toHaveBeenCalledWith('all')
    expect(wrapper.text()).toContain('Gestisci in Voice Lab')
  })
})

it('hides unsupported EVO advice without altering ACC preferences', async () => {
  useGameContext().selectGame('evo')
  wrapper = mount(Spotter, { global: { components: { UiRacingSwitch: RacingSwitch } } })
  await flushPromises()
  expect(wrapper.text()).not.toContain('Feedback coach')
  expect(wrapper.text()).not.toContain('Avvisi pressioni')
  expect(wrapper.text()).toContain('Avvisi giro')
  useGameContext().selectGame('acc'); await flushPromises()
  expect(wrapper.text()).toContain('Feedback coach')
  expect(wrapper.text()).toContain('Avvisi pressioni')
  expect(fake.settings.toggleAdaptiveCoach).not.toHaveBeenCalled()
  expect(fake.settings.togglePressureWarnings).not.toHaveBeenCalled()
})
it('06/11: with the switch off (the shipped value) the Feedback coach row is not there at all', async () => {
  const real = await vi.importActual<typeof import('~/composables/useSpotterVoiceSettings')>('~/composables/useSpotterVoiceSettings')
  expect(real.ADAPTIVE_COACH_AVAILABLE).toBe(false)
  fake.coachOn = false
  wrapper = mount(Spotter, { global: { components: { UiRacingSwitch: RacingSwitch } } })
  await flushPromises()
  expect(wrapper.text()).not.toContain('Feedback coach')
  expect(wrapper.find('select[aria-label="Modalità feedback coach"]').exists()).toBe(false)
  fake.coachOn = true
})

// PIP-817 (owner 23/12): the installed program lets every driver make references; the online site cannot save any
it.each([[1, true], [0, false]])('built program, desktop bundle %i: link to the references page %s, never the admin tools', async (desktopUiContract, link) => {
  vi.stubEnv('DEV', false)
  vi.stubGlobal('useRuntimeConfig', () => ({ public: { desktopUiContract } }))
  try {
    wrapper = mount(Spotter, { global: { stubs: { LayoutPageContainer: { template: '<main><slot /></main>' }, NuxtLink: { template: '<a><slot /></a>' } } } })
    await flushPromises()
    expect(wrapper.find('.reference-panel a').exists()).toBe(link)
    expect(wrapper.find('.lab-new').exists()).toBe(link)          // R12: "New", never where the page is not
    expect(wrapper.find('.admin-links').exists()).toBe(false)
    expect(wrapper.find('.reference-metrics').exists()).toBe(true)
  } finally { vi.unstubAllEnvs() }
})
