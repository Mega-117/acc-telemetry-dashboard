import type { TyreEngineerViewModel } from '~/services/overlay/tyreEngineerViewModel'

// Decision 10 (owner 17/12, docs/wiki/product/2026-12-04-sara-flusso.md): on the grid Sara does not say Box's strategy;
// Box's panel opens by itself with it ("Strategia proposta") as soon as it is ready, the car standing before Guida, once
// per race attempt. It closes at Guida (ACC's physics tank reads > 0 only after Drive), when the car moves, or with Back.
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
