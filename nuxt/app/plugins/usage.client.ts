import { watch } from 'vue'
import { bindUsageUser, recordUsage } from '~/services/usage/usageClient'
import { usagePageName } from '~/services/usage/usagePages'
import { useFirebaseAuth } from '~/composables/useFirebaseAuth'

export default defineNuxtPlugin(() => {
  const { currentUser, canEnterApp } = useFirebaseAuth()
  const router = useRouter()
  // PIP-778: one count per page opened (desktop main window only: the main process drops the rest).
  const count = (path: string) => { const name = usagePageName(path); if (name) recordUsage({ feature: 'page', event: name }) }
  watch([currentUser, canEnterApp], ([user, allowed]) => {
    bindUsageUser(allowed ? user : null)
    // Codex 28/11: a page opened before sign-in is dropped by the desktop; the page on screen is sent
    // again once the driver is signed in (it is the first page of this owner).
    if (allowed && user) count(router.currentRoute.value.path)
  }, { immediate: true })
  router.afterEach((to, from) => { if (to.path !== from.path) count(to.path) })
})
