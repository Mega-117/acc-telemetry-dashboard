import { watch } from 'vue'
import { bindUsageUser, recordUsage } from '~/services/usage/usageClient'
import { usagePageName } from '~/services/usage/usagePages'
import { useFirebaseAuth } from '~/composables/useFirebaseAuth'

export default defineNuxtPlugin(() => {
  const { currentUser, canEnterApp } = useFirebaseAuth()
  watch([currentUser, canEnterApp], ([user, allowed]) => bindUsageUser(allowed ? user : null), { immediate: true })
  // PIP-778: one count per page opened (desktop main window only: the main process drops the rest).
  const count = (path: string) => { const name = usagePageName(path); if (name) recordUsage({ feature: 'page', event: name }) }
  const router = useRouter()
  router.afterEach((to, from) => { if (to.path !== from.path) count(to.path) })
  router.isReady().then(() => count(router.currentRoute.value.path)).catch(() => {})
})
