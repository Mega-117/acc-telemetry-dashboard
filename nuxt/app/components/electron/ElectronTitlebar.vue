<script setup lang="ts">
// ============================================
// ElectronTitlebar - Custom window controls for Electron
// ============================================
// This component is only visible when running inside Electron
// It provides: Refresh, Sync, Minimize, Maximize, Close buttons

import { computed, ref, onBeforeUnmount, onMounted, watch } from 'vue'
import { useElectronSync } from '~/composables/useElectronSync'
import { useFirebaseAuth } from '~/composables/useFirebaseAuth'
import { useRuntimeCapabilityGate } from '~/composables/useRuntimeCapabilityGate'
import { invalidateTelemetryCaches } from '~/services/cache/telemetryCacheInvalidationService'
import { useI18n } from '~/i18n'

const { t } = useI18n()

const brandBase = useRuntimeConfig().app.baseURL
const distributionName = ref('Racer Core')
const distributionIcon = ref(`${brandBase}branding/auth/racercore-rc.svg`)

const route = useRoute()

const isElectronVisible = ref(false)
const isMaximized = ref(false)
const isRefreshing = ref(false)
const developerRefreshVisible = import.meta.dev
// Decisione utente 26/10 (PIP-625): la sincronizzazione parte da sola; il tasto manuale resta
// solo per admin e in sviluppo, come strumento quando quella automatica si inceppa.
const { isAdmin } = useFirebaseAuth()
const manualSyncVisible = computed(() => import.meta.dev || isAdmin.value)

// Sync composable
const { isSyncing, syncTelemetryFiles, syncResults, pendingNotification, dataMaintenance } = useElectronSync()
const runtimeCapabilities = useRuntimeCapabilityGate()
const syncGate = runtimeCapabilities.gate('sync')
const runtimeLifecycle = computed(() => runtimeCapabilities.snapshot.value?.lifecycle || 'starting')
let releaseRuntimeCapabilities: (() => void) | null = null
const maintenanceStatus = dataMaintenance.status
const maintenanceProgress = dataMaintenance.progress
const maintenanceMessage = dataMaintenance.message
const maintenanceError = dataMaintenance.error

// Notification state
const showNotification = ref(false)
const notificationResults = ref<any[]>([])
const showMaintenanceNotification = ref(false)

// Check if running in Electron
onMounted(async () => {
  // eslint-disable-next-line @typescript-eslint/no-explicit-any -- TODO: add precise type
  isElectronVisible.value = !!(window as any).electronAPI
  
  if (isElectronVisible.value) {
    // Older desktop releases and browser previews keep the default branding.
    try {
      const bridge = (window as unknown as { electronAPI?: {
        getDistributionIdentity?: () => Promise<{ displayName: string; channel: string; icon: string }>
      } }).electronAPI
      const identity = await bridge?.getDistributionIdentity?.()
      if (identity && ['main', 'develop', 'source'].includes(identity.channel)) {
        distributionName.value = identity.displayName
        if (identity.icon.startsWith('data:image/x-icon;base64,')) distributionIcon.value = identity.icon
      }
    } catch {
      // Presentation must not prevent login if an older bridge is unavailable.
    }
    releaseRuntimeCapabilities = runtimeCapabilities.connect()
    // Check initial maximized state
    try {
      // eslint-disable-next-line @typescript-eslint/no-explicit-any -- TODO: add precise type
      isMaximized.value = await (window as any).electronAPI.windowIsMaximized()
    } catch (e) {
      console.log('[TITLEBAR] Could not get maximized state')
    }
  }
})

onBeforeUnmount(() => {
  releaseRuntimeCapabilities?.()
  releaseRuntimeCapabilities = null
})

// Watch for auto-sync notifications (fires only when actual files were synced)
watch(pendingNotification, (results) => {
  if (results && results.length > 0) {
    notificationResults.value = results
    showNotification.value = true
    // Clear pending so it can trigger again
    pendingNotification.value = null
  }
})

watch(dataMaintenance.status, (status) => {
  if (status === 'checking' || status === 'running' || status === 'sync_pending' || status === 'completed' || status === 'failed') {
    showMaintenanceNotification.value = true
  }
  if (status === 'skipped' || status === 'idle') {
    showMaintenanceNotification.value = false
  }
})

// Window control handlers
// PIP-625: the button exists only in development (Nuxt dev server), where every route reloads
// directly. The old "soft refresh" (bounce through /panoramica, for GitHub Pages) emptied the page
// on dynamic routes and the pageRefresh redirect brought /sessioni back to Panoramica.
const handleRefresh = () => {
  invalidateTelemetryCaches({ scope: 'manual-refresh' })
  isRefreshing.value = true
  console.warn('[TITLEBAR] Reload of the current page:', route.fullPath)
  window.location.reload()
}

const handleSync = async () => {
  if (!syncGate.value.allowed) return
  console.log('[TITLEBAR] Force sync triggered')
  const results = await syncTelemetryFiles()
  console.log('[TITLEBAR] Force sync complete:', results)
  
  // Show notification
  notificationResults.value = results
  showNotification.value = true
}

const handleMinimize = () => {
  // eslint-disable-next-line @typescript-eslint/no-explicit-any -- TODO: add precise type
  (window as any).electronAPI?.windowMinimize()
}

const handleMaximize = async () => {
  // eslint-disable-next-line @typescript-eslint/no-explicit-any -- TODO: add precise type
  const result = await (window as any).electronAPI?.windowMaximize()
  isMaximized.value = result
}

const handleClose = () => {
  // eslint-disable-next-line @typescript-eslint/no-explicit-any -- TODO: add precise type
  (window as any).electronAPI?.windowClose()
}

const closeNotification = () => {
  showNotification.value = false
}

const closeMaintenanceNotification = () => {
  showMaintenanceNotification.value = false
}
</script>

<template>
  <div v-if="isElectronVisible" class="electron-titlebar">
    <div class="titlebar-drag-region">
      <span class="titlebar-title titlebar-title--racer">
        <img :src="distributionIcon" alt="" width="24" height="24" /> {{ distributionName }}
      </span>
    </div>
    
    <!-- Left buttons: Refresh & Sync -->
    <div class="titlebar-buttons-left">
      <button v-if="developerRefreshVisible"
        class="titlebar-btn" 
        :class="{ 'refreshing': isRefreshing }"
        :title="isRefreshing ? t('game.titlebar.refreshing') : t('game.titlebar.refresh')"
        :disabled="isRefreshing"
        @click="handleRefresh"
      >
        <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2">
          <path d="M21 12a9 9 0 11-9-9c2.52 0 4.93 1 6.74 2.74L21 8" />
          <path d="M21 3v5h-5" />
        </svg>
      </button>
      <button v-if="manualSyncVisible"
        class="titlebar-btn"
        :class="{ 'syncing': isSyncing }"
        :title="isSyncing ? t('game.titlebar.syncing') : syncGate.allowed ? `Force Sync via RuntimeWindow (${runtimeLifecycle})` : syncGate.message"
        :aria-label="syncGate.allowed ? t('game.titlebar.syncAria') : t('game.titlebar.syncUnavailable', { reason: syncGate.message })"
        :aria-disabled="isSyncing || !syncGate.allowed"
        :disabled="isSyncing || !syncGate.allowed"
        @click="handleSync"
      >
        <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2">
          <path d="M23 4v6h-6" />
          <path d="M1 20v-6h6" />
          <path d="M3.51 9a9 9 0 0114.85-3.36L23 10M1 14l4.64 4.36A9 9 0 0020.49 15" />
        </svg>
      </button>
    </div>
    
    <!-- Right buttons: Min, Max, Close -->
    <div class="titlebar-buttons-right">
      <button class="titlebar-btn" :title="t('game.titlebar.minimize')" @click="handleMinimize">
        <svg width="12" height="12" viewBox="0 0 12 12">
          <rect y="5" width="12" height="2" fill="currentColor" />
        </svg>
      </button>
      <button class="titlebar-btn" :title="t('game.titlebar.maximize')" @click="handleMaximize">
        <svg width="12" height="12" viewBox="0 0 12 12">
          <rect x="1" y="1" width="10" height="10" stroke="currentColor" stroke-width="2" fill="none" />
        </svg>
      </button>
      <button class="titlebar-btn titlebar-close" :title="t('game.titlebar.hide')" @click="handleClose">
        <svg width="12" height="12" viewBox="0 0 12 12">
          <path d="M1 1l10 10M11 1L1 11" stroke="currentColor" stroke-width="2" />
        </svg>
      </button>
    </div>
    
    <!-- Sync Notification Banner -->
    <ElectronSyncNotification 
      :results="notificationResults" 
      :visible="showNotification"
      @close="closeNotification"
    />

    <ElectronDataMaintenanceNotification
      :visible="showMaintenanceNotification"
      :status="maintenanceStatus"
      :progress="maintenanceProgress"
      :message="maintenanceMessage"
      :error="maintenanceError"
      @close="closeMaintenanceNotification"
    />
  </div>
</template>

<style lang="scss" scoped>
.electron-titlebar {
  position: relative;
  flex-shrink: 0;
  width: 100%;
  height: 36px;
  background: var(--rc-page);
  border-bottom: 1px solid rgba(255, 255, 255, 0.08);
  display: flex;
  align-items: center;
  z-index: 9999;
  -webkit-app-region: drag;
}

.titlebar-drag-region {
  flex: 1;
  display: flex;
  align-items: center;
  padding-left: 12px;
  height: 100%;
  min-width: 0; // Allow shrinking
}

.titlebar-title {
  font-family: var(--rc-font-body);
  font-size: 13px;
  font-weight: 600;
  color: rgba(255, 255, 255, 0.7);
  letter-spacing: 0;
  white-space: nowrap;
}

.titlebar-buttons-left,
.titlebar-buttons-right {
  display: flex;
  flex-shrink: 0;
  height: 100%;
  -webkit-app-region: no-drag;
}

.titlebar-buttons-left {
  margin-right: 4px;
}

.titlebar-btn {
  width: 40px;
  height: 100%;
  display: flex;
  align-items: center;
  justify-content: center;
  background: transparent;
  border: none;
  color: rgba(255, 255, 255, 0.6);
  cursor: pointer;
  transition: all 0.15s ease;
  
  &:hover {
    background: rgba(255, 255, 255, 0.1);
    color: var(--rc-ink);
  }
  
  // Close button - larger and extends to edge
  &.titlebar-close {
    width: 50px;
    margin-right: 0;
    
    &:hover {
      background: #e10600;
      color: var(--rc-ink);
    }
  }
  
  // Syncing animation
  &.syncing {
    color: #00ff88;
    cursor: wait;
    
    svg {
      animation: spin 0.8s ease-in-out infinite;
      transform-origin: center center;
    }
  }
  
  // Refreshing animation (soft refresh)
  &.refreshing {
    color: #38bdf8;
    cursor: wait;
    
    svg {
      animation: spin 0.6s ease-in-out infinite;
      transform-origin: center center;
    }
  }
  
  &:disabled {
    opacity: 0.7;
    cursor: wait;
  }
}

@keyframes spin {
  0% {
    transform: rotate(0deg);
  }
  100% {
    transform: rotate(360deg);
  }
}
.titlebar-title--racer { display: flex; align-items: center; gap: 12px; font-weight: 400; color: white; }
</style>
