<script setup lang="ts">
// PIP-786 (owner 06/12): every state of the Ctrl+K Box panel side by side, with fake data - one screenshot shows them
// all, no game needed. Development only: localhost (canUseDevTools), never in the user build's reachable pages.
import { nextTick, onMounted } from 'vue'
import ControlKEngineerPanel from '~/components/overlay/ControlKEngineerPanel.vue'
import { BOX_PANEL_STATES } from '~/services/overlay/boxPanelStates'
import { isDevToolsHost } from '~/utils/devToolsAccess'

definePageMeta({
  layout: false,
  // Owner 06/12: outside the admin gate (fake data only, nothing of the user's) - the machine itself only (Astra 06/12)
  middleware: [() => {
    const host = typeof window !== 'undefined' ? window.location.hostname : useRequestURL().hostname
    // (Astra 06/12: the machine itself only - not any host of a dev server)
    if (!isDevToolsHost(host)) return navigateTo('/panoramica')
  }],
})

onMounted(async () => {
  await nextTick()
  await new Promise(r => setTimeout(r, 300))
  for (const s of BOX_PANEL_STATES.filter(x => x.clickApply)) {
    const btn = document.querySelector<HTMLButtonElement>(`[data-state="${s.id}"] [data-overlay-wheel-action="engineer-grid-apply"]`)
    btn?.click()
  }
})
</script>

<template>
  <main class="gallery">
    <section v-for="s in BOX_PANEL_STATES" :key="s.id" class="gallery__cell" :data-state="s.id">
      <h2>{{ s.title }}</h2>
      <div class="gallery__panel">
        <ControlKEngineerPanel :engineer="s.engineer" :api="s.api as never" :popup="s.popup === true" />
      </div>
    </section>
  </main>
</template>

<style scoped>
.gallery { display: grid; grid-template-columns: repeat(auto-fill, 460px); gap: 24px; padding: 24px; background: #0b0b0d; min-height: 100vh; align-items: start; }
.gallery__cell h2 { margin: 0 0 8px; color: #b3b3b8; font: 600 13px/1.2 var(--font-primary); }
/* the real Ctrl+K card: dark, square, the overlay's width */
/* night 07/12: the content as wide as the real Ctrl+K panel (377 px measured live) */
.gallery__panel { width: 409px; padding: 16px; background: #141417; border: 1px solid #ffffff22; color: #eee; }
</style>
