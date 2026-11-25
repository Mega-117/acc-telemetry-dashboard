// @vitest-environment jsdom
import { createApp, h, nextTick, ref } from 'vue'
import { afterEach, describe, expect, it, vi } from 'vitest'
import QuickPanelVoiceControls from '~/components/overlay/QuickPanelVoiceControls.vue'
import PitwallOverlayButton from '~/components/pitwall/PitwallOverlayButton.vue'
import { useOverlayActionSelection } from '~/composables/useOverlayActionSelection'
import { gameUiSupport } from '~/services/telemetry/gameCatalog'
import { setLocale } from '~/i18n'

// Assertions below read the Italian texts (jsdom starts in English).
setLocale('it')

let app: ReturnType<typeof createApp> | undefined
afterEach(() => { app?.unmount(); document.body.innerHTML = ''; vi.restoreAllMocks() })

describe('Ctrl+K voice switches', () => {
  it('keeps lap and reference voice toggles usable on EVO and restores all ACC controls', async () => {
    const game = ref('evo')
    const enabled = ref(false)
    const toggle = vi.fn(() => { enabled.value = !enabled.value })
    const toggleReferences = vi.fn()
    const host = document.createElement('div'); document.body.append(host)
    app = createApp({ setup: () => () => {
      const support = gameUiSupport(game.value)
      return support.quickVoiceControls ? h(QuickPanelVoiceControls, {
        coach: enabled.value, references: true, pressure: true, target: true, disabled: false,
        extendedControls: support.extendedVoiceControls, 'onToggle-coach': toggle,
        'onToggle-references': toggleReferences,
      }) : null
    } })
    app.mount(host)
    expect([...host.querySelectorAll('button')].map(b => b.getAttribute('aria-label'))).toEqual(['Avvisi giro', 'Riferimenti giro'])
    host.querySelector<HTMLButtonElement>('[aria-label="Riferimenti giro"]')!.click(); await nextTick()
    expect(toggleReferences).toHaveBeenCalledTimes(1)
    host.querySelector<HTMLButtonElement>('button')!.click(); await nextTick()
    expect(toggle).toHaveBeenCalledTimes(1)
    expect(host.querySelector('button')!.getAttribute('aria-checked')).toBe('true')
    game.value = 'acc'; await nextTick()
    expect(host.querySelectorAll('button')).toHaveLength(4)
    expect(host.querySelector('button')!.getAttribute('aria-checked')).toBe('true')
    game.value = 'unknown'; await nextTick()
    expect(host.querySelectorAll('button')).toHaveLength(0)
  })
  it('PIP-774: the Spotter beta switch appears only when given, works even with the session alerts disabled', async () => {
    const on = ref(false)
    const toggle = vi.fn(() => { on.value = !on.value })
    const shown = ref(true)
    const host = document.createElement('div'); document.body.append(host)
    app = createApp({ setup: () => () => h(QuickPanelVoiceControls, {
      coach: false, references: false, pressure: false, target: false, disabled: true,
      spotter: shown.value ? on.value : null, 'onToggle-spotter': toggle,
    }) })
    app.mount(host)
    const spotter = () => host.querySelector<HTMLButtonElement>('[data-overlay-wheel-action="spotter-radio"]')
    expect(spotter()!.textContent).toContain('Spotter')
    expect(spotter()!.getAttribute('aria-label')).toContain('Spotter beta')
    expect(spotter()!.getAttribute('aria-checked')).toBe('false')
    expect(spotter()!.disabled).toBe(false)                 // one switch, not tied to the current session
    spotter()!.click(); await nextTick()
    expect(toggle).toHaveBeenCalledTimes(1)
    expect(spotter()!.getAttribute('aria-checked')).toBe('true')
    expect(spotter()!.textContent).toContain('ON')
    shown.value = false; await nextTick()
    expect(spotter()).toBeNull()
  })
  it('shows real Pitwall states independently of pointer selection, without changing its visible label', async () => {
    let update: (value: { state: string; available: boolean; roomId: null; reason: null }) => void = () => {}
    const host = document.createElement('div'); document.body.append(host)
    const toggle = vi.fn()
    app = createApp(PitwallOverlayButton, { selected: true, api: {
      trainingOverlayPitwallToggle: toggle,
      onPitwallIntentState: (callback: typeof update) => { update = callback; return () => {} },
    } })
    app.mount(host)
    const button = host.querySelector('button')!
    expect(button.disabled).toBe(true)
    for (const state of ['off', 'arming', 'open']) {
      update({ state, available: true, roomId: null, reason: null }); await nextTick()
      expect(button.dataset.state).toBe(state)
      expect(button.textContent?.trim()).toBe('Pitwall')
      expect(button.getAttribute('aria-pressed')).toBe(String(state === 'open'))
      expect(button.querySelector('svg')).not.toBeNull()
    }
    button.click(); await nextTick()
    expect(toggle).toHaveBeenCalledTimes(1)
  })
  it('keeps labels stable while mouse and wheel activation toggle each independent setting once', async () => {
    vi.spyOn(HTMLElement.prototype, 'getClientRects').mockReturnValue([{}] as unknown as DOMRectList)
    const values = ref({ coach: false, references: true, pressure: false, target: true })
    const calls = { coach: vi.fn(), references: vi.fn(), pressure: vi.fn(), target: vi.fn() }
    let selection!: ReturnType<typeof useOverlayActionSelection>
    const host = document.createElement('div'); document.body.append(host)
    app = createApp({ setup() {
      const root = ref<HTMLElement | null>(null)
      selection = useOverlayActionSelection(root, () => true)
      const toggle = (key: keyof typeof calls) => { calls[key](); values.value[key] = !values.value[key] }
      return () => h('div', { ref: root }, [h(QuickPanelVoiceControls, { ...values.value, disabled: false,
        'onToggle-coach': () => toggle('coach'), 'onToggle-references': () => toggle('references'),
        'onToggle-pressure': () => toggle('pressure'), 'onToggle-target': () => toggle('target'),
      })])
    } })
    app.mount(host); await nextTick()
    const buttons = [...host.querySelectorAll<HTMLButtonElement>('[role="switch"]')]
    expect(buttons.map(b => b.dataset.overlayWheelAction)).toEqual(['coach', 'references', 'pressure-audio', 'target-voice'])
    const labels = buttons.map(b => b.getAttribute('aria-label'))
    expect(buttons.map(b => b.querySelector('small')?.textContent)).toEqual(['OFF', 'ON', 'OFF', 'ON'])
    buttons.forEach(button => expect(button.querySelector('svg')).not.toBeNull())
    buttons[0]!.click(); await nextTick()
    expect(buttons[0]!.getAttribute('aria-checked')).toBe('true')
    selection.select('references'); selection.activate(); await nextTick()
    selection.next(); selection.activate(); await nextTick()
    selection.next(); selection.activate(); await nextTick()
    expect(values.value).toEqual({ coach: true, references: false, pressure: true, target: false })
    Object.values(calls).forEach(call => expect(call).toHaveBeenCalledTimes(1))
    expect(buttons.map(b => b.querySelector('small')?.textContent)).toEqual(['ON', 'OFF', 'ON', 'OFF'])
    expect(buttons.map(b => b.classList.contains('is-on'))).toEqual([true, false, true, false])
    expect(buttons.map(b => b.getAttribute('aria-label'))).toEqual(labels)
    expect(host.textContent).not.toMatch(/Attiva|Disattiva/)
    expect(host.querySelectorAll('[data-overlay-selected]')).toHaveLength(1)
  })

  it('disables all switches when the runtime does not allow spotter controls', async () => {
    const callback = vi.fn()
    const host = document.createElement('div'); document.body.append(host)
    app = createApp(QuickPanelVoiceControls, { coach: false, references: false, pressure: false, target: false, disabled: true, 'onToggle-coach': callback })
    app.mount(host)
    const buttons = [...host.querySelectorAll<HTMLButtonElement>('button')]
    expect(buttons).toHaveLength(4)
    buttons.forEach(button => { expect(button.disabled).toBe(true); button.click() })
    await nextTick(); expect(callback).not.toHaveBeenCalled()
  })
})
