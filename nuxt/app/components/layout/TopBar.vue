<script setup lang="ts">
import { PRODUCT } from '../../../shared/productIdentity'
// ============================================
// TopBar - Application header
// ============================================

import { computed, ref, onMounted } from 'vue'
import { useFirebaseAuth } from '~/composables/useFirebaseAuth'
import { useDevToolsAccess } from '~/composables/useDevToolsAccess'
import { Sparkles } from '@lucide/vue'
import { useAppNews, useAppNewsButton } from '~/composables/useAppNews'
import PitwallConceptBell from '~/components/pitwall/concept/PitwallConceptBell.vue'
import { useI18n } from '~/i18n'

const brandBase = useRuntimeConfig().app.baseURL
const { t } = useI18n()

const props = defineProps<{
  userName?: string
}>()

const emit = defineEmits<{
  logout: []
  goToProfile: []
  goToSettings: []
}>()

const { isCoach, isAdmin } = useFirebaseAuth()
// Accesso DEV (PIP-114): visibile solo admin + localhost/dev, mai in produzione.
const { canAccessDevTools } = useDevToolsAccess()
const displayName = computed(() => props.userName ?? t('topBar.user'))
const showVoiceControls = false
// PIP-817 (rule N2): the window "Novità" at hand, until "Nascondi"
const news = useAppNews()
const newsButton = useAppNewsButton()
const showNotificationBell = false

const goToCoachArea = () => {
  // PIP-540: l'admin entra dalla pagina Stato (problemi in chiaro), il Cockpit resta a un clic.
  navigateTo(isAdmin.value ? '/admin/stato' : '/piloti')
}

// ============================================
// Voice Assistant (TTS Server + Fallback)
// ============================================
const TTS_SERVER = 'http://localhost:5111'

interface TTSVoice {
  id: string
  name: string
  engine: string
  gender: string
  quality: string
  description: string
}

const isSpeaking = ref(false)
const availableVoices = ref<TTSVoice[]>([])
const selectedVoice = ref('')
const ttsServerAvailable = ref(false)
const showVoiceDropdown = ref(false)

// Fetch voices from TTS server
async function loadVoices() {
  try {
    const res = await fetch(`${TTS_SERVER}/voices`, { signal: AbortSignal.timeout(2000) })
    if (!res.ok) throw new Error('Server non raggiungibile')
    const data = await res.json()
    availableVoices.value = data.voices || []
    ttsServerAvailable.value = availableVoices.value.length > 0
    const firstVoice = availableVoices.value[0]
    if (firstVoice && !selectedVoice.value) {
      selectedVoice.value = firstVoice.id
    }
    console.log(`[VOICE] TTS Server: ${availableVoices.value.length} voci disponibili`)
  } catch {
    ttsServerAvailable.value = false
    console.log('[VOICE] TTS Server non disponibile, uso Web Speech API')
  }
}

async function speakGreeting() {
  const text = `Ciao ${displayName.value}!`

  if (ttsServerAvailable.value && selectedVoice.value) {
    // Use TTS Server (Kokoro/Piper)
    await speakWithServer(text)
  } else {
    // Fallback: Web Speech API
    speakWithBrowser(text)
  }
}

async function speakWithServer(text: string) {
  if (isSpeaking.value) return
  isSpeaking.value = true

  try {
    const url = `${TTS_SERVER}/speak?text=${encodeURIComponent(text)}&voice=${encodeURIComponent(selectedVoice.value)}`
    console.log(`[VOICE] Server TTS: "${text}" → ${selectedVoice.value}`)

    const res = await fetch(url)
    if (!res.ok) throw new Error(`Errore server: ${res.status}`)

    const blob = await res.blob()
    const audioUrl = URL.createObjectURL(blob)
    const audio = new Audio(audioUrl)

    audio.onended = () => {
      isSpeaking.value = false
      URL.revokeObjectURL(audioUrl)
    }
    audio.onerror = () => {
      isSpeaking.value = false
      URL.revokeObjectURL(audioUrl)
    }

    await audio.play()
  } catch (e) {
    console.error('[VOICE] Errore TTS server:', e)
    isSpeaking.value = false
  }
}

function speakWithBrowser(text: string) {
  if (!('speechSynthesis' in window)) return

  window.speechSynthesis.cancel()
  const utterance = new SpeechSynthesisUtterance(text)
  const voices = window.speechSynthesis.getVoices()
  const italianVoice = voices.find(v => v.lang.startsWith('it'))
  if (italianVoice) utterance.voice = italianVoice
  utterance.lang = 'it-IT'
  utterance.rate = 1.0

  utterance.onstart = () => { isSpeaking.value = true }
  utterance.onend = () => { isSpeaking.value = false }
  utterance.onerror = (_e: SpeechSynthesisErrorEvent) => { isSpeaking.value = false }

  window.speechSynthesis.speak(utterance)
}

function toggleVoiceDropdown() {
  showVoiceDropdown.value = !showVoiceDropdown.value
}

// Load voices on mount
onMounted(() => {
  if (showVoiceControls) {
    loadVoices()
  }
  // Preload browser voices as fallback
  if ('speechSynthesis' in window) {
    window.speechSynthesis.getVoices()
  }
})
</script>


<template>
  <header class="topbar">
    <div class="topbar__inner">
      <!-- Logo -->
      <div class="topbar__brand">
        <img class="brand-logo" :src="`${brandBase}branding/racercore-horizontal-v1.svg`" :alt="PRODUCT.displayName" width="240" height="36" />
      </div>

      <!-- Spacer -->
      <div class="topbar__spacer"></div>

      <div v-if="canAccessDevTools || isCoach || isAdmin" class="topbar__role-tools" role="group" :aria-label="t('topBar.roleTools')">
      <!-- Accesso strumenti DEV (solo admin + localhost/dev) -->
      <NuxtLink
        v-if="canAccessDevTools"
        to="/dev"
        class="dev-button rc-btn"
        :title="t('topBar.devTools')"
      >
        <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.5">
          <circle cx="12" cy="12" r="3" />
          <path d="M19.4 15a1.65 1.65 0 00.33 1.82l.06.06a2 2 0 11-2.83 2.83l-.06-.06a1.65 1.65 0 00-1.82-.33 1.65 1.65 0 00-1 1.51V21a2 2 0 11-4 0v-.09A1.65 1.65 0 009 19.4a1.65 1.65 0 00-1.82.33l-.06.06a2 2 0 11-2.83-2.83l.06-.06a1.65 1.65 0 00.33-1.82 1.65 1.65 0 00-1.51-1H3a2 2 0 110-4h.09A1.65 1.65 0 004.6 9a1.65 1.65 0 00-.33-1.82l-.06-.06a2 2 0 112.83-2.83l.06.06a1.65 1.65 0 001.82.33H9a1.65 1.65 0 001-1.51V3a2 2 0 114 0v.09a1.65 1.65 0 001 1.51 1.65 1.65 0 001.82-.33l.06-.06a2 2 0 112.83 2.83l-.06.06a1.65 1.65 0 00-.33 1.82V9a1.65 1.65 0 001.51 1H21a2 2 0 110 4h-.09a1.65 1.65 0 00-1.51 1z" />
        </svg>
        <span>DEV</span>
      </NuxtLink>

      <!-- Coach/Admin Button (for coaches and admins) -->
      <button 
        v-if="isCoach || isAdmin" 
        class="coach-button" 
        type="button"
        :aria-label="isAdmin ? t('topBar.adminCockpit') : t('topBar.myDrivers')"
        @click="goToCoachArea"
        :title="isAdmin ? t('topBar.adminCockpit') : t('topBar.myDrivers')"
      >
        <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.5">
          <circle cx="9" cy="7" r="4"/>
          <path d="M3 21v-2a4 4 0 014-4h4a4 4 0 014 4v2"/>
          <path d="M16 3.13a4 4 0 010 7.75"/>
          <path d="M21 21v-2a4 4 0 00-3-3.85"/>
        </svg>
      </button>

      </div>

      <!-- Voice Assistant POC -->
      <div v-if="showVoiceControls" class="voice-group">
        <select 
          v-model="selectedVoice" 
          class="voice-select"
          :title="availableVoices.find(v => v.id === selectedVoice)?.description || 'Seleziona voce'"
        >
          <option v-if="!ttsServerAvailable" value="">🔊 Browser</option>
          <option 
            v-for="voice in availableVoices" 
            :key="voice.id" 
            :value="voice.id"
          >
            {{ voice.name }}
          </option>
        </select>

        <button 
          class="voice-button" 
          :class="{ 'voice-button--speaking': isSpeaking }"
          :disabled="isSpeaking"
          @click="speakGreeting"
          title="Ascolta saluto"
        >
          <svg v-if="!isSpeaking" width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.5">
            <polygon points="11 5 6 9 2 9 2 15 6 15 11 19 11 5" />
            <path d="M15.54 8.46a5 5 0 010 7.07" />
            <path d="M19.07 4.93a10 10 0 010 14.14" />
          </svg>
          <svg v-else width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.5">
            <circle cx="12" cy="12" r="10" />
            <line x1="10" y1="15" x2="10" y2="9" />
            <line x1="14" y1="15" x2="14" y2="9" />
          </svg>
        </button>
      </div>

      <!-- User Dropdown -->
      <div class="topbar__user">
        <!-- La campanella del Pit Wall: sempre montata, suona anche fuori da /pitwall. -->
        <LayoutGameSelector />
        <PitwallConceptBell />
        <button v-if="newsButton.current.value" type="button" class="news-button" :title="t('controlKNews.button')" :aria-label="t('controlKNews.aria')" @click="news.open(); news.markSeen()">
          <Sparkles :size="20" aria-hidden="true" /><i v-if="newsButton.dot.value" aria-hidden="true" />
        </button>
        <UiNotificationBell v-if="showNotificationBell" />
        <UiUserDropdown
          :user-name="displayName"
          @logout="emit('logout')"
          @go-to-profile="emit('goToProfile')"
          @go-to-settings="emit('goToSettings')"
        />
      </div>
    </div>
  </header>
</template>

<style lang="scss" scoped>
@use '@/assets/scss/variables' as *;
@use '@/assets/scss/racing-settings' as racing;

.topbar {
  background: rgba(255, 255, 255, 0.02);
  border-bottom: 1px solid rgba(255, 255, 255, 0.06); border-image: var(--rc-rule-x-soft) 1;
}

.topbar__inner {
  display: flex;
  align-items: center;
  max-width: var(--app-content-max-width);
  margin: 0 auto;
  padding: $spacing-md $spacing-lg;
}

.topbar__brand {
  display: flex;
  align-items: center;
  gap: 10px;
}

.brand-logo {
  display: block;
  width: clamp(160px, 24vw, 240px);
  height: auto;
}

.topbar__spacer {
  flex: 1;
}

 .topbar__role-tools {
  display: flex;
  align-items: center;
  gap: 8px;
  margin-right: 16px;
  padding-right: 17px;
  position: relative;
  &::after {
    content: '';
    position: absolute;
    right: 0;
    height: 28px;
    width: 1px;
    background: #ffffff35;
  }
}

// DEV usa rc-btn: qui resta solo l'altezza, allineata al bottone coach.
.dev-button { flex-shrink: 0; height: 46px; }
.coach-button {
  @include racing.action;
  display: inline-flex;
  align-items: center;
  justify-content: center;
  flex-shrink: 0;
  width: 46px;
  height: 46px;
  padding: 0;
  transition: background 150ms ease, color 150ms ease;
  svg { flex-shrink: 0; }
}

.voice-group {
  display: flex;
  align-items: center;
  gap: 0;
  margin-right: $spacing-sm;
}

.voice-select {
  height: 42px;
  padding: 0 $spacing-sm;
  background: rgba(255, 255, 255, 0.05);
  border: 1px solid rgba(255, 255, 255, 0.1);
  border-right: none;
  border-radius: $radius-md 0 0 $radius-md;
  color: $text-secondary;
  font-family: $font-primary;
  font-size: $font-size-xs;
  cursor: pointer;
  transition: all $transition-fast;
  outline: none;
  max-width: 180px;

  &:hover, &:focus {
    background: rgba($accent-info, 0.1);
    border-color: rgba($accent-info, 0.3);
    color: $text-primary;
  }

  option {
    background: $bg-secondary;
    color: $text-primary;
  }
}

.voice-button {
  display: flex;
  align-items: center;
  justify-content: center;
  width: 42px;
  height: 42px;
  background: rgba(255, 255, 255, 0.05);
  border: 1px solid rgba(255, 255, 255, 0.1);
  border-radius: 0 $radius-md $radius-md 0;
  color: rgba(255, 255, 255, 0.7);
  cursor: pointer;
  transition: all $transition-fast;

  &:hover:not(:disabled) {
    background: rgba($accent-info, 0.15);
    border-color: rgba($accent-info, 0.4);
    color: $accent-info;
  }

  &:disabled {
    cursor: wait;
  }

  &--speaking {
    background: rgba($accent-info, 0.2);
    border-color: rgba($accent-info, 0.5);
    color: $accent-info;
    animation: voice-pulse 1s ease-in-out infinite;
  }
}

@keyframes voice-pulse {
  0%, 100% { opacity: 1; }
  50% { opacity: 0.6; }
}

.news-button {
  position: relative; display: grid; place-items: center; width: 46px; height: 46px; margin-right: 8px;
  border: 1px solid color-mix(in srgb, var(--rc-ink) 52%, transparent); background: transparent; color: var(--rc-ink-soft); cursor: pointer;
  &:hover { border-color: var(--rc-red); background: color-mix(in srgb, var(--rc-red) 8%, transparent); }
  &:focus-visible { outline: 2px solid var(--rc-ink); outline-offset: 3px; }
  i { position: absolute; top: 7px; right: 7px; width: 8px; height: 8px; border-radius: 50%; background: var(--rc-red); }
}
.topbar__user {
  display: flex;
  align-items: center;
}

// PIP-639: on a phone the bar does not fit one row. First row: logo and user menu; second row: the game,
// the bells and the reserved tools. The user group dissolves into the bar so its pieces can be ordered.
@media (max-width: 700px) {
  .topbar__inner { flex-wrap: wrap; row-gap: 10px; padding: 10px 16px; }
  .topbar__inner::after { content: ''; order: 2; flex-basis: 100%; height: 0; }
  .brand-logo { width: 132px; }
  .topbar__spacer, .voice-group { display: none; }
  .topbar__user { display: contents; }
  .topbar__user > :last-child { order: 1; margin-left: auto; }
  .topbar__user > :first-child { order: 3; margin-right: auto; }
  .topbar__user > :not(:first-child):not(:last-child) { order: 4; }
  .topbar__role-tools { order: 5; gap: 6px; margin: 0 0 0 6px; padding: 0; &::after { display: none; } }
}
</style>
