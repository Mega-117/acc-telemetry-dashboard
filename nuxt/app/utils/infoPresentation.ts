import { hudSettingSupported } from '~/services/telemetry/gameCatalog'
import { hudSourcePolicy } from '~/services/sim/hudSourceAdapter'
import type { FastOverlayState, FastStateInfo } from '~/composables/useFastStatePoller'

export interface InfoOptions {
  showYellowFlag: boolean
  showDelta: boolean
  showStint: boolean
  showFuelLeft: boolean
  showGrip: boolean
  showOptimal: boolean
  showBest: boolean
  showDamage: boolean
}

export interface InfoRow {
  id: string
  label: string
  value: string
  tone: 'default' | 'yellow' | 'orange' | 'green' | 'red' | 'purple'
  /** PIP-671 (approved drafts 30/10): a warning row, drawn with the caution band. */
  caution: boolean
}

export interface InfoPresentation {
  delta: {
    visible: boolean
    value: string
    side: 'negative' | 'positive' | 'zero'
    ratio: number
    purple: boolean
  }
  yellowFlagActive: boolean
  rows: InfoRow[]
}

export interface InfoTargetSettings {
  active: boolean
  targetTimeMs: number | null
  toleranceMs: number
  keepBetweenSessions: boolean
}

export type InfoTargetOutcome = 'neutral' | 'inside' | 'outside'

export const DEFAULT_INFO_OPTIONS: InfoOptions = {
  showYellowFlag: true,
  showDelta: true,
  showStint: true,
  showFuelLeft: false,
  showGrip: true,
  showOptimal: false,
  showBest: true,
  showDamage: true,
}

function clamp(value: number, min: number, max: number): number {
  return Math.min(Math.max(value, min), max)
}

function positive(value: number | null | undefined): number | null {
  return typeof value === 'number' && Number.isFinite(value) && value > 0 ? value : null
}

function formatLapTimeTotal(totalMs: number): string {
  const total = Math.max(0, Math.round(totalMs))
  const minutes = Math.floor(total / 60_000)
  const seconds = Math.floor((total % 60_000) / 1000)
  const milliseconds = total % 1000
  return `${minutes}:${String(seconds).padStart(2, '0')}.${String(milliseconds).padStart(3, '0')}`
}

export function formatInfoLapTime(valueMs: number | null | undefined): string {
  const value = positive(valueMs)
  return value === null ? '--:--.---' : formatLapTimeTotal(value)
}

export function formatInfoRunningLapTime(valueMs: number | null | undefined): string {
  const value = typeof valueMs === 'number' && Number.isFinite(valueMs) ? valueMs : null
  return value === null ? '--:--.---' : formatLapTimeTotal(value)
}

export function formatInfoLocalTime(valueMs: number): string {
  const date = new Date(valueMs)
  const hours = String(date.getHours()).padStart(2, '0')
  const minutes = String(date.getMinutes()).padStart(2, '0')
  const seconds = String(date.getSeconds()).padStart(2, '0')
  return `${hours}:${minutes}:${seconds}`
}

export function formatInfoDuration(valueMs: number | null | undefined): string {
  const value = positive(valueMs)
  if (value === null) return '--:--.---'
  const totalSeconds = Math.floor(value / 1000)
  const hours = Math.floor(totalSeconds / 3600)
  const minutes = Math.floor((totalSeconds % 3600) / 60)
  const seconds = totalSeconds % 60
  if (hours > 0) return `${hours}:${String(minutes).padStart(2, '0')}:${String(seconds).padStart(2, '0')}`
  return `${minutes}:${String(seconds).padStart(2, '0')}.000`
}

export function formatInfoStintDuration(valueMs: number | null | undefined): string {
  const value = typeof valueMs === 'number' && Number.isFinite(valueMs) && valueMs >= 0 ? valueMs : null
  if (value === null) return '-:--.---'
  const totalSeconds = Math.floor(value / 1000)
  const hours = Math.floor(totalSeconds / 3600)
  const minutes = Math.floor((totalSeconds % 3600) / 60)
  const seconds = totalSeconds % 60
  if (hours > 0) return `${hours}:${String(minutes).padStart(2, '0')}:${String(seconds).padStart(2, '0')}`
  return `${String(minutes).padStart(2, '0')}:${String(seconds).padStart(2, '0')}`
}

export function formatInfoFuelDuration(valueMs: number | null | undefined): string {
  const value = positive(valueMs)
  if (value === null) return '-:--.---'
  const totalSeconds = Math.floor(value / 1000)
  const hours = Math.floor(totalSeconds / 3600)
  const minutes = Math.floor((totalSeconds % 3600) / 60)
  const seconds = totalSeconds % 60
  return `${hours}:${String(minutes).padStart(2, '0')}:${String(seconds).padStart(2, '0')}`
}

export function formatInfoDelta(valueMs: number | null | undefined): string {
  const value = typeof valueMs === 'number' && Number.isFinite(valueMs) ? Math.round(valueMs) : 0
  const sign = value < 0 ? '-' : '+'
  return `${sign}${(Math.abs(value) / 1000).toFixed(3)}`
}

export function evaluateInfoTarget(
  lapTimeMs: number | null,
  lapValid: boolean,
  target: InfoTargetSettings | null,
): InfoTargetOutcome {
  if (!lapValid || !target?.active || positive(lapTimeMs) === null || positive(target.targetTimeMs) === null) {
    return 'neutral'
  }
  const tolerance = clamp(Math.round(target.toleranceMs || 0), 100, 1000)
  return (lapTimeMs as number) <= (target.targetTimeMs as number) + tolerance ? 'inside' : 'outside'
}

const CAUTION_TONES: ReadonlySet<InfoRow['tone']> = new Set(['yellow', 'orange', 'red'])


function fuelLeftTone(
  valueMs: number | null | undefined,
  referenceLapMs: number | null | undefined,
): InfoRow['tone'] {
  const value = typeof valueMs === 'number' && Number.isFinite(valueMs) && valueMs >= 0
    ? valueMs
    : null
  if (value === null || value > 240_000) return 'default'
  const reference = positive(referenceLapMs)
  if (reference === null || value > reference) return 'yellow'
  return 'orange'
}

export function buildInfoPresentation(
  state: FastOverlayState,
  options: InfoOptions = DEFAULT_INFO_OPTIONS,
): InfoPresentation {
  if (state.commonLive) {
    options = Object.fromEntries(Object.entries(options).map(([key, enabled]) =>
      [key, enabled && hudSettingSupported(state.commonLive!.gameId, 'info', key)])) as unknown as InfoOptions
  }
  const info: FastStateInfo | null = state.info
  const unknownCommonDelta = (hudSourcePolicy(state).explicitDeltaAvailability
    && info?.delta.available !== true) || info?.delta.absent === true
  const rows: Array<Omit<InfoRow, 'caution'>> = []
  if (options.showStint) rows.push({ id: 'stint', label: 'Stint:', value: formatInfoStintDuration(info?.stintTimeLeftMs ?? info?.stintTimeElapsedMs), tone: 'default' })
  if (options.showFuelLeft) rows.push({ id: 'fuel-left', label: 'Fuel Left:', value: formatInfoFuelDuration(info?.fuelLeftTimeMs), tone: fuelLeftTone(info?.fuelLeftTimeMs, info?.fuelLeftReferenceLapMs) })
  if (options.showGrip) rows.push({ id: 'grip', label: 'Grip:', value: info?.grip || info?.initialGrip || '--', tone: 'default' })
  if (options.showOptimal) rows.push({ id: 'optimal', label: 'Optimal:', value: formatInfoLapTime(info?.optimalLapTimeMs), tone: 'default' })
  // Info style A (28/10): a set best lap reads in the session-best purple.
  if (options.showBest) rows.push({ id: 'best', label: 'Best:', value: formatInfoLapTime(info?.bestLapTimeMs), tone: positive(info?.bestLapTimeMs) === null ? 'default' : 'purple' })
  // PIP-671: a car that needs repairs (repair time above zero) is a warning row, as in the draft.
  if (options.showDamage) rows.push({ id: 'damage', label: 'Damage:', value: formatInfoLapTime(info?.damageTimeMs), tone: positive(info?.damageTimeMs) === null ? 'default' : 'yellow' })
  return {
    yellowFlagActive: options.showYellowFlag && state.flag === 2,
    delta: {
      visible: options.showDelta,
      value: unknownCommonDelta ? '—' : formatInfoDelta(info?.delta.ms),
      side: unknownCommonDelta ? 'zero' : info?.delta.side || 'zero',
      ratio: unknownCommonDelta ? 0 : clamp(info?.delta.ratio ?? 0, 0, 1),
      purple: !unknownCommonDelta && info?.delta.purple === true,
    },
    // The warning tones (fuel running out, damage) are the caution rows. Owner 04/12: Q-Fuel, Incidents,
    // Pit Exit and Time removed; labels are translated by InfoHud (row id), English text stays the fallback.
    rows: rows.map(row => ({ ...row, caution: CAUTION_TONES.has(row.tone) })),
  }
}

/**
 * Info style A (28/10): the Delta bar grows from a centre line. Faster (negative) fills toward
 * the left, slower (positive) toward the right; a full ratio fills one half of the bar.
 */
export function infoDeltaFillStyle(delta: InfoPresentation['delta']): Record<'left' | 'right' | 'width', string> {
  const width = delta.side === 'zero' ? '0%' : `${clamp(delta.ratio, 0, 1) * 50}%`
  return delta.side === 'negative'
    ? { left: 'auto', right: '50%', width }
    : { left: '50%', right: 'auto', width }
}

// The English label without the trailing colon (style A); InfoHud shows the translated one by row id.
export function infoRowLabel(label: string): string {
  return label.replace(/:\s*$/, '')
}
