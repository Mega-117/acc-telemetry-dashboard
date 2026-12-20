import { watch } from 'vue'
import { bindAssistantSignalUser } from '~/services/assistant/assistantSignals'
import { useFirebaseAuth } from '~/composables/useFirebaseAuth'

// PIP-806 (owner 20/12): the signed-in pilot's queue of "I saved this" signals for the assistants' relay is sent at
// start-up and on account change; nothing here can block the app (errors are swallowed in the service).
export default defineNuxtPlugin(() => {
  const { currentUser, canEnterApp } = useFirebaseAuth()
  watch([currentUser, canEnterApp], ([user, allowed]) => {
    bindAssistantSignalUser(allowed && user ? user : null)
  }, { immediate: true })
})
