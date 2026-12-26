// PIP-823 (owner 26/12): track and car of an ACC race are chosen from the game's own list, cars by category; the other
// games keep the free text. What is saved stays the NAME, as before, so races already in the calendar keep working.
import { ACC_CAR_OPTIONS, ACC_TRACK_OPTIONS, type AccCarOption } from '~/constants/accCatalog'

export interface RaceOptionGroup { label: string, names: string[] }

const CATEGORIES: ReadonlyArray<readonly [AccCarOption['category'], string]> = [
  ['GT3', 'GT3'], ['GT4', 'GT4'], ['GT2', 'GT2'], ['Cup', 'Cup'], ['ST', 'Super Trofeo'], ['TCX', 'TCX'],
]

export const raceUsesAccCatalog = (gameId?: string | null) => (gameId || 'acc') === 'acc'

export const RACE_CAR_GROUPS: readonly RaceOptionGroup[] = CATEGORIES.map(([id, label]) => ({
  label,
  names: ACC_CAR_OPTIONS.filter(car => car.category === id).map(car => car.name).sort((a, b) => a.localeCompare(b)),
}))

// ACC has one Nordschleife, "Nurburgring 24H": the catalogue also lists the bare name, for old sessions.
export const RACE_TRACK_NAMES: readonly string[] = ACC_TRACK_OPTIONS.map(track => track.name).filter(name => name !== 'Nordschleife')

/** A name typed by hand before the lists existed: it stays as an entry of its own, or editing the race would lose it. */
export function typedRaceName(saved: string, listed: readonly string[]): string | null {
  return saved.trim() && !listed.includes(saved) ? saved : null
}
