<script setup lang="ts">
// ============================================
// Dashboard Layout - Wraps authenticated pages
// ============================================

import AppNews from '~/components/news/AppNews.vue'
import { useAppNews } from '~/composables/useAppNews'
import { hasReferencesPage, referencesDemoLink } from '~/services/voice/referencesPage'
import { useFirebaseAuth } from '~/composables/useFirebaseAuth'
import { useConfirmedLogout } from '~/composables/useConfirmedLogout'
import { provideHeaderBack } from '~/composables/useHeaderBack'
import { useTouchLayout, useTouchViewport } from '~/composables/usePhoneLayout'
import { useI18n } from '~/i18n'

const { t } = useI18n()
// PIP-823: phones and tablets have their own header (one row) and its navigation at the bottom.
const isTouch = useTouchLayout()
const touchBox = useTouchViewport(isTouch)
// The bar and the header leave room for the notch and the home line of an iPhone: only the pages that do may go under them.
useHead({ meta: [{ name: 'viewport', content: 'width=device-width, initial-scale=1, viewport-fit=cover' }] })

const router = useRouter()
const headerBack = provideHeaderBack(() => router.back())

const { userDisplayName, userEmail, logout: firebaseLogout } = useFirebaseAuth()
const { runConfirmedLogout } = useConfirmedLogout(firebaseLogout)
const route = useRoute()
const pageNav = shallowRef<HTMLElement | null>(null)
provide('dashboardPageNav', pageNav)
// Each newly mounted page owns its scroll position. Do not reset the outgoing
// page while an asynchronous destination is still preparing.

// PIP-817 (rule N8): "Aprili nel programma" of Ctrl+K - this window may be starting now, or already open
type AskedPageApi = { takeAskedPage?: () => Promise<string | null>, onPageAsked?: (callback: () => void) => () => void }
const news = useAppNews()
let stopAsked: (() => void) | undefined
async function goToAskedPage(api: AskedPageApi | undefined) {
  if (await api?.takeAskedPage?.().catch(() => null) !== 'references-demo' || !hasReferencesPage()) return
  if (news.visible.value) news.close()
  await navigateTo(referencesDemoLink(useRouter().currentRoute.value) as never)
}
onMounted(() => {
  const api = (window as Window & { electronAPI?: AskedPageApi }).electronAPI
  stopAsked = api?.onPageAsked?.(() => { void goToAskedPage(api) })
  void goToAskedPage(api)
})
onBeforeUnmount(() => stopAsked?.())

// Inject profile navigation from app.vue
const goToProfile = inject<() => void>('goToProfile')
const goToSettings = inject<() => void>('goToSettings')

// Determine active tab from route path
const activeTab = computed(() => {
  const path = route.path
  if (path === '/profilo' || path === '/impostazioni') return undefined
  if (path.startsWith('/sessioni')) return 'sessioni'
  if (path.startsWith('/dati')) return 'dati'
  if (path.startsWith('/piste')) return 'piste'
  if (path.startsWith('/pitwall')) return 'pitwall'
  if (path.startsWith('/spotter') || path.startsWith('/dev-voice-lab')) return 'spotter'
  if (path.startsWith('/area-pilota')) return 'area-pilota'
  if (path.startsWith('/hud') || path.startsWith('/test-hud')) return 'hud'
  return 'panoramica'
})

// Display name
const displayName = computed(() => {
  if (userDisplayName.value) return userDisplayName.value
  if (userEmail.value) return userEmail.value.split('@')[0]
  return t('topBar.user')
})

// Handlers
const handleLogout = async () => {
  await runConfirmedLogout(async () => {
    await navigateTo('/')
  })
}

const handleGoToProfile = () => {
  if (goToProfile) goToProfile()
}

const handleGoToSettings = () => {
  if (goToSettings) goToSettings()
}
</script>

<template>
  <div class="dashboard-layout" :style="touchBox" :class="{ 'dashboard-layout--phone': isTouch }">
    <!-- Sticky Header: TopBar + TabsBar -->
    <div class="dashboard-sticky-header">
      <LayoutPhoneTopBar v-if="isTouch" :back-label="headerBack?.label()" @back="headerBack?.run()" />
      <LayoutTopBar
        v-else
        :user-name="displayName"
        @logout="handleLogout"
        @go-to-profile="handleGoToProfile"
        @go-to-settings="handleGoToSettings"
      />

      <div ref="pageNav" class="page-nav" />
      <LayoutTabsBarRouter :phone="isTouch" :active-tab="activeTab" :back-label="headerBack?.label()" @back="headerBack?.run()" />
    </div>

    <BetaSeatsNotice />
    <ElectronLocalProfileStatus />
    <!-- PIP-571: introduzione al primo avvio, una volta per utente e installazione -->
    <OnboardingIntro />
    <!-- Owner 22/12: what is new, once per PC after an update -->
    <AppNews />
    <!-- PIP-698: no privacy window; the usage choice made at registration is applied once, silently -->
    <RegistrationUsageChoice />
    <!-- Page Content with transitions -->
    <main class="dashboard-viewport">
      <slot></slot>
    </main>
  </div>
</template>

<style lang="scss" scoped>
@use '@/assets/scss/racing-chrome';
@use '@/assets/scss/phone' as phone;
.dashboard-layout {
  @include racing-chrome.chrome;
  height: var(--dashboard-viewport-height, 100dvh);
  min-height: 0;
  display: flex;
  flex-direction: column;
  overflow: hidden;
  background: transparent;
}

.dashboard-sticky-header {
  position: relative;
  flex: 0 0 auto;
  top: 0;
  z-index: 100;
  background: transparent;
}

.page-nav:has(> nav) + :deep(.tabsbar) { display:none }
.dashboard-viewport {
  position: relative; // Anchor the outgoing page during the crossfade.
  flex: 1;
  width: 100%; min-height: 0; box-sizing: border-box;
  --page-bottom-space: 24px;
}
// Every route owns its scrolling and sizing. The shell must never change based
// on descendants: two different pages coexist during a crossfade.
.dashboard-viewport {
  overflow: hidden;
  display: flex;
  flex-direction: column;
}
// 06/11: the page fade, our own (Nuxt's page transition kept every page left in memory, nuxt.config.ts). Each new
// page's root fades in once it is ready; the old one goes at once (it stayed on screen while the new one prepared).
.dashboard-viewport > :deep(*) {
  animation: rc-page-in 200ms ease-out both;
  flex: 1 1 0%;
  height: 100%;
  min-height: 0;
  overflow-y: auto;
  overflow-x: hidden;
  scrollbar-gutter: stable;
  overscroll-behavior-y: contain;
}
// Page-local positioning (e.g. Pitwall's position:relative) must not put the
// outgoing page back in flex flow and halve the incoming page's height.
.dashboard-viewport > :deep(.page-fade-leave-active) {
  position: absolute;
  inset: 0;
  width: 100%;
  height: 100%;
  flex: none;
  pointer-events: none;
}
// 02/11: the centre column of every page lines up with the menu above (same sides as the top bar).
.dashboard-layout :deep(:is(button, input:not([type="radio"], [type="range"]), select, textarea, .phone-nav__badge)) {
  border-radius: 0;
}
.dashboard-viewport > :deep(.page-container) {
  padding-left: var(--app-page-x);
  padding-right: calc(var(--app-page-x) - var(--app-page-scrollbar));
}
.dashboard-viewport > :deep(.sessions-page) {
  overflow: hidden;
  --page-bottom-space: 0px;
}
.dashboard-viewport > :deep(:not(.sessions-page)) {
  mask-image: var(--app-scroll-fade-mask);
}
.dashboard-viewport > :deep(.page-container:has(.racing-overview)) {
  --page-bottom-space: 22px;
  padding-bottom: 22px;
  display: flex;
  flex-direction: column;
}
.dashboard-viewport :deep(.racing-overview) { flex: 1 0 auto; }
// The lobby consumes the actual space below the application chrome. Only its
// lists scroll; the live room and narrow/very short windows retain page scrolling.
@media (min-width: 721px) and (min-height: 650px) {
  .dashboard-viewport > :deep(.pitwall-route:has(.pwc--home)) {
    display: flex; flex-direction: column; overflow: hidden;
    :deep(.pwc.pwc--home) { flex: 1; min-height: 0; display: flex; flex-direction: column; padding-bottom: 16px; }
    :deep(.pwc--home .pwc-home) { flex: 1; height: auto; min-height: 0; }
    :deep(.pitwall-dev-views) { flex: 0 0 auto; width: 100%; padding-bottom: 8px; }
  }
}
// Keep both bars on the same visible surface after Safari restores a tab.
.dashboard-layout--phone {
  position: relative;
  top: var(--phone-visible-top, 0px);
  height: var(--phone-visible-height, 100dvh);
  box-sizing: border-box;
  padding-bottom: calc(var(--phone-nav-size) + env(safe-area-inset-bottom, 0px));
  .dashboard-sticky-header { position: static; }
  :deep(.phone-nav) { position: absolute; }
}
@include phone.rail {
  .dashboard-layout--phone { padding: 0 env(safe-area-inset-right, 0px) 0 calc(var(--phone-nav-size) + env(safe-area-inset-left, 0px)); }
}
@include phone.phone {
  // 16 px sides on a phone; phone scrollbars take no room.
  .dashboard-viewport > :deep(.page-container) { padding-left: 16px; padding-right: 16px; }
  .dashboard-viewport > :deep(.page-container:has(.racing-overview)) { padding-bottom: 14px; }
}
@keyframes rc-page-in { from { opacity: 0; } }
@media (prefers-reduced-motion: reduce) { .dashboard-viewport > :deep(*) { animation: none; } }
</style>
