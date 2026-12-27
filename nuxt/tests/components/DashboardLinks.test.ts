// @vitest-environment jsdom
import { mount, flushPromises } from '@vue/test-utils'
import { ref } from 'vue'
import { expect, it, vi } from 'vitest'
import DashboardLinks from '~/components/layout/DashboardLinks.vue'
import { DISCORD_INVITE_URL } from '~/utils/communityLinks'

it('opens tutorial, returns focus and exposes Discord and profile directly', async () => {
  const w = mount(DashboardLinks, { attachTo: document.body, global: { stubs: {
    NuxtLink: { props: ['to'], template: '<a :href="to"><slot /></a>' },
    TutorialDialog: { template: '<button class="dismiss" @click="$emit(\'close\')">Close</button>' },
  } } })
  expect(w.get('a[target="_blank"]').attributes('href')).toBe(DISCORD_INVITE_URL)
  expect(w.find('a[href="/profilo"]').exists()).toBe(true)
  expect(w.find('.dismiss').exists()).toBe(false)
  const trigger = w.get('button')
  await trigger.trigger('click')
  await w.get('.dismiss').trigger('click')
  await flushPromises()
  expect(w.find('.dismiss').exists()).toBe(false)
  expect(document.activeElement).toBe(trigger.element)
  await w.setProps({ onProfile: true })
  expect(w.find('a[href="/profilo"]').exists()).toBe(false)
  w.unmount()
})


vi.mock('~/composables/useFirebaseAuth', () => ({ useFirebaseAuth: () => ({ currentUser: ref(null) }) }))
vi.mock('~/composables/useRuntimeCapabilityGate', () => ({ useRuntimeCapabilityGate: () => ({ gate: () => ref({ allowed: false }) }) }))
vi.mock('~/composables/useTelemetryData', () => ({ useTelemetryData: () => ({}) }))
vi.mock('~/config/firebase', () => ({ db: null }))
vi.mock('~/composables/useFirebaseTracker', () => ({ trackedUpdateDoc: vi.fn() }))
vi.mock('~/services/cache/telemetryCacheInvalidationService', () => ({ invalidateTelemetryCaches: vi.fn() }))

it('moves focus to each profile section without invoking its actions', async () => {
  vi.stubGlobal('useRuntimeConfig', () => ({ app: { baseURL: '/' } }))
  const Profile = (await import('~/components/ProfilePage.vue')).default
  const w = mount(Profile, { props: { embedded: true }, attachTo: document.body, global: {
    stubs: { AccountIdentityCard: true, DashboardLinks: true, LanguagePicker: true, UsagePreference: true, AccountDeletion: true },
  } })
  try {
    const sections = ['account-equipment-card', 'privacy-card', 'preferences-card', 'maintenance-card']
    const buttons = w.findAll('.profile-index button')
    expect(buttons).toHaveLength(sections.length)
    for (const [i, id] of sections.entries()) {
      const section = w.get<HTMLElement>('.' + id).element
      const focus = vi.spyOn(section, 'focus')
      section.scrollIntoView = vi.fn()
      await buttons[i]!.trigger('click')
      expect(document.activeElement).toBe(section)
      expect(focus).toHaveBeenCalledWith({ preventScroll: true })
      focus.mockRestore()
      expect(section.scrollIntoView).toHaveBeenCalledOnce()
    }
  } finally { w.unmount(); vi.unstubAllGlobals() }
})
