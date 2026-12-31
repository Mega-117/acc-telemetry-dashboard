<script setup lang="ts">
// ============================================
// Coach/Admin Layout - Area for coach tools and admin management
// ============================================

import { useFirebaseAuth } from '~/composables/useFirebaseAuth'
import { useConfirmedLogout } from '~/composables/useConfirmedLogout'
import { waitForAuthSettled } from '~/utils/authRouteGuard'
import { useI18n } from '~/i18n'

const { t } = useI18n()

const route = useRoute()
const {
  userDisplayName,
  logout: firebaseLogout,
  isAuthenticated,
  isCoach,
  isAdmin,
  isLoading,
} = useFirebaseAuth()
const { runConfirmedLogout } = useConfirmedLogout(firebaseLogout)

// Redirect non-coaches and non-admins
onMounted(async () => {
  await waitForAuthSettled(isLoading)
  if (!isAuthenticated.value) {
    await navigateTo('/')
    return
  }
  if (!isCoach.value && !isAdmin.value) {
    await navigateTo('/panoramica')
  }
})

const handleLogout = async () => {
  await runConfirmedLogout(async () => {
    await navigateTo('/')
  })
}

const goToDashboard = () => {
  navigateTo('/panoramica')
}

const goToProfile = () => {
  navigateTo('/profilo')
}

const goToSettings = () => {
  navigateTo('/impostazioni')
}

// Dynamic badge and title based on role
const areaBadge = computed(() => isAdmin.value ? 'ADMIN' : 'COACH')

const isAdminRouteActive = (path: string) => route.path === path || route.path.startsWith(`${path}/`)
</script>

<template>
  <div class="coach-layout">
    <!-- Coach Header -->
    <header class="coach-header" :class="{ 'coach-header--admin': isAdmin }">
      <div class="coach-header__inner">
        <!-- Back to Dashboard -->
        <button class="back-button" @click="goToDashboard">
          <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2">
            <path d="M19 12H5M12 19l-7-7 7-7"/>
          </svg>
          <span>{{ t('coach.layout.dashboard') }}</span>
        </button>

        <!-- Area Title -->
        <div class="area-title">
          <span class="area-badge">{{ areaBadge }}</span>
        </div>

        <nav v-if="isAdmin" class="admin-nav" :aria-label="t('coach.layout.adminNav')">
          <NuxtLink to="/admin/stato" :aria-current="isAdminRouteActive('/admin/stato') ? 'page' : undefined">
            {{ t('coach.layout.status') }}
          </NuxtLink>
          <NuxtLink to="/admin/cockpit" :aria-current="isAdminRouteActive('/admin/cockpit') ? 'page' : undefined">
            {{ t('coach.layout.cockpit') }}
          </NuxtLink>
          <NuxtLink to="/piloti" :aria-current="isAdminRouteActive('/piloti') ? 'page' : undefined">
            {{ t('coach.layout.users') }}
          </NuxtLink>
          <NuxtLink to="/admin/utilizzo" :aria-current="isAdminRouteActive('/admin/utilizzo') ? 'page' : undefined">{{ t('coach.layout.usage') }}</NuxtLink>
          <NuxtLink to="/admin/archivio-giri" :aria-current="isAdminRouteActive('/admin/archivio-giri') ? 'page' : undefined">{{ t('coach.layout.laps') }}</NuxtLink>
          <NuxtLink to="/admin-diagnostics" :aria-current="isAdminRouteActive('/admin-diagnostics') ? 'page' : undefined">
            {{ t('coach.layout.diagnostics') }}
          </NuxtLink>
          <NuxtLink to="/admin/diagnostic-bundles" :aria-current="isAdminRouteActive('/admin/diagnostic-bundles') ? 'page' : undefined">
            {{ t('coach.layout.bundles') }}
          </NuxtLink>
        </nav>

        <!-- User Dropdown -->
        <UiUserDropdown
          :user-name="userDisplayName"
          @logout="handleLogout"
          @go-to-profile="goToProfile"
          @go-to-settings="goToSettings"
        />
      </div>
    </header>

    <!-- Main Content -->
    <main class="coach-main">
      <slot />
    </main>
  </div>
</template>

<style lang="scss" scoped>
@use '@/assets/scss/racing-chrome';

.coach-layout {
  @include racing-chrome.chrome;
  // Neutral structural accents, separate from health and incident colours.
  --theme-accent: var(--rc-ink);
  --theme-accent-light: var(--rc-ink-label);
  --theme-accent-rgb: 255, 255, 255;
  min-height: 100vh;
  min-height: 100dvh;
  background: transparent;
}

.coach-header { border-bottom: 1px solid var(--rc-section-line); border-image: var(--rc-rule-x) 1; }
.coach-header__inner {
  display: flex;
  align-items: center;
  flex-wrap: wrap;
  gap: 12px 20px;
  max-width: var(--app-content-max-width);
  margin: 0 auto;
  padding: 14px var(--app-page-x) 0;
}
.back-button, .admin-nav a, .area-badge {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  min-height: 44px;
  color: var(--rc-ink);
  font: italic 700 15px/1.2 var(--rc-font-display);
  text-transform: uppercase;
}
.back-button {
  background: transparent;
  border: 0;
  gap: 6px;
  cursor: pointer;
  padding: 0;
}
.area-badge { border-left: 1px solid var(--rc-section-line); border-image: var(--rc-rule-y) 1; min-height: 20px; padding-left: 16px; }
.coach-header__inner :deep(.user-dropdown) { margin-left: auto; min-width: 0; max-width: 42%; }
.coach-header__inner :deep(.dropdown-trigger) { max-width: 100%; }
.coach-header__inner :deep(.user-name) { overflow: hidden; white-space: nowrap; text-overflow: ellipsis; }
.admin-nav {
  order: 3;
  flex-basis: 100%;
  display: flex;
  flex-wrap: wrap;
  gap: 0 8px;
}
.admin-nav a {
  padding: 0 12px;
  color: var(--rc-ink-eyebrow);
  text-decoration: none;
  border-bottom: 3px solid transparent;
}
.admin-nav a:hover, .admin-nav a[aria-current="page"] { color: var(--rc-ink); border-color: var(--rc-red); }
.back-button:hover { color: var(--rc-ink-eyebrow); }
.admin-nav a:focus-visible, .back-button:focus-visible { outline: 2px solid currentColor; outline-offset: -2px; }
.coach-header:not(.coach-header--admin) { padding-bottom: 14px; }

.coach-main {
  --app-wide-page-pad: 0px;
  max-width: var(--app-main-max-width, var(--app-content-max-width));
  margin: 0 auto;
  padding: var(--app-content-top-space) var(--app-page-x) 32px;
  font-family: var(--rc-font-body);
  font-variant-numeric: tabular-nums;
  :deep(:is(code, pre, kbd)) { font-family: var(--rc-font-body); }
  :deep(.refresh-button) { font: italic 700 15px/1.2 var(--rc-font-display); text-transform: uppercase; }
  :deep(.context-line) { display: flex; flex-wrap: wrap; align-items: center; gap: 6px; }
}
.coach-layout .coach-main :deep(:is(h1, h2, .page-title)) {
  font-family: var(--rc-font-display);
  font-style: italic;
  font-weight: 700;
  text-transform: uppercase;
  overflow-wrap: anywhere;
}
.coach-layout .coach-main :deep(:is(button, input, select, textarea)) { border-radius: 0; }
@media (pointer: coarse) {
  .coach-main :deep(:is(button, select, input:not([type="checkbox"], [type="radio"]))) { min-height: 44px; }
}
@media (max-width: 760px) {
  .coach-main { padding-inline: 16px; }
  .coach-header__inner { gap: 6px; padding: 8px 12px 0; }
  .coach-header__inner :deep(.dropdown-trigger) { padding: 0 8px; gap: 4px; }
  .coach-header__inner :deep(.user-name) { font-size: 15px; }
  .area-badge { padding-left: 8px; }
  .admin-nav { gap: 0; }
  .admin-nav a { padding-inline: 6px; font-size: 14px; flex: 1 0 auto; }
}
@media (max-width: 1100px), (pointer: coarse) {
  .coach-main :deep(:is(input:not([type=checkbox],[type=radio]),select)) { min-width: 0; max-width: 100%; min-height: 44px; font-size: 16px; }
}
</style>
