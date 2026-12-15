import { reactive } from 'vue'

// Both regions share the overlay renderer. No microphone data crosses IPC here.
export const voiceDemo = reactive({
  available: false, active: false, generation: 0, level: 0, status: '', id: '',
})
export function resetDemo(active = false) {
  Object.assign(voiceDemo, { active, generation: voiceDemo.generation + 1, level: 0, status: '', id: '' })
}
export function demoStationary(state: { isFresh?: boolean, speedKmh?: number | null, cockpit?: string | null }) {
  return state.isFresh === true && typeof state.speedKmh === 'number' && Math.abs(state.speedKmh) <= 0.5
}
