// @vitest-environment jsdom
import { mount, flushPromises } from '@vue/test-utils'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { computed, onMounted, ref } from 'vue'
import { readFileSync } from 'node:fs'
import { setLocale } from '~/i18n'
import Guide from '~/components/overview/RaceGuide.vue'

const viewer = ref<{ uid: string } | null>({ uid: 'qa' })
const admin = ref(false)
vi.mock('~/composables/useConfirmedLogout', () => ({ useConfirmedLogout: () => ({ runConfirmedLogout: vi.fn() }) }))
vi.mock('~/utils/authRouteGuard', () => ({ waitForAuthSettled: async () => {} }))
const loading = ref(false)
const directory = vi.hoisted(() => vi.fn())
vi.mock('~/repositories/pilotDirectoryRepository', () => ({
  PILOT_PAGE_SIZE: 20, countPilotDirectory: async () => 0, loadPilotDirectoryPage: directory,
}))
vi.mock('~/composables/useFirebaseTracker', () => ({ startFirebaseScenario: vi.fn(), endFirebaseScenario: vi.fn() }))
vi.mock('~/composables/useFirebaseAuth', () => ({ useFirebaseAuth: () => ({
  currentUser: viewer, isLoading: loading, isAdmin: admin, isCoach: ref(true), isAuthenticated: ref(true), userDisplayName: ref('QA'), userRole: ref('coach'),
}) }))
vi.mock('~/repositories/adminActivityRepository', () => ({
  loadAdminActivityIndexes: async () => new Map(),
  summarizeAdminActivity: () => ({ count: null }),
}))
afterEach(() => { admin.value = false; vi.unstubAllGlobals(); setLocale('it') })
const mountGuide = () => mount(Guide, { global: { stubs: { NuxtLink: { props: ['to'], template: '<a :href="to"><slot /></a>' } } } })

describe('PIP-829', () => {
  it('explains Sara and Ctrl+K without a desktop action on the web', () => {
    setLocale('it')
    const w = mountGuide()
    expect(w.get('summary').text()).toContain('Sara')
    expect(w.get('summary').text()).toContain('PC · Ctrl+K')
    expect(w.find('kbd').exists()).toBe(false)
    expect(w.text()).toContain('desktop')
    expect(w.findAll('a').map(link => link.attributes('href'))).toEqual(['/spotter', '/sessioni'])
    expect((w.get('details').element as HTMLDetailsElement).open).toBe(false)
    w.unmount()
  })
  it('offers controls only on a primary desktop with the settings bridge', () => {
    setLocale('en')
    const controlsGetState = vi.fn()
    vi.stubGlobal('electronAPI', { localIdentityRole: 'primary', controlsGetState })
    const w = mountGuide()
    expect(w.get('a[href="/impostazioni"]').text()).toContain('Controls')
    expect(controlsGetState).not.toHaveBeenCalled()
    w.unmount()
  })
  it.each([{ localIdentityRole: 'primary' }, { localIdentityRole: 'secondary', controlsGetState: vi.fn() }])('hides unavailable controls on desktop %o', bridge => {
    vi.stubGlobal('electronAPI', bridge)
    const w = mountGuide()
    expect(w.find('a[href="/impostazioni"]').exists()).toBe(false)
    w.unmount()
  })
  it('shows all seven destinations only for admin and marks the active page', async () => {
    vi.stubGlobal('useRoute', () => ({ path: '/admin/stato' }))
    vi.stubGlobal('computed', computed)
    vi.stubGlobal('onMounted', onMounted)
    const Layout = (await import('~/layouts/coach.vue')).default
    const w = mount(Layout, { global: { stubs: { UiUserDropdown: true, NuxtLink: { props: ['to'], template: '<a :href="to"><slot /></a>' } } } })
    expect(w.get('.area-badge').text()).toBe('COACH')
    expect(w.find('nav').exists()).toBe(false)
    admin.value = true
    await flushPromises()
    expect(w.get('.area-badge').text()).toBe('ADMIN')
    expect(w.findAll('nav a')).toHaveLength(7)
    expect(w.findAll('[aria-current="page"]').map(a => a.attributes('href'))).toEqual(['/admin/stato'])
    w.unmount()
  })
  it('ignores a stale failure after a newer search succeeded for the same viewer', async () => {
    vi.stubGlobal('definePageMeta', vi.fn())
    setLocale('it')
    let fail!: (e: Error) => void
    directory.mockReturnValueOnce(new Promise((_, reject) => { fail = reject }))
      .mockResolvedValueOnce({ pilots: [], hasNext: false })
    const Page = (await import('~/pages/piloti/index.vue')).default
    const w = mount(Page, { global: { stubs: { NuxtLink: true } } })
    await w.get('input').setValue('Monza')
    await vi.waitFor(() => expect(w.find('.state-box--empty').exists()).toBe(true))
    fail(new Error('old search'))
    await flushPromises()
    expect(w.find('[role="alert"]').exists()).toBe(false)
    expect(w.find('.state-box--empty').exists()).toBe(true)
    w.unmount()
  })
  it('distinguishes a failed directory read from an empty list and retries', async () => {
    setLocale('it')
    vi.stubGlobal('definePageMeta', vi.fn())
    directory.mockRejectedValueOnce(new Error('offline')).mockResolvedValueOnce({ pilots: [], hasNext: false })
    const Page = (await import('~/pages/piloti/index.vue')).default
    const w = mount(Page, { global: { stubs: { NuxtLink: true } } })
    await flushPromises()
    expect(w.get('[role="alert"]').text()).toContain('Riprova')
    await w.get('[role="alert"] button').trigger('click')
    await flushPromises()
    expect(w.text()).toContain('Nessun pilota assegnato')
    expect(w.text()).not.toContain('dev-rebuild')
    w.unmount()
  })
  it('waits for authentication before suggesting reconnection', async () => {
    vi.stubGlobal('definePageMeta', vi.fn())
    setLocale('it')
    viewer.value = null
    loading.value = true
    const Page = (await import('~/pages/piloti/index.vue')).default
    const w = mount(Page, { global: { stubs: { NuxtLink: true } } })
    expect(w.text()).not.toContain('Ricollega')
    loading.value = false
    await flushPromises()
    expect(w.text()).toContain('Ricollega')
    directory.mockResolvedValueOnce({ pilots: [], hasNext: false })
    viewer.value = { uid: 'qa' }
    await flushPromises()
    expect(w.text()).toContain('Nessun pilota assegnato')
    w.unmount()
  })
  it.each([false, true])('keeps one profile link per pilot and aligns the optional version column (admin=%s)', async (isAdmin) => {
    admin.value = isAdmin
    vi.stubGlobal('definePageMeta', vi.fn())
    directory.mockResolvedValueOnce({ pilots: [{ uid: 'a', firstName: 'Alex', lastName: 'Riva', nickname: 'AR', totalSessions: 4 }], hasNext: false })
    const Page = (await import('~/pages/piloti/index.vue')).default
    const w = mount(Page, { global: { stubs: { NuxtLink: { props: ['to'], template: '<a :href="to"><slot /></a>' } } } })
    await flushPromises()
    expect(w.get('.pilots-list').classes().includes('pilots-list--admin')).toBe(isAdmin)
    const row = w.get('a.list-row')
    expect(row.attributes('href')).toBe('/piloti/a')
    expect(row.find('.lr-version').exists()).toBe(isAdmin)
    expect(row.element.children.length).toBe(w.get('.list-header').element.children.length)
    expect(row.get('.lr-cta').text()).toContain('Visualizza')
    w.unmount()
  })
  it('keeps the reserved navigation square and free of legacy role colours', () => {
    const source = readFileSync('app/layouts/coach.vue', 'utf8')
    expect(source).not.toMatch(/Outfit|8b5cf6|racing-orange|border-radius:\s*[1-9]/i)
    expect(source).toContain('var(--rc-font-display)')
  })
})
