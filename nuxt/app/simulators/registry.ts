// PIP-794: the one list of simulators. Order = the selector's order.
import type { SimulatorModule } from './contracts'
import { accModule } from './acc/module'
import { evoModule } from './evo/module'
import { iracingModule } from './iracing/module'
import { lmuModule } from './lmu/module'

export const SIMULATORS: readonly SimulatorModule[] = [accModule, evoModule, iracingModule, lmuModule]

/** The module of a game, or null: an unknown game is never taken for ACC. */
export function simulatorById(id: string | null | undefined, list: readonly SimulatorModule[] = SIMULATORS): SimulatorModule | null {
  return list.find(s => s.id === id) ?? null
}

/** The local game a session id belongs to (by its prefix), or null for the app's cloud sessions. */
export function localSimulatorForSession(sessionId: string, list: readonly SimulatorModule[] = SIMULATORS): SimulatorModule | null {
  return list.find(s => s.sessionSource === 'local' && !!s.localSessionPrefix && sessionId.startsWith(s.localSessionPrefix)) ?? null
}
