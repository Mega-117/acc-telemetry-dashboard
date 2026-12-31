// @vitest-environment jsdom
// PIP-823: the navigation of the phone (rules T1, T3, T4).
import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { flushPromises, mount } from '@vue/test-utils'
import * as vue from 'vue'
import { createRouter, createWebHistory } from 'vue-router'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { setLocale } from '~/i18n'
import { PHONE_QUERY, TOUCH_QUERY, useTouchViewport } from '~/composables/usePhoneLayout'

it('resyncs mobile bars after a late Safari resume without reflowing pinch zoom or desktop', async () => {
  vi.useFakeTimers()
  const viewport = Object.assign(new EventTarget(), { height: 730, offsetTop: 0, scale: 1 })
  vi.stubGlobal('visualViewport', viewport)
  const touch = vue.ref(true)
  const wrapper = mount(vue.defineComponent({
    setup() {
      const box = useTouchViewport(touch)
      return () => vue.h('div', { style: box.value })
    },
  }))
  const read = () => (wrapper.element as HTMLElement).style
  try {
    await vi.advanceTimersByTimeAsync(50)
    expect(read().getPropertyValue('--phone-visible-height')).toBe('730px')
    window.dispatchEvent(new Event('pageshow'))
    await vi.advanceTimersByTimeAsync(100)
    viewport.height = 640
    viewport.offsetTop = 42
    await vi.advanceTimersByTimeAsync(350)
    expect(read().getPropertyValue('--phone-visible-height')).toBe('640px')
    expect(read().getPropertyValue('--phone-visible-top')).toBe('42px')
    viewport.scale = 2
    viewport.height = 320
    viewport.dispatchEvent(new Event('resize'))
    await vi.advanceTimersByTimeAsync(50)
    expect(read().getPropertyValue('--phone-visible-height')).toBe('640px')
    touch.value = false
    await vue.nextTick()
    expect(read().getPropertyValue('--phone-visible-height')).toBe('')
  } finally {
    wrapper.unmount()
    vi.unstubAllGlobals()
    vi.useRealTimers()
  }
})

setLocale('it')
const user = vi.hoisted(() => ({ isCoach: null as any, isAdmin: null as any, logout: vi.fn(), news: vi.fn() }))
vi.mock('~/composables/useFirebaseAuth', () => ({ useFirebaseAuth: () => ({ userDisplayName: vue.ref('Pilota'), userEmail: vue.ref(''), ...user }) }))
vi.mock('~/composables/useDevToolsAccess', () => ({ useDevToolsAccess: () => ({ canAccessDevTools: vue.ref(false) }) }))
vi.mock('~/composables/useAppNews', () => ({ useAppNews: () => ({ open: user.news, markSeen: vi.fn() }), useAppNewsButton: () => ({ current: vue.ref(true) }) }))
vi.mock('~/composables/useConfirmedLogout', () => ({ useConfirmedLogout: () => ({ runConfirmedLogout: user.logout }) }))

const TABS = ['panoramica', 'sessioni', 'piste', 'pitwall', 'spotter', 'dati'].map(id => ({ id, label: { panoramica: 'nav.overview', sessioni: 'nav.sessions', piste: 'nav.tracks', pitwall: 'nav.pitwall', spotter: 'nav.spotter', dati: 'nav.data' }[id]!, to: `/${id}` }))
let phone = true
const navigateTo = vi.fn()
async function render(props = {}) {
  const PhoneNav = (await import('~/components/layout/PhoneNav.vue')).default
  return mount(PhoneNav, { props: { tabs: TABS, pitwallPending: 12, showStatistics: true, ...props }, attachTo: document.body, global: { stubs: { teleport: true, transition: true, NuxtLink: { props: ['to'], template: '<a :href="to"><slot /></a>' }, TutorialDialog: { template: '<div class="tutorial" />' } } } })
}
const popped = async () => { await new Promise(resolve => setTimeout(resolve, 20)); await flushPromises() }
const openMenu = (w: Awaited<ReturnType<typeof render>>) => w.get('button.phone-nav__item').trigger('click')
beforeEach(() => {
  phone = true; navigateTo.mockClear(); user.logout.mockClear()
  user.isCoach = vue.ref(false); user.isAdmin = vue.ref(false)
  for (const name of ['computed', 'ref', 'watch', 'onMounted', 'onBeforeUnmount'] as const) vi.stubGlobal(name, vue[name])
  vi.stubGlobal('useRoute', () => ({ path: '/sessioni/abc' }))
  window.history.replaceState({}, '')
  vi.stubGlobal('navigateTo', navigateTo)
  vi.stubGlobal('useRouter', () => ({ push: navigateTo }))
  vi.stubGlobal('matchMedia', () => ({ matches: phone, addEventListener: () => {}, removeEventListener: () => {} }))
})
afterEach(() => { vi.unstubAllGlobals(); document.body.innerHTML = '' })

describe('phone navigation', () => {
  it('has the same definition of phone in styles and scripts', () => {
    const scss = readFileSync(resolve(process.cwd(), 'app/assets/scss/_phone.scss'), 'utf8')
    expect(scss).toContain(`@mixin phone { @media ${PHONE_QUERY} {`)
    expect(scss).toContain(`@mixin touch { @media ${TOUCH_QUERY} {`)
    // A wide screen counts only when the finger is all there is: a PC with a mouse keeps its own layout.
    expect(TOUCH_QUERY.replace(`${PHONE_QUERY}, `, '')).toContain('(hover: none) and (pointer: coarse)')
    // The Suite's smallest window (desktop-app/main.js) is 1024x700: beyond both widths.
    expect(Math.max(...[...PHONE_QUERY.matchAll(/max-width: (\d+)px/g)].map(m => Number(m[1])))).toBeLessThan(1024)
  })
  it('keeps the four main sections on the bar, with the requests of the Pit Wall, and the rest in the Menu', async () => {
    const w = await render()
    expect(w.findAll('.phone-nav__item').map(i => i.find('span').text())).toEqual(['Home', 'SESSIONI', 'PISTE', 'PITWALL', 'Menu'])
    expect(w.get('a.phone-nav__item').attributes('href')).toBe('/panoramica')
    expect(w.get('.phone-nav [aria-current="page"]').text()).toBe('SESSIONI')
    expect(w.get('.phone-nav__badge').text()).toBe('9+')
    await w.get('button.phone-nav__item').trigger('click')
    const menu = w.get('[role="dialog"]').text()
    for (const entry of ['SPOTTER', 'DATI LIVE', 'Statistiche', 'Profilo', 'Tutorial', 'Novità', 'Discord', 'Esci']) expect(menu).toContain(entry)
    expect(menu).not.toContain('I miei piloti')
  })
  it('on a tablet every section is on the bar and the Menu keeps the rest', async () => {
    phone = false
    const w = await render()
    expect(w.findAll('.phone-nav a')).toHaveLength(TABS.length)
    await w.get('button.phone-nav__item').trigger('click')
    const menu = w.get('[role="dialog"]').text()
    expect(menu).not.toContain('SPOTTER'); expect(menu).toContain('Statistiche'); expect(menu).toContain('Profilo')
  })
  it('shows only the sections of the game', async () => {
    const w = await render({ tabs: TABS.slice(0, 2), showStatistics: false, pitwallPending: 3 })
    expect(w.findAll('.phone-nav__item')).toHaveLength(3)
    expect(w.find('.phone-nav__badge').exists()).toBe(false)
    await w.get('button.phone-nav__item').trigger('click')
    expect(w.get('[role="dialog"]').text()).not.toContain('Statistiche')
  })
  it('"back" with the Menu open closes it and stays on the page, also on the first page opened', async () => {
    const w = await render()
    const pushes = vi.spyOn(window.history, 'pushState')
    await openMenu(w)
    expect(pushes).toHaveBeenCalledTimes(1)
    expect(window.history.state.phoneMenu).toBe(true)
    window.history.back(); await popped()
    expect(w.find('[role="dialog"]').exists()).toBe(false)
    expect(window.history.state?.phoneMenu).toBeUndefined()
    expect(navigateTo).not.toHaveBeenCalled()
  })
  it('an entry gives the place in the history back before moving', async () => {
    const w = await render()
    await openMenu(w)
    let stateAtMove: unknown = 'none'
    navigateTo.mockImplementationOnce(() => { stateAtMove = window.history.state?.phoneMenu })
    await w.findAll('[role="dialog"] li button').find(b => b.text() === 'DATI LIVE')!.trigger('click'); await popped()
    expect(navigateTo).toHaveBeenCalledWith('/dati')
    expect(stateAtMove).toBeUndefined()
    expect(w.emitted('tab')!.at(-1)).toEqual([TABS[5]])
  })
  it.each([
    ['Profilo', '/profilo'],
    ['I miei piloti', '/piloti'],
    ['Cockpit amministratore', '/admin/stato'],
  ] as const)('opens %s while Nuxt is processing the menu popstate', async (label, path) => {
    user.isCoach.value = path === '/piloti'
    user.isAdmin.value = path === '/admin/stato'
    const history = createWebHistory()
    const router = createRouter({ history, routes: ['/', path].map(p => ({ path: p, component: {} })) })
    await router.replace('/')
    vi.stubGlobal('useRouter', () => router)
    // During middleware Nuxt returns the redirect target to the guard instead of pushing it.
    vi.stubGlobal('navigateTo', (to: string) => to)
    const w = await render()
    try {
      await openMenu(w)
      await w.findAll('li button').find(b => b.text() === label)!.trigger('click')
      await popped()
      expect(router.currentRoute.value.path).toBe(path)
      expect(window.history.state?.phoneMenu).toBeUndefined()
      router.back()
      await popped()
      expect(router.currentRoute.value.path).toBe('/')
    } finally {
      w.unmount()
      history.destroy()
    }
  })
  it('the tutorial outlives the Menu that opened it', async () => {
    const w = await render()
    await w.get('button.phone-nav__item').trigger('click')
    await w.findAll('[role="dialog"] li button').find(b => b.text() === 'Tutorial')!.trigger('click'); await popped()
    expect(w.find('[role="dialog"]').exists()).toBe(false)
    expect(w.find('.tutorial').exists()).toBe(true)
  })
})
