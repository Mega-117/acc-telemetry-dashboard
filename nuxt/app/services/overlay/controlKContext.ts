// PIP-556: ACC Control K has one layout with two contexts, following where the
// driver is, not where the car is.
// "drive": in the cockpit (even stopped in the box with the engine off) -> compact row.
// "pause": in a menu (ESC pause, setup screen, menus without live data) -> full grid.

export type ControlKContext = 'pause' | 'drive'

export interface ControlKContextInput {
  /** Fresh live telemetry; without it ACC is paused offline or in the menus. */
  isLive: boolean
  speedKmh: number | null
  isSetupMenuVisible?: boolean
  isEngineRunning: boolean
  /** Force feedback signal: ACC zeroes it in the ESC menu, also online (PIP-177). */
  finalFf?: number | null
  /** Common live `hud_driving` (logger cockpit heuristic), used when force feedback is unknown. */
  hudDriving?: boolean | null
  /**
   * PIP-747: the logger's single answer (fast_state.cockpit), the same the Pitwall input gates use.
   * It knows a car stopped on track from a menu by the car's physics (fuel, tyre pressures), not by
   * force feedback, which is ~0 when the car stands with the wheel straight (user 28/11: the panel
   * opened its full grid when he stopped on track). Null from a logger that does not publish it.
   */
  cockpit?: 'cockpit' | 'paused' | 'menu' | 'setup-menu' | 'replay' | 'not-live' | null
}

const LOGGER_COCKPIT = new Set(['cockpit', 'paused', 'menu', 'setup-menu', 'replay', 'not-live'])
const knownCockpit = (input: ControlKContextInput) => typeof input.cockpit === 'string' && LOGGER_COCKPIT.has(input.cockpit)

/** Same force threshold as `logger_core/simulators/acc_hud.py`. */
export const CONTROL_K_FORCE_ACTIVE = 1e-4
/** Moving faster than this is always the cockpit. */
export const CONTROL_K_MOVING_KMH = 3

export function inCockpit(input: ControlKContextInput): boolean | null {
  if (!input.isLive || input.isSetupMenuVisible === true) return false
  if (knownCockpit(input)) return input.cockpit === 'cockpit'
  if (input.speedKmh !== null && Number.isFinite(input.speedKmh) && Math.abs(input.speedKmh) > CONTROL_K_MOVING_KMH) return true
  if (input.isEngineRunning) return true
  if (typeof input.finalFf === 'number' && Number.isFinite(input.finalFf)) return Math.abs(input.finalFf) > CONTROL_K_FORCE_ACTIVE
  return input.hudDriving ?? null
}

/** Unknown evidence keeps the previous context, so the panel never flickers on a gap. */
export function resolveControlKContext(input: ControlKContextInput, previous: ControlKContext | null = null): ControlKContext {
  const cockpit = inCockpit(input)
  if (cockpit === null) return previous ?? 'pause'
  return cockpit ? 'drive' : 'pause'
}

/**
 * Certain facts switch at once: the setup screen (menu), moving or engine
 * running (cockpit). Force feedback alone is weak: standing still with the
 * engine off it wavers around zero (seen on 19/10), so it must agree for a
 * while before the layout changes. Missing live data is weak too (PIP-681):
 * one late frame is not a menu, so the panel waits CONTROL_K_SETTLE_MS.
 */
export function isCertainContext(input: ControlKContextInput): boolean {
  if (!input.isLive) return false
  // The logger's answer rests on steady facts (status, fuel, pressures): it switches at once.
  if (knownCockpit(input)) return true
  return input.isSetupMenuVisible === true || input.isEngineRunning
    || (input.speedKmh !== null && Number.isFinite(input.speedKmh) && Math.abs(input.speedKmh) > CONTROL_K_MOVING_KMH)
}

export const CONTROL_K_SETTLE_MS = 1500

/** PIP-704: which evidence decided the context, in the same order as `inCockpit`. */
export type ControlKContextReason = 'no_live' | 'setup_menu' | 'moving' | 'engine' | 'ffb_on' | 'ffb_off' | 'hud_driving' | 'hud_not_driving' | 'unknown'
  | 'logger_cockpit' | 'logger_paused' | 'logger_menu' | 'logger_setup_menu' | 'logger_replay' | 'logger_not_live'

export function controlKContextReason(input: ControlKContextInput): ControlKContextReason {
  if (!input.isLive) return 'no_live'
  if (input.isSetupMenuVisible === true) return 'setup_menu'
  if (knownCockpit(input)) return `logger_${input.cockpit!.replace('-', '_')}` as ControlKContextReason
  if (input.speedKmh !== null && Number.isFinite(input.speedKmh) && Math.abs(input.speedKmh) > CONTROL_K_MOVING_KMH) return 'moving'
  if (input.isEngineRunning) return 'engine'
  if (typeof input.finalFf === 'number' && Number.isFinite(input.finalFf)) {
    return Math.abs(input.finalFf) > CONTROL_K_FORCE_ACTIVE ? 'ffb_on' : 'ffb_off'
  }
  if (input.hudDriving === true) return 'hud_driving'
  if (input.hudDriving === false) return 'hud_not_driving'
  return 'unknown'
}

/** One committed switch (PIP-704, `ctrlk.context` in the diary). */
export interface ControlKContextChange {
  from: ControlKContext
  to: ControlKContext
  reason: ControlKContextReason
  /** How long the weak evidence had to agree; 0 for a certain switch. */
  settledMs: number
}

/** Stateful wrapper: weak evidence must stay the same for CONTROL_K_SETTLE_MS. */
export function createControlKContextTracker(
  initial: ControlKContext = 'pause',
  settleMs = CONTROL_K_SETTLE_MS,
  onChange?: (change: ControlKContextChange) => void,
) {
  let current = initial
  let pending: { context: ControlKContext; since: number } | null = null
  const commit = (next: ControlKContext, input: ControlKContextInput, settledMs: number) => {
    const from = current
    current = next
    pending = null
    try { onChange?.({ from, to: next, reason: controlKContextReason(input), settledMs: Math.max(0, Math.round(settledMs)) }) } catch { /* diagnostics never change the panel */ }
  }
  return {
    get current() { return current },
    update(input: ControlKContextInput, now: number): ControlKContext {
      const next = resolveControlKContext(input, current)
      if (next === current) { pending = null; return current }
      if (isCertainContext(input)) { commit(next, input, 0); return current }
      if (!pending || pending.context !== next) pending = { context: next, since: now }
      if (now - pending.since >= settleMs) commit(next, input, now - pending.since)
      return current
    },
  }
}
