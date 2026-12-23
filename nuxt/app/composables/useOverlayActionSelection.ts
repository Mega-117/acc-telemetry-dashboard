import { nextTick, onScopeDispose, ref, watch, type Ref } from 'vue'
import { nextOverlayActionId, resolveOverlayActivation } from '~/services/overlay/overlayActionNavigation'
import type { OverlayPointerState } from './useOverlayInteractionContract'

const SELECTOR = 'button[data-overlay-wheel-action]'
/** The real ones: the picture of a view that is leaving (useViewFade) keeps its attributes, because its look hangs on them. */
export const actionButtons = (root: ParentNode | null | undefined, selector = SELECTOR) => Array.from(root?.querySelectorAll<HTMLButtonElement>(selector) ?? []).filter(button => !button.closest('.ck-view-picture'))

/** One selection for native pointer, non-focusable Electron pointer and wheel input. */
export function useOverlayActionSelection(root: Ref<HTMLElement | null>, enabled: () => boolean, visualOrder: () => boolean = () => false) {
  const selectedId = ref<string | null>(null)
  // A proposal can arrive after a spinner, or become enabled without a new id.
  // Only deliberate input cancels the request. DOM refreshes are not input.
  let pending: { ids: string[], fallback: string, interim?: string } | null = null
  function cancelPreference() { pending = null }
  function preferWhenAvailable(ids: string[], fallback: string, interim?: string) {
    pending = { ids, fallback, interim }
    refresh()
  }
  let movementRevision: number | undefined
  let nativePoint: string | null = null

  function available() {
    if (!enabled() || !root.value) return []
    const buttons = Array.from(actionButtons(root.value)).filter(button =>
      !button.disabled && !button.closest('[hidden], [inert], [aria-hidden="true"], [aria-disabled="true"]')
      && button.getClientRects().length > 0 && getComputedStyle(button).visibility !== 'hidden',
    )
    // PIP-526: header tools (timer) close the cycle wherever the layout puts them,
    // so the first button stays the first group (Pitwall).
    const last = buttons.filter(button => button.hasAttribute('data-overlay-wheel-last'))
    if (!visualOrder()) return [...buttons.filter(button => !last.includes(button)), ...last]
    // Sort into screen rows first; tolerate fractional layout rounding within a row.
    const positioned = buttons.filter(button => !last.includes(button)).map(button => ({ button, rect: button.getBoundingClientRect() }))
      .sort((a, b) => a.rect.top - b.rect.top)
    const ordered: HTMLButtonElement[] = []
    while (positioned.length) {
      const top = positioned[0]!.rect.top
      const row = positioned.filter(item => item.rect.top < top + 8)
      positioned.splice(0, row.length)
      row.sort((a, b) => a.rect.left - b.rect.left)
      ordered.push(...row.map(item => item.button))
    }
    return [...ordered, ...last]
  }

  function paint() {
    actionButtons(root.value).forEach(button => {
      const selected = enabled() && button.dataset.overlayWheelAction === selectedId.value
      button.toggleAttribute('data-overlay-selected', selected)
      if (selected) button.setAttribute('aria-current', 'true')
      else button.removeAttribute('aria-current')
    })
  }

  function select(id: string | null, focus = false) {
    selectedId.value = id
    paint()
    if (focus) available().find(button => button.dataset.overlayWheelAction === id)?.focus({ preventScroll: true })
  }
  function first() { select(available()[0]?.dataset.overlayWheelAction || null) }
  function next(direction: 1 | -1 = 1) {
    cancelPreference()
    select(nextOverlayActionId(selectedId.value, available().map(button => button.dataset.overlayWheelAction!), direction), true)
  }
  function previous() { next(-1) }
  function selectedBusyButton() {
    return Array.from(actionButtons(root.value))
      .find(button => button.dataset.overlayWheelAction === selectedId.value
        && button.getAttribute('aria-busy') === 'true')
  }
  function activate() {
    cancelPreference()
    // Pending is temporary: keep the cursor and never activate another command.
    if (selectedBusyButton()) return
    const buttons = available()
    const decision = resolveOverlayActivation(selectedId.value, buttons.map(button => button.dataset.overlayWheelAction!))
    select(decision.selectedId)
    const target = decision.activateId ? buttons.find(button => button.dataset.overlayWheelAction === decision.activateId) : null
    if (target) {
      // PIP-778: the wheel's click is synthetic; it says so, so usage counts it as the driver's command.
      target.dataset.overlayActivation = 'wheel'
      try { target.click() } finally { delete target.dataset.overlayActivation }
    }
    void nextTick(refresh)
  }
  function refresh() {
    // Hiding the entire overlay does not invalidate its remembered cursor.
    if (enabled() && (!root.value || root.value.getClientRects().length === 0)) return
    if (enabled() && selectedBusyButton()) { paint(); return }
    const buttons = available()
    if (pending) {
      const has = (id: string) => buttons.some(b => b.dataset.overlayWheelAction === id)
      const primary = pending.ids.find(has)
      if (primary) { cancelPreference(); select(primary); return }
      if (pending.interim && has(pending.interim)) { select(pending.interim); return }
      if (has(pending.fallback)) { select(pending.fallback); return }
    }
    if (!buttons.some(button => button.dataset.overlayWheelAction === selectedId.value)) first()
    else paint()
  }
  function fromTarget(target: EventTarget | null) {
    const button = target instanceof Element ? target.closest<HTMLButtonElement>(SELECTOR) : null
    if (button && available().includes(button)) { cancelPreference(); select(button.dataset.overlayWheelAction!) }
  }
  function pointerMove(event: PointerEvent) {
    const point = `${event.screenX}:${event.screenY}`
    if (point === nativePoint || (!event.movementX && !event.movementY)) { nativePoint = point; return }
    nativePoint = point
    fromTarget(event.target)
  }
  function syntheticPointer(state: OverlayPointerState) {
    const previous = movementRevision
    movementRevision = state.movementRevision
    // Visibility/layout changes are not mouse movement. First sample seeds the baseline.
    if (previous === undefined || previous === movementRevision || !state.surfaceHovered || state.x === null || state.y === null) return
    // Shared-surface pointer packets are region-local; DOM hit testing expects
    // viewport coordinates. Standalone windows already use viewport coordinates.
    const region = root.value?.closest('[data-surface-region]')?.getBoundingClientRect()
    fromTarget(document.elementFromPoint(state.x + (region?.left ?? 0), state.y + (region?.top ?? 0)))
  }
  function resetPointer() { nativePoint = null }
  // Nested transitions can mount controls after the phase watcher has run.
  // Watch availability, excluding the selection attributes written by paint().
  let observer: MutationObserver | undefined
  watch(root, element => {
    observer?.disconnect()
    if (element) {
      observer = new MutationObserver(refresh)
      observer.observe(element, { childList: true, subtree: true, attributes: true,
        attributeFilter: ['disabled', 'hidden', 'inert', 'aria-hidden', 'aria-disabled', 'aria-busy', 'data-overlay-wheel-action'] })
    }
    refresh()
  }, { flush: 'post', immediate: true })
  onScopeDispose(() => observer?.disconnect())
  watch(selectedId, paint, { flush: 'post' })
  return { selectedId, preferWhenAvailable, cancelPreference, available, select, first, next, previous, activate, refresh, pointerMove, syntheticPointer, resetPointer, focus: fromTarget }
}
