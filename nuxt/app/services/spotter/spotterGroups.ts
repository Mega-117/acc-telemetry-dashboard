// PIP-800 (owner 13/12): what Sara says, chosen by group in Ctrl+K → Avvisi vocali → Spotter ⚙ ("Imposta spotter").
// A group switched off mutes its sentences in the audio window. The stop calls that keep a race safe ("box, box", the
// countdown, "ultima occasione", the stop not counted, a stop before the window, a repair missing) are never in a group:
// they cannot be switched off (the same list as the logger's NEVER_MUTED, logger_core/spotter/settings.py).
// "Proposte di Box" is apart: off, Sara does not ask "preparo la sosta?" and the stop pop-up does not open by itself
// (Box still calculates; its proposal stays in the Box screen).

export type SpotterGroupId = 'side' | 'damage' | 'pitwindow' | 'weather' | 'pitexit' | 'penalty'

export interface SpotterGroup {
  id: SpotterGroupId
  /** The logger's call kinds (logger_core/spotter/detectors.py) in this group. */
  kinds: readonly string[]
  /** On for a new driver. Car left/right is off: the owner does not want it, others may. */
  defaultOn: boolean
}

export const SPOTTER_GROUPS: readonly SpotterGroup[] = [
  { id: 'side', kinds: ['side_by_side'], defaultOn: false },
  { id: 'damage', kinds: ['damage_grave', 'damage_light', 'pressure_loss', 'repair_advice', 'repair_cost', 'pace_after_damage'], defaultOn: true },
  { id: 'pitwindow', kinds: ['pit_window_open', 'pit_window_closed', 'pit_window_soon', 'pit_window_closing'], defaultOn: true },
  { id: 'weather', kinds: ['weather_forecast', 'weather_grip'], defaultOn: true },
  // owner 14/12: with the outcome of the stop ("sosta valida, ne manca una")
  { id: 'pitexit', kinds: ['pit_exit', 'pit_outcome'], defaultOn: true },
  // Owner 14/12: a penalty said when it is given (drive-through, stop and go, best lap deleted, time, disqualified)
  { id: 'penalty', kinds: ['penalty'], defaultOn: true },
]

/** Box's own proposals (the question and the "sosta pronta" that follows it). */
export const BOX_PROPOSAL_KINDS: readonly string[] = ['box_ask', 'box_ready']

export type SpotterGroupSettings = Record<SpotterGroupId, boolean>

export function defaultSpotterGroups(): SpotterGroupSettings {
  return Object.fromEntries(SPOTTER_GROUPS.map(g => [g.id, g.defaultOn])) as SpotterGroupSettings
}

/** Stored JSON -> settings; anything unreadable or missing takes the default (never a group silently off). */
export function parseSpotterGroups(raw: string | null): SpotterGroupSettings {
  const out = defaultSpotterGroups()
  if (!raw) return out
  try {
    const value = JSON.parse(raw) as Record<string, unknown>
    for (const group of SPOTTER_GROUPS) if (typeof value?.[group.id] === 'boolean') out[group.id] = value[group.id] as boolean
  } catch { /* the defaults */ }
  return out
}

/** The call kinds switched off with these choices: mirrored to the logger, which never queues them (Astra 13/12). */
export function mutedSpotterKinds(groups: SpotterGroupSettings, boxProposals: boolean): string[] {
  const kinds = SPOTTER_GROUPS.filter(g => !groups[g.id]).flatMap(g => [...g.kinds])
  return boxProposals ? kinds : [...kinds, ...BOX_PROPOSAL_KINDS]
}

/** Whether a call of this kind may be said with these choices. A kind in no group is always allowed. */
export function spotterKindEnabled(kind: string, groups: SpotterGroupSettings, boxProposals: boolean): boolean {
  if (BOX_PROPOSAL_KINDS.includes(kind)) return boxProposals
  const group = SPOTTER_GROUPS.find(g => g.kinds.includes(kind))
  return group ? groups[group.id] : true
}
