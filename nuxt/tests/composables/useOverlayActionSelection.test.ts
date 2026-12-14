// @vitest-environment jsdom
import { effectScope, nextTick, ref } from 'vue'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { useOverlayActionSelection } from '~/composables/useOverlayActionSelection'

describe('shared overlay selection', () => {
  let scope: ReturnType<typeof effectScope>
  let nav: ReturnType<typeof useOverlayActionSelection>
  let root: HTMLElement
  let enabled: boolean
  beforeEach(() => {
    root = document.createElement('main')
    root.innerHTML = '<button data-overlay-wheel-action="back">Menu</button><button data-overlay-wheel-action="disabled" disabled>No</button><div inert><button data-overlay-wheel-action="inert">No</button></div><button data-overlay-wheel-action="start">Start</button>'
    document.body.append(root)
    vi.spyOn(HTMLElement.prototype, 'getClientRects').mockReturnValue([{}] as unknown as DOMRectList)
    enabled = true
    scope = effectScope()
    nav = scope.run(() => useOverlayActionSelection(ref(root), () => enabled))!
    nav.first()
  })
  afterEach(() => { scope.stop(); root.remove(); vi.restoreAllMocks() })
  it.each(['engineer-grid-apply', 'engineer-stop-confirm'])('takes %s as soon as enabled, once', async action => {
    root.innerHTML = '<button data-overlay-wheel-action="engineer-close"></button><button disabled data-overlay-wheel-action="' + action + '"></button>'
    nav.preferWhenAvailable(['engineer-stop-confirm', 'engineer-grid-apply'], 'engineer-close')
    expect(nav.selectedId.value).toBe('engineer-close')
    root.querySelector('button[disabled]')!.removeAttribute('disabled')
    await nextTick()
    expect(nav.selectedId.value).toBe(action)
    nav.next()
    nav.refresh()
    expect(nav.selectedId.value).toBe('engineer-close')
  })
  it('respects manual navigation, even after returning to Back before calculation ends', async () => {
    nav.preferWhenAvailable(['disabled'], 'back')
    nav.next()
    nav.previous()
    root.querySelector('button[disabled]')!.removeAttribute('disabled')
    await nextTick()
    expect(nav.selectedId.value).toBe('back')
  })
  it('does not steal focus after pointer selection during loading', async () => {
    nav.preferWhenAvailable(['disabled'], 'back')
    nav.focus(root.querySelector('[data-overlay-wheel-action="start"]'))
    root.querySelector('button[disabled]')!.removeAttribute('disabled')
    await nextTick()
    expect(nav.selectedId.value).toBe('start')
  })
  it('uses visual rows only when opted in, skipping disabled buttons and wrapping backwards', () => {
    root.innerHTML = ['target', 'sector', 'session', 'minutes', 'pitwall', 'pressure'].map(id =>
      `<button data-overlay-wheel-action="${id}">${id}</button>`).join('')
    const positions: Record<string, [number, number]> = {
      target: [160, 100], sector: [240, 101], session: [0, 100],
      minutes: [0, 180], pitwall: [80, 100], pressure: [80, 180],
    }
    root.querySelectorAll<HTMLButtonElement>('button').forEach(button => {
      const [left, top] = positions[button.dataset.overlayWheelAction!]!
      button.getBoundingClientRect = () => ({ left, top, width: 64, height: 64 } as DOMRect)
    })
    let visual = true
    const selection = scope.run(() => useOverlayActionSelection(ref(root), () => true, () => visual))!
    expect(selection.available().map(b => b.dataset.overlayWheelAction)).toEqual(['session', 'pitwall', 'target', 'sector', 'minutes', 'pressure'])
    selection.select('sector'); selection.next(); expect(selection.selectedId.value).toBe('minutes')
    selection.first(); selection.previous(); expect(selection.selectedId.value).toBe('pressure')
    root.querySelector<HTMLButtonElement>('[data-overlay-wheel-action="session"]')!.disabled = true
    selection.first(); expect(selection.selectedId.value).toBe('pitwall')
    visual = false
    expect(selection.available()[0]!.dataset.overlayWheelAction).toBe('target')
  })
  it('remembers selection when visibility unmounts and remounts the panel', async () => {
    const panel = ref<HTMLElement | null>(root)
    const selection = scope.run(() => useOverlayActionSelection(panel, () => true))!
    selection.select('start')
    panel.value = null
    await nextTick()
    expect(selection.selectedId.value).toBe('start')
    panel.value = root
    await nextTick()
    expect(selection.selectedId.value).toBe('start')
    expect(root.querySelector('[data-overlay-selected]')?.getAttribute('data-overlay-wheel-action')).toBe('start')
  })
  it('keeps the cursor after activation and while the whole panel is hidden', async () => {
    nav.select('start')
    nav.activate()
    await nextTick()
    expect(nav.selectedId.value).toBe('start')
    const rects = vi.spyOn(root, 'getClientRects').mockReturnValue([] as unknown as DOMRectList)
    nav.refresh()
    expect(nav.selectedId.value).toBe('start')
    rects.mockReturnValue([{}] as unknown as DOMRectList)
    nav.refresh()
    expect(root.querySelector('[data-overlay-selected]')?.getAttribute('data-overlay-wheel-action')).toBe('start')
  })
  it('PIP-778: the wheel activation marks its click as the wheel, only while it is dispatched', () => {
    const button = root.querySelector<HTMLButtonElement>('[data-overlay-wheel-action="start"]')!
    let seen: string | undefined
    button.addEventListener('click', () => { seen = button.dataset.overlayActivation })
    nav.select('start')
    nav.activate()
    expect(seen).toBe('wheel')
    expect(button.dataset.overlayActivation).toBeUndefined()
  })
  it('keeps a pending action selected without confirming another button', async () => {
    const button = root.querySelector<HTMLButtonElement>('[data-overlay-wheel-action="start"]')!
    const other = vi.fn()
    root.firstElementChild!.addEventListener('click', other)
    nav.select('start')
    button.disabled = true
    button.setAttribute('aria-busy', 'true')
    await nextTick()
    nav.activate()
    expect(nav.selectedId.value).toBe('start')
    expect(other).not.toHaveBeenCalled()
    button.disabled = false
    button.setAttribute('aria-busy', 'false')
    await nextTick()
    expect(nav.selectedId.value).toBe('start')
    expect(button.hasAttribute('data-overlay-selected')).toBe(true)
    // An explicit navigation command can still leave the busy action.
    button.disabled = true
    button.setAttribute('aria-busy', 'true')
    nav.next()
    expect(nav.selectedId.value).toBe('back')
  })
  it('keeps an audio toggle selected through both state changes', async () => {
    const button = root.querySelector<HTMLButtonElement>('[data-overlay-wheel-action="start"]')!
    button.setAttribute('aria-checked', 'false')
    button.addEventListener('click', () => {
      button.setAttribute('aria-checked', String(button.getAttribute('aria-checked') !== 'true'))
      button.innerHTML = `<span>Audio</span><small>${button.getAttribute('aria-checked')}</small>`
    })
    nav.select('start')
    for (const expected of ['true', 'false']) {
      nav.activate()
      await nextTick()
      expect(button.getAttribute('aria-checked')).toBe(expected)
      expect(nav.selectedId.value).toBe('start')
    }
  })
  it('skips mouse-only controls without disabling their click handler', () => {
    const training = document.createElement('button')
    training.textContent = 'Allenamento'
    const click = vi.fn()
    training.addEventListener('click', click)
    root.prepend(training)
    nav.first(); expect(nav.selectedId.value).toBe('back')
    nav.next(); expect(nav.selectedId.value).toBe('start')
    nav.focus(training); expect(nav.selectedId.value).toBe('start')
    training.click(); expect(click).toHaveBeenCalledOnce()
  })
  it('previous wraps, skips unavailable actions and does not click', () => {
    const click = vi.fn()
    root.addEventListener('click', click)
    nav.previous(); expect(nav.selectedId.value).toBe('start')
    nav.previous(); expect(nav.selectedId.value).toBe('back')
    expect(root.querySelectorAll('[data-overlay-selected]')).toHaveLength(1)
    expect(click).not.toHaveBeenCalled()
    enabled = false
    nav.previous(); expect(nav.selectedId.value).toBeNull()
  })
  it('cycles in visual order skipping disabled/inert controls and activates only the highlighted action', () => {
    const click = vi.fn()
    root.lastElementChild!.addEventListener('click', click)
    nav.next(); expect(nav.selectedId.value).toBe('start')
    nav.activate(); expect(click).toHaveBeenCalledTimes(1)
    nav.next(); expect(nav.selectedId.value).toBe('back')
    expect(root.querySelectorAll('[data-overlay-selected]')).toHaveLength(1)
    nav.select('removed'); nav.activate()
    expect(nav.selectedId.value).toBe('back'); expect(click).toHaveBeenCalledTimes(1)
  })
  it('mouse movement selects, leaving keeps selection, stationary mouse cannot undo wheel navigation', () => {
    const event = { target: root.lastElementChild, screenX: 20, screenY: 30, movementX: 1, movementY: 0 } as unknown as PointerEvent
    nav.pointerMove(event); expect(nav.selectedId.value).toBe('start')
    nav.next(); expect(nav.selectedId.value).toBe('back')
    nav.pointerMove(event); expect(nav.selectedId.value).toBe('back')
    nav.pointerMove({ ...event, screenX: 21 } as PointerEvent); expect(nav.selectedId.value).toBe('start')
    nav.pointerMove({ ...event, screenX: 22, target: root } as unknown as PointerEvent)
    expect(nav.selectedId.value).toBe('start')
  })
  it('synthetic movement has the same selection but layout/visibility changes do not count as movement', () => {
    Object.defineProperty(document, 'elementFromPoint', { configurable: true, value: vi.fn(() => root.lastElementChild) })
    const state = { movementRevision: 1, x: 5, y: 5, surfaceHovered: true } as any
    nav.syntheticPointer(state); expect(nav.selectedId.value).toBe('back')
    nav.syntheticPointer({ ...state, movementRevision: 2 }); expect(nav.selectedId.value).toBe('start')
    nav.next(); nav.syntheticPointer({ ...state, movementRevision: 2, x: 9 })
    expect(nav.selectedId.value).toBe('back')
    nav.syntheticPointer({ ...state, movementRevision: 3, surfaceHovered: false })
    nav.syntheticPointer({ ...state, movementRevision: 3 }); expect(nav.selectedId.value).toBe('back')
    nav.syntheticPointer({ ...state, movementRevision: 4 }); expect(nav.selectedId.value).toBe('start')
  })
  it('updates after accordion changes and removes navigation when disabled', async () => {
    root.querySelector('[inert]')!.removeAttribute('inert')
    nav.next(); expect(nav.selectedId.value).toBe('inert')
    root.querySelector('[data-overlay-wheel-action="inert"]')!.parentElement!.setAttribute('inert', '')
    nav.refresh(); expect(nav.selectedId.value).toBe('back')
    enabled = false; nav.refresh(); await nextTick()
    expect(nav.selectedId.value).toBeNull()
    expect(root.querySelectorAll('[data-overlay-selected]')).toHaveLength(0)
  })
  it('converts region-local pointer coordinates without letting stationary packets override wheel navigation', () => {
    const region = document.createElement('section')
    region.dataset.surfaceRegion = 'training'
    document.body.append(region); region.append(root)
    vi.spyOn(region, 'getBoundingClientRect').mockReturnValue({ x: 80, y: 60, left: 80, top: 60 } as DOMRect)
    const hit = vi.fn((x: number, y: number) => x === 100 && y === 90 ? root.lastElementChild : root.firstElementChild)
    Object.defineProperty(document, 'elementFromPoint', { configurable: true, value: hit })
    const state = { movementRevision: 10, x: 20, y: 30, surfaceHovered: true } as any
    nav.syntheticPointer(state)
    nav.syntheticPointer({ ...state, movementRevision: 11 })
    expect(hit).toHaveBeenLastCalledWith(100, 90)
    expect(nav.selectedId.value).toBe('start')
    nav.next()
    nav.syntheticPointer({ ...state, movementRevision: 11 })
    expect(nav.selectedId.value).toBe('back')
    region.replaceWith(root)
  })
  it('selects controls mounted after a transition and refreshes replaced action identities', async () => {
    root.replaceChildren()
    await nextTick()
    expect(nav.selectedId.value).toBeNull()
    root.innerHTML = '<button data-overlay-wheel-action="resume">Riprendi</button>'
    await nextTick()
    expect(nav.selectedId.value).toBe('resume')
    const button = root.querySelector('button')!
    button.dataset.overlayWheelAction = 'confirm-stop'
    await nextTick()
    expect(nav.selectedId.value).toBe('confirm-stop')
    button.disabled = true
    await nextTick()
    expect(nav.selectedId.value).toBeNull()
  })
});
