<script setup lang="ts">
import DiscordIcon from '~/components/ui/DiscordIcon.vue'
// ============================================
// UserDropdown - User menu dropdown component
// ============================================

import { onMounted, ref } from 'vue'
import { useI18n } from '~/i18n'
import { DISCORD_INVITE_URL } from '~/utils/communityLinks'

const { t } = useI18n()

const props = defineProps<{
  userName: string
}>()

const emit = defineEmits<{
  logout: []
  goToProfile: []
  goToSettings: []
}>()

const isOpen = ref(false)
const showSettings = ref(false)
// PIP-661: Segnala problema, from the same menu everywhere.
const reportOpen = ref(false)
// Hidden for the beta (product decision 28/10): the dialog and its limits stay, the menu entry does not show.
const SHOW_REPORT_PROBLEM = false
const openReport = () => { closeDropdown(); reportOpen.value = true }
// User 28/11: the ACC tutorial videos in a window, from the same menu.
const tutorialOpen = ref(false)
const openTutorial = () => { closeDropdown(); tutorialOpen.value = true }

onMounted(() => {
  const api = (window as Window & {
    electronAPI?: { localIdentityRole?: string; controlsGetState?: () => Promise<unknown> }
  }).electronAPI
  showSettings.value = api?.localIdentityRole === 'primary' && !!api.controlsGetState
})

const toggleDropdown = () => {
  isOpen.value = !isOpen.value
}

const closeDropdown = () => {
  isOpen.value = false
}

const handleProfile = () => {
  closeDropdown()
  emit('goToProfile')
}

const handleSettings = () => {
  closeDropdown()
  emit('goToSettings')
}

const handleLogout = () => {
  emit('logout')
  closeDropdown()
}
</script>

<template>
  <div class="user-dropdown" v-click-outside="closeDropdown">
    <!-- Trigger Button -->
    <button class="dropdown-trigger" @click="toggleDropdown">
      <span class="user-name">{{ userName }}</span>
      <svg 
        class="arrow-icon" 
        :class="{ 'arrow-icon--open': isOpen }"
        width="12" 
        height="12" 
        viewBox="0 0 12 12" 
        fill="none"
      >
        <path 
          d="M3 4.5L6 7.5L9 4.5" 
          stroke="currentColor" 
          stroke-width="1.5" 
          stroke-linecap="round" 
          stroke-linejoin="round"
        />
      </svg>
    </button>

    <!-- Dropdown Menu -->
    <Transition name="dropdown">
      <div v-if="isOpen" class="dropdown-menu">
        <button class="dropdown-item" @click="handleProfile">
          <svg class="item-icon" width="16" height="16" viewBox="0 0 16 16" fill="none">
            <circle cx="8" cy="5" r="3" stroke="currentColor" stroke-width="1.5"/>
            <path d="M2 14c0-3 2.5-5 6-5s6 2 6 5" stroke="currentColor" stroke-width="1.5" stroke-linecap="round"/>
          </svg>
          {{ t('userMenu.profile') }}
        </button>
        <button v-if="showSettings" class="dropdown-item" @click="handleSettings">
          <!-- PIP-676: a gear, not a clock. -->
          <svg class="item-icon item-icon--settings" width="16" height="16" viewBox="0 0 24 24" fill="none">
            <path d="M12.22 2h-.44a2 2 0 0 0-2 2v.18a2 2 0 0 1-1 1.73l-.43.25a2 2 0 0 1-2 0l-.15-.08a2 2 0 0 0-2.73.73l-.22.38a2 2 0 0 0 .73 2.73l.15.1a2 2 0 0 1 1 1.72v.51a2 2 0 0 1-1 1.74l-.15.09a2 2 0 0 0-.73 2.73l.22.38a2 2 0 0 0 2.73.73l.15-.08a2 2 0 0 1 2 0l.43.25a2 2 0 0 1 1 1.73V20a2 2 0 0 0 2 2h.44a2 2 0 0 0 2-2v-.18a2 2 0 0 1 1-1.73l.43-.25a2 2 0 0 1 2 0l.15.08a2 2 0 0 0 2.73-.73l.22-.39a2 2 0 0 0-.73-2.73l-.15-.08a2 2 0 0 1-1-1.74v-.5a2 2 0 0 1 1-1.74l.15-.09a2 2 0 0 0 .73-2.73l-.22-.38a2 2 0 0 0-2.73-.73l-.15.08a2 2 0 0 1-2 0l-.43-.25a2 2 0 0 1-1-1.73V4a2 2 0 0 0-2-2z" stroke="currentColor" stroke-width="2.25" stroke-linejoin="round"/>
            <circle cx="12" cy="12" r="3" stroke="currentColor" stroke-width="2.25"/>
          </svg>
          {{ t('userMenu.settings') }}
        </button>
        <button v-if="SHOW_REPORT_PROBLEM" class="dropdown-item" @click="openReport">
          <svg class="item-icon" width="16" height="16" viewBox="0 0 16 16" fill="none">
            <path d="M8 2l6.5 11.5h-13z" stroke="currentColor" stroke-width="1.5" stroke-linejoin="round"/>
            <path d="M8 6.5v3.2M8 11.6v.2" stroke="currentColor" stroke-width="1.5" stroke-linecap="round"/>
          </svg>
          {{ t('userMenu.report') }}
        </button>
        <button class="dropdown-item" data-testid="user-menu-tutorial" @click="openTutorial">
          <svg class="item-icon" width="16" height="16" viewBox="0 0 16 16" fill="none" aria-hidden="true">
            <rect x="1.75" y="3" width="12.5" height="10" rx="1.5" stroke="currentColor" stroke-width="1.5"/>
            <path d="M6.5 6v4l3.5-2z" fill="currentColor"/>
          </svg>
          {{ t('userMenu.tutorial') }}
        </button>
        <!-- PIP-672: the community; the program opens it in the system browser. -->
        <a class="dropdown-item dropdown-item--link" :href="DISCORD_INVITE_URL" target="_blank" rel="noopener" @click="closeDropdown">
          <!-- PIP-676: the Discord logo, not a speech bubble. -->
          <DiscordIcon class="item-icon item-icon--discord" />
          {{ t('userMenu.discord') }}
        </a>
        <div class="dropdown-divider"></div>
        <button class="dropdown-item dropdown-item--danger" @click="handleLogout">
          <svg class="item-icon" width="16" height="16" viewBox="0 0 16 16" fill="none">
            <path d="M6 2H4a2 2 0 00-2 2v8a2 2 0 002 2h2M11 11l3-3-3-3M14 8H6" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round"/>
          </svg>
          {{ t('userMenu.logout') }}
        </button>
      </div>
    </Transition>
    <ReportProblemDialog v-if="reportOpen" @close="reportOpen = false" />
    <TutorialDialog v-if="tutorialOpen" @close="tutorialOpen = false" />
  </div>
</template>

<style lang="scss" scoped>
@use '@/assets/scss/racing-modal' as modal;
@use '@/assets/scss/variables' as *;

$font-family: $font-primary;
$color-racing-red: $racing-red;
$color-racing-orange: $racing-orange;

.user-dropdown {
  position: relative;
}

// === TRIGGER BUTTON ===
.dropdown-trigger {
  display: flex;
  align-items: center;
  gap: 8px;
  padding: 10px 16px;
  background: rgba(255, 255, 255, 0.05);
  border: 1px solid rgba(255, 255, 255, 0.1);
  border-radius: 10px;
  color: var(--rc-ink);
  font-family: $font-family;
  font-size: 14px;
  font-weight: 500;
  cursor: pointer;
  transition: all 0.2s ease;

  &:hover {
    background: rgba(255, 255, 255, 0.1);
    border-color: rgba($color-racing-red, 0.4);
  }
}

.user-name {
  max-width: 150px;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.arrow-icon {
  color: rgba(255, 255, 255, 0.5);
  transition: transform 0.2s ease;

  &--open {
    transform: rotate(180deg);
  }
}

// === DROPDOWN MENU ===
.dropdown-menu {
  position: absolute;
  top: calc(100% + 8px);
  right: 0;
  min-width: 200px;
  padding: 8px;
  background: #1a1a22;
  border: 1px solid rgba(255, 255, 255, 0.1);
  border-radius: 12px;
  box-shadow: 0 10px 40px rgba(0, 0, 0, 0.5);
  z-index: 100;
}

.dropdown-item {
  display: flex;
  align-items: center;
  gap: 10px;
  width: 100%;
  padding: 12px 14px;
  background: none;
  border: none;
  border-radius: 8px;
  color: rgba(255, 255, 255, 0.8);
  font-family: $font-family;
  font-size: 14px;
  text-align: left;
  cursor: pointer;
  transition: all 0.15s ease;
  text-decoration: none; // PIP-672: the Discord entry is a link

  &:hover:not(:disabled) {
    background: rgba(255, 255, 255, 0.08);
    color: var(--rc-ink);
  }

  &--disabled {
    opacity: 0.4;
    cursor: not-allowed;
  }

  &--danger {
    color: $color-racing-red;

    &:hover {
      background: rgba($color-racing-red, 0.1);
    }
  }
}

.item-icon {
  flex-shrink: 0;
  opacity: 0.7;
}

.dropdown-divider {
  height: 1px;
  margin: 8px 0;
  background: var(--rc-rule-x-soft);
}

// === TRANSITION ===
.dropdown-enter-active,
.dropdown-leave-active {
  transition: all 0.2s ease;
}

.dropdown-enter-from,
.dropdown-leave-to {
  opacity: 0;
  transform: translateY(-8px);
}
.user-dropdown:has(.dropdown-menu)::before {
  content: ''; position: fixed; inset: 0; pointer-events: none;
  @include modal.veil(3px);
  background: rgb(0 0 0 / 14%);
}
.user-dropdown:has(.dropdown-menu) > :is(summary,button) { position: relative; }
</style>
