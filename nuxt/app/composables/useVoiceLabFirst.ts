// PIP-817 (owner 23/12, rules R12-R13): what this PC has already seen of the Voice Lab. "New" on the way to it goes at its
// first opening; its guide starts by itself once, and a guide seen from Ctrl+K or from "Novità" counts.
const OPENED = 'rc:voice-lab-opened'
const GUIDED = 'rc:refs-guide-seen'

export function useVoiceLabFirst() {
  const flag = (name: string, key: string) => useState<boolean>(name, () => { try { return window.localStorage.getItem(key) === '1' } catch { return false } })
  const opened = flag('voice-lab-opened', OPENED), guided = flag('refs-guide-seen', GUIDED)
  const set = (state: typeof opened, key: string) => {
    state.value = true
    try { window.localStorage.setItem(key, '1') } catch { /* this session remembers */ }
  }
  return { opened, guided, markOpened: () => set(opened, OPENED), markGuided: () => set(guided, GUIDED) }
}
