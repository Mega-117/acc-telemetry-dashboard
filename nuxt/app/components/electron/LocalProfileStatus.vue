<script setup lang="ts">
import { computed, onBeforeUnmount, ref, watch } from 'vue'
import { useFirebaseAuth } from '~/composables/useFirebaseAuth'

const { localProfile, cloudSessionReady, authSessionStatus, betaSeat, login, resetPassword } = useFirebaseAuth()
// 06/11 (user: "a yellow bar flashes under the menu"): at every start the cloud is ready a fraction of a second after
// the dashboard, and this bar showed for ~0.2 s pushing the page down. It now waits: shown only when the cloud is
// still missing after CLOUD_GRACE_MS (a real offline start), never for the normal start.
const CLOUD_GRACE_MS = 5000
const cloudLate = ref(false)
let graceTimer: ReturnType<typeof setTimeout> | undefined
watch(cloudSessionReady, (ready) => {
  clearTimeout(graceTimer)
  cloudLate.value = false
  if (!ready) graceTimer = setTimeout(() => { cloudLate.value = true }, CLOUD_GRACE_MS)
}, { immediate: true })
onBeforeUnmount(() => clearTimeout(graceTimer))
// The development server (Nuxt dev) is never prepared for an offline restart: the notice
// would always show there and say nothing new. Installed builds keep it, where it is a real warning.
const offlineWarning = computed(() => !import.meta.dev && localProfile.value?.offlineReady === false)
const busy = ref(false)
const message = ref('')
async function reconnect(credentials: { email: string; password: string }) {
  busy.value = true
  message.value = ''
  try {
    const result = await login(credentials.email, credentials.password)
    if (!result.success) message.value = result.error || 'Connessione non riuscita. Puoi continuare in locale.'
  } finally { busy.value = false }
}
async function reset() {
  if (!localProfile.value?.email) return
  const result = await resetPassword(localProfile.value.email)
  message.value = result.success ? 'Email di recupero inviata.' : result.error || 'Recupero non disponibile.'
}
</script>

<template>
  <aside v-if="localProfile && betaSeat !== 'full' && ((!cloudSessionReady && cloudLate) || offlineWarning)" class="local-profile-status" aria-label="Stato locale e cloud">
    <p v-if="!cloudSessionReady && cloudLate" role="status">
      Dati locali · <span>Sincronizzazione in attesa</span><span class="short-status">In attesa</span>
    </p>
    <p v-if="offlineWarning">
      Questa versione di sviluppo non è preparata per il riavvio offline.
    </p>
    <details v-if="!cloudSessionReady && cloudLate && authSessionStatus !== 'initializing'">
      <summary>Ricollega</summary>
      <p>Funzioni locali disponibili. Lo storico mostra le sessioni su questo computer. Le funzioni condivise richiedono il cloud.</p>
      <p>Accedi con {{ localProfile.email }}. Puoi continuare a usare il programma senza ricollegarti.</p>
      <AuthLoginForm :loading="busy" @submit="reconnect" @forgot-password="reset" />
      <p v-if="message" role="alert">{{ message }}</p>
    </details>
  </aside>
</template>

<style scoped>
.local-profile-status { position: relative; z-index: 50; flex: none; padding: 8px 20px; color: #f5e6c9; background: #332a1e; border-bottom: 1px solid #796344; font-size: 13px; }
p { margin: 4px 0; }
summary { cursor: pointer; text-decoration: underline; }
details[open] { max-width: 420px; padding-bottom: 12px; }
.local-profile-status :deep(:is(button, input)) { border-radius: 0; font-family: var(--rc-font-body); }
.local-profile-status { display: flex; flex-wrap: wrap; align-items: center; justify-content: space-between; gap: 0 8px; padding: 0 12px; min-height: 44px; font-size: 12px; line-height: 1.3; }
.short-status { display: none; }
summary { display: flex; align-items: center; min-height: 44px; font-weight: 600; }
summary::-webkit-details-marker { display: none; }
.local-profile-status:has(details[open]) { display: block; max-height: 60dvh; overflow-y: auto; }
details[open] summary { width: fit-content; }
@media (max-width: 359px) {
  [role=status] span:first-child { display: none; }
  .short-status { display: inline; }
}
</style>
