<script setup lang="ts">
// PIP-823 (owner 26/12): the navigation of the phone. A bar at the bottom, under the thumb, with the four sections used
// away from the PC and the Menu for all the rest; with the phone on its side the same bar stands on the left, because
// height is what is missing there. The sections come from TabsBarRouter: one list for PC and phone.
// A tablet has room for all the sections: there the Menu keeps only what is not a section.
import DiscordIcon from '~/components/ui/DiscordIcon.vue'
import { Settings, ChartColumnIncreasing, Database, Gauge, Headset, House, List, LogOut, Menu, MonitorPlay, Route, Sparkles, User, Users, Volume2, Wrench } from '@lucide/vue'
import { useAppNews, useAppNewsButton } from '~/composables/useAppNews'
import { useConfirmedLogout } from '~/composables/useConfirmedLogout'
import { useDevToolsAccess } from '~/composables/useDevToolsAccess'
import { useFirebaseAuth } from '~/composables/useFirebaseAuth'
import { usePhoneLayout } from '~/composables/usePhoneLayout'
import RcModal from '~/components/ui/RcModal.vue'
import { useI18n, type TranslationKey } from '~/i18n'
import { DISCORD_INVITE_URL } from '~/utils/communityLinks'

interface Tab { id: string, label: string, to: string }
const props = defineProps<{ tabs: Tab[], pitwallPending: number, showStatistics?: boolean }>()
const emit = defineEmits<{ tab: [tab: Tab] }>()
const { t } = useI18n()
const route = useRoute()
const router = useRouter()
const { userDisplayName, userEmail, isCoach, isAdmin, logout } = useFirebaseAuth()
const { canAccessDevTools } = useDevToolsAccess()
const { runConfirmedLogout } = useConfirmedLogout(logout)

const ICONS: Record<string, unknown> = { panoramica: House, sessioni: List, piste: Route, pitwall: Headset, spotter: Volume2, hud: Gauge, dati: Database }
const MAIN = ['panoramica', 'sessioni', 'piste', 'pitwall']
const isPhone = usePhoneLayout()
const main = computed(() => isPhone.value ? props.tabs.filter(tab => MAIN.includes(tab.id)) : props.tabs)
const more = computed(() => props.tabs.filter(tab => !main.value.includes(tab)))
const isActive = (to: string) => route.path === to || route.path.startsWith(`${to}/`)
const onMain = computed(() => main.value.some(tab => isActive(tab.to)))
const name = computed(() => userDisplayName.value || userEmail.value?.split('@')[0] || t('topBar.user'))

const news = useAppNews()
const newsButton = useAppNewsButton()
const open = ref(false)
// As in the menu of the PC: only the Suite of this PC has settings (a tablet PC used without a mouse).
const hasSettings = ref(false)
onMounted(() => {
  const api = (window as Window & { electronAPI?: { localIdentityRole?: string, controlsGetState?: unknown } }).electronAPI
  hasSettings.value = api?.localIdentityRole === 'primary' && !!api.controlsGetState
})
const tutorialOpen = ref(false)

// The Menu has its own place in the browser history, at the same address: the phone's "back" closes it and stays on the
// page, even on the first page opened. Whatever closes it takes that place away before anything else happens.
let closed: (() => void) | null = null
function show() {
  window.history.pushState({ ...window.history.state, phoneMenu: true }, '')
  open.value = true
}
function close() {
  if (!open.value) return Promise.resolve()
  open.value = false
  if (!window.history.state?.phoneMenu) return Promise.resolve()
  return new Promise<void>((resolve) => { closed = resolve; window.history.back() })
}
function onPopState() { open.value = false; closed?.(); closed = null }
onMounted(() => window.addEventListener('popstate', onPopState))
onBeforeUnmount(() => window.removeEventListener('popstate', onPopState))

async function go(to: string, tab?: Tab) {
  await close()
  if (tab) emit('tab', tab)
  // The menu popstate can still be running Nuxt middleware. navigateTo would
  // return a redirect to this click handler instead of starting navigation.
  await router.push(to)
}
async function showTutorial() { await close(); tutorialOpen.value = true }
async function showNews() { await close(); news.open(); news.markSeen() }
async function leave() {
  await close()
  await runConfirmedLogout(async () => { await navigateTo('/') })
}
</script>

<template>
  <nav class="phone-nav" :aria-label="t('nav.aria')">
    <NuxtLink
      v-for="tab in main" :key="tab.id" :to="tab.to" class="phone-nav__item" :class="{ 'is-active': isActive(tab.to) }"
      :aria-current="isActive(tab.to) ? 'page' : undefined" @click="emit('tab', tab)"
    >
      <component :is="ICONS[tab.id]" :size="22" :stroke-width="1.8" aria-hidden="true" />
      <span>{{ t(tab.label as TranslationKey) }}</span>
      <b v-if="tab.id === 'pitwall' && pitwallPending" class="phone-nav__badge">{{ pitwallPending > 9 ? '9+' : pitwallPending }}</b>
    </NuxtLink>
    <button type="button" class="phone-nav__item" :class="{ 'is-active': open || !onMain }" aria-haspopup="dialog" :aria-expanded="open" @click="show">
      <Menu :size="22" :stroke-width="1.8" aria-hidden="true" /><span>{{ t('nav.menu') }}</span>
    </button>
  </nav>

  <RcModal :open="open" :title="name" :eyebrow="t('nav.menu')" @close="close">
    <ul class="phone-menu__list phone-menu__shortcuts">
      <li><button type="button" @click="showTutorial"><MonitorPlay :size="20" aria-hidden="true" />{{ t('userMenu.tutorial') }}</button></li>
      <li><a :href="DISCORD_INVITE_URL" target="_blank" rel="noopener" @click="close"><DiscordIcon width="20" height="20" />{{ t('userMenu.discord') }}</a></li>
      <li><button type="button" @click="go('/profilo')"><User :size="20" aria-hidden="true" />{{ t('userMenu.profile') }}</button></li>
    </ul>
    <ul class="phone-menu__list">
      <li v-for="tab in more" :key="tab.id"><button type="button" :aria-current="isActive(tab.to) ? 'page' : undefined" @click="go(tab.to, tab)"><component :is="ICONS[tab.id]" :size="20" aria-hidden="true" />{{ t(tab.label as TranslationKey) }}</button></li>
      <li v-if="showStatistics"><button type="button" :aria-current="isActive('/statistiche') ? 'page' : undefined" @click="go('/statistiche')"><ChartColumnIncreasing :size="20" aria-hidden="true" />{{ t('nav.statistics') }}</button></li>
    </ul>
    <ul class="phone-menu__list phone-menu__list--plain">
      <li v-if="hasSettings"><button type="button" @click="go('/impostazioni')"><Settings :size="20" aria-hidden="true" />{{ t('userMenu.settings') }}</button></li>
      <li v-if="newsButton.current.value"><button type="button" @click="showNews"><Sparkles :size="20" aria-hidden="true" />{{ t('controlKNews.button') }}</button></li>
      <li v-if="isCoach || isAdmin"><button type="button" @click="go(isAdmin ? '/admin/stato' : '/piloti')"><Users :size="20" aria-hidden="true" />{{ isAdmin ? t('topBar.adminCockpit') : t('topBar.myDrivers') }}</button></li>
      <li v-if="canAccessDevTools"><button type="button" @click="go('/dev')"><Wrench :size="20" aria-hidden="true" />DEV</button></li>
      <li><button type="button" class="is-leave" @click="leave"><LogOut :size="20" aria-hidden="true" />{{ t('userMenu.logout') }}</button></li>
    </ul>
  </RcModal>
  <TutorialDialog v-if="tutorialOpen" @close="tutorialOpen = false" />
</template>

<style scoped lang="scss">
@use '@/assets/scss/phone' as phone;
.phone-nav {
  position: fixed; z-index: 100; inset: auto 0 0; display: flex; box-sizing: border-box; height: calc(var(--phone-nav-size) + env(safe-area-inset-bottom, 0px));
  padding: 0 env(safe-area-inset-right, 0px) env(safe-area-inset-bottom, 0px) env(safe-area-inset-left, 0px);
  border-top: 1px solid var(--rc-section-line); border-image: var(--rc-rule-x) 1; background: var(--rc-page);
}
.phone-nav__item {
  position: relative; flex: 1 1 0; min-width: 0; display: flex; flex-direction: column; align-items: center; justify-content: center; gap: 5px; padding: 0;
  border: 0; background: none; color: var(--rc-ink-eyebrow); text-decoration: none; cursor: pointer; -webkit-tap-highlight-color: transparent;
  font: italic 700 11px/1 'Racer Display', 'Arial Narrow', sans-serif; text-transform: uppercase;
  &.is-active { color: var(--rc-ink); }
  &.is-active::before { content: ''; position: absolute; top: -1px; left: 18%; right: 18%; height: 3px; background: var(--rc-red); clip-path: polygon(0 0, 100% 0, calc(100% - 3px) 100%, 3px 100%); }
  &:focus-visible { outline: 2px solid var(--rc-ink); outline-offset: -3px; }
}
.phone-nav__badge { position: absolute; top: 6px; left: calc(50% + 6px); display: grid; place-items: center; min-width: 16px; height: 16px; padding: 0 4px; box-sizing: border-box; border-radius: 8px; background: var(--rc-red); color: var(--rc-ink); font: 700 11px/1 var(--rc-font-body); }
@include phone.rail {
  .phone-nav__item { font-size: 10px; }
  .phone-nav { inset: 0 auto 0 0; flex-direction: column; width: calc(var(--phone-nav-size) + env(safe-area-inset-left, 0px)); height: auto; border-top: 0; border-right: 1px solid var(--rc-section-line); border-image: var(--rc-rule-y) 1; padding: env(safe-area-inset-top, 0px) 0 env(safe-area-inset-bottom, 0px) env(safe-area-inset-left, 0px); }
  .phone-nav__item.is-active::before { inset: 22% -1px 22% auto; width: 3px; height: auto; clip-path: polygon(0 3px, 100% 0, 100% 100%, 0 calc(100% - 3px)); }
}
.phone-menu__list { display: grid; grid-template-columns: repeat(auto-fit, minmax(132px, 1fr)); gap: 8px; margin: 0; padding: 0; list-style: none; }
.phone-menu__list button, .phone-menu__list a {
  display: flex; align-items: center; gap: 12px; box-sizing: border-box; width: 100%; min-height: 52px; padding: 0 14px; border: 1px solid var(--rc-section-line); background: transparent; color: var(--rc-ink);
  font: italic 700 15px/1.1 'Racer Display', 'Arial Narrow', sans-serif; text-transform: uppercase; text-align: left; text-decoration: none; cursor: pointer;
  &[aria-current='page'] { border-color: var(--rc-red); }
  &:focus-visible { outline: 2px solid var(--rc-ink); outline-offset: -3px; }
}
.phone-menu__list--plain { display: block; margin-top: 16px; border-top: 1px solid var(--rc-section-line); border-image: var(--rc-rule-x) 1; }
.phone-menu__list--plain button, .phone-menu__list--plain a { min-height: 48px; padding: 0 4px; border: 0; border-bottom: 1px solid var(--rc-section-line); border-image: var(--rc-rule-x) 1; font: 500 15px/1.2 var(--rc-font-body); text-transform: none; }
.phone-menu__list--plain .is-leave { color: var(--rc-danger-text); border-bottom: 0; }
.phone-menu__shortcuts {
  grid-template-columns: repeat(3,minmax(0,1fr)); margin-bottom: 16px; gap: 0; border-block: 1px solid var(--rc-section-line); border-image: var(--rc-rule-x) 1;
  button, a { flex-direction: column; justify-content: center; padding: 8px 0; gap: 5px; border: 0; font-size: 13px; }
}
</style>
