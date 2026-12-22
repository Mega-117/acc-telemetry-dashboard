import type { TyreEngineerViewModel } from '~/services/overlay/tyreEngineerViewModel'

// Decision 10 (owner 17/12, docs/wiki/product/2026-12-04-sara-flusso.md): on the grid Sara does not say Box's strategy;
// Box's panel opens by itself with it ("Strategia proposta") as soon as it is ready, the car standing before Guida.
// It closes at Guida (ACC's physics tank reads > 0 only after Drive), when the car moves, or with Back.
// PIP-816 (rule P3, owner 22/12): it opens always, Ctrl+K visible or hidden, after an editor in use is closed; only the
// DRIVER closing it keeps it closed, until the start is repeated. Donington 22/12: closed by itself while the race was
// loading again, it counted as already shown and never came back.
export const GRID_POPUP_STANDING_KMH = 5
const RACE = 2

export interface GridPopupState {
  engineer: TyreEngineerViewModel | null | undefined
  sessionType: number | null | undefined
  speedKmh: number | null | undefined
  fuelL: number | null | undefined
}

/** The key of the grid proposal the Box panel should open for now (one per race attempt), or null. */
export function gridPopupKey(state: GridPopupState, handled: ReadonlySet<string>, proposalsOn = true): string | null {
  const e = state.engineer
  if (!proposalsOn || !e || e.raceStarted || !e.grid?.id) return null
  if (state.sessionType !== RACE) return null
  if ((state.speedKmh ?? 0) > GRID_POPUP_STANDING_KMH || (state.fuelL ?? 0) > 0) return null
  const key = `grid-${e.raceId ?? 'race'}`
  return handled.has(key) ? null : key
}

export const GRID_POPUP_RETRY_MS = 2000

export interface GridPopupPorts {
  /** False = Ctrl+K could not be shown: not on the screen, so it is tried again. */
  show: (key: string) => Promise<boolean>
  over: (key: string, reason: string) => void
  openBox: () => void
  closeBox: () => void
}

/** Who opened and who closed the grid panel. */
export function createGridPopup(ports: GridPopupPorts, now: () => number = () => Date.now()) {
  let retryAt = 0
  let open: string | null = null
  let mine = false            // Box was opened here, not already by the driver
  let closed = new Set<string>()
  let driving = false
  function end(reason: string) {
    const key = open
    open = null
    mine = false
    if (key) ports.over(key, reason)
  }
  return {
    openKey: () => open,
    /** `editor`: something of the driver's is in use; `boxOpen`: the Box screen is there already. */
    update(state: GridPopupState, context: { proposalsOn: boolean, editor: boolean, boxOpen: boolean }) {
      const over = (state.fuelL ?? 0) > 0 || (state.speedKmh ?? 0) > GRID_POPUP_STANDING_KMH || state.engineer?.raceStarted === true
      if (over) {
        driving = true
        if (!open) return
        const close = mine && context.boxOpen
        end('guida')
        if (close) ports.closeBox()
        return
      }
      // back in the menu with the tank read empty: the start is repeated, a panel closed before may open again
      if (driving && state.fuelL === 0) { driving = false; closed = new Set() }
      const key = gridPopupKey(state, closed, context.proposalsOn)
      if (!key || key === open || context.editor || now() < retryAt) return
      mine = mine || !context.boxOpen
      open = key
      void ports.show(key).then((shown) => {
        if (shown || open !== key) return
        open = null
        retryAt = now() + GRID_POPUP_RETRY_MS
      })
      if (!context.boxOpen) ports.openBox()
    },
    /** The Box screen is gone. Only the driver's own closing is remembered. */
    boxClosed(byDriver: boolean) {
      if (!open) return
      if (byDriver) closed.add(open)
      end('closed')
    },
  }
}
