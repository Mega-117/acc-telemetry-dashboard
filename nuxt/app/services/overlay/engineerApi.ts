import type { GridApplyResult } from './tyreEngineerViewModel'
import type { BoxFuelChoice, BoxFuelPreview } from './boxFuelChoice'

export interface EngineerApi {
  engineerSetRules?: (rules: Record<string, boolean | null>) => Promise<{ ok?: boolean, reason?: string } | undefined>
  engineerApplyStop?: (request: { proposalId: string, withTyres: boolean | null, parts?: { tyres: boolean, fuel: boolean, repair: boolean } | null, cold: number[] | null,
    seen?: { compound: string, tyres: boolean, repair: boolean, fuelAddL: number | null } }) => Promise<{ status?: string, reason?: string, code?: string } | undefined>
  engineerStopNow?: () => Promise<{ ok: boolean } | undefined>
  engineerAutomationBusy?: () => Promise<{ busy: boolean } | undefined>
  engineerApplyGrid?: (request: { proposalId: string, cold: number[] | null, keepDucts?: boolean, startFuelL?: number, planStopsMin?: number[], ductsTarget?: { front: number, rear: number } | null, fuelChoice?: BoxFuelChoice, seenCompound?: string, seenNotRace?: boolean, seenStartL?: number | null }) => Promise<(GridApplyResult & { code?: string }) | undefined>
  engineerFuelChoice?: (o: { mode: 'auto' | 'minutes', minutes: number }) => Promise<BoxFuelPreview | undefined>
  engineerDucts?: () => Promise<{ ok?: boolean, advice?: unknown, reason?: string, box?: { grid?: unknown, gridKeep?: unknown, stop?: unknown, base?: unknown } } | undefined>
  engineerSetupKnown?: () => Promise<{ ok?: boolean, ducts?: { front?: number, rear?: number } | null, ductsSource?: string | null,
    pads?: { front?: number, rear?: number } | null } | undefined>
  engineerReadDucts?: () => Promise<{ ok?: boolean, reason?: string } | undefined>
  engineerDeclineStop?: (request: { proposalId: string }) => Promise<{ ok?: boolean, reason?: string } | undefined>
  engineerStopShown?: (request: { proposalId: string }) => Promise<{ ok?: boolean } | undefined>
}
