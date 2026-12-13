import { readonly, ref } from 'vue'
import { simulatorById } from '~/simulators/registry'

// Browsing is a user choice. A connector never writes this state.
const consultedGame = ref('acc')

export function useGameContext() {
  function selectGame(gameId: string, allowDevelopment = false) {
    // PIP-794: the games of the registry (plus the dev synthetic source); an unknown id changes nothing.
    if (!simulatorById(gameId) && !(gameId === 'synthetic' && import.meta.env.DEV && allowDevelopment)) return
    consultedGame.value = gameId
  }
  return { consultedGame: readonly(consultedGame), selectGame }
}
