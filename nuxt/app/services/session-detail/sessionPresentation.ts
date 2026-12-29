import { useI18n } from '~/i18n'
import { getSessionTypeLabel } from '~/utils/telemetryFormat'

/** Display-only labels and markers. Never changes lap eligibility or timing. */
export function stintTypeLabel(type?: string): string {
  const { t } = useI18n()
  return type === 'R' ? t('overview.columns.race') : type === 'Q' ? t('overview.columns.qualify') : (type || '—')
}

/** "1 giro" / "4 giri": the one lap-count wording for menus and notes. */
export function lapCountLabel(count: number): string {
  const { t } = useI18n()
  return `${count} ${count === 1 ? t('sessions.list.lap') : t('sessions.list.lapsUnit')}`
}

/** ACC session type (0 libere, 1 qualifica, 2 gara) in the pilot's language, never the raw English word. */
export function sessionKindLabel(type: number): string {
  const { t } = useI18n()
  return t(`stats.types.${getSessionTypeLabel(type)}`)
}

export function gripAbbreviation(grip?: string): string {
  const labels: Record<string, string> = {
    optimum: 'OPT', opt: 'OPT', fast: 'FAST', green: 'GRN',
    greasy: 'GRS', damp: 'DAMP', wet: 'WET', flooded: 'FLD'
  }
  return grip ? labels[grip.toLowerCase()] || grip : '—'
}

export function lapPointAppearance(lap: { valid: boolean }) {
  return { shape: 'circle' as const, color: lap.valid ? '#10b981' : '#ef4444' }
}

/**
 * Colour of a gap in seconds: faster / on target green, close yellow, margin orange, far red. Reads both minus signs:
 * formatDelta writes the typographic one, and an unread sign painted a faster lap red (PIP-829). A lap that does not
 * count and is faster than the reference is no gain: neutral.
 */
export function deltaClass(delta: string | undefined, counts = true): 'faster' | 'ontarget' | 'close' | 'margin' | 'far' | 'neutral' {
  const v = parseFloat((delta ?? '').replace('−', '-'))
  if (Number.isNaN(v)) return 'far'
  if (v < 0) return counts ? 'faster' : 'neutral'
  if (v === 0) return 'ontarget'
  return v <= 0.3 ? 'close' : v <= 0.5 ? 'margin' : 'far'
}

// Missing references must not draw a line at zero and compress the lap chart.
export function showStintTarget(targetSeconds: number, qualifying: boolean, comparing: boolean) {
  return !qualifying && !comparing && Number.isFinite(targetSeconds) && targetSeconds > 0
}

export function repeatsSessionTimes(
  summary: { best: number | null, average: number | null },
  stint: { bestMs: number | null, avgMs: number | null, avgWarning: boolean },
) {
  return !stint.avgWarning && !!summary.best && !!summary.average &&
    summary.best === stint.bestMs && summary.average === stint.avgMs
}
