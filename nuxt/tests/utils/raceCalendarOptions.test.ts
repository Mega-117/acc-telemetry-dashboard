// PIP-823: the lists of the race window come from the catalogue of ACC; what was typed by hand is not lost.
import { describe, expect, it } from 'vitest'
import { ACC_CAR_OPTIONS } from '~/constants/accCatalog'
import { RACE_CAR_GROUPS, RACE_TRACK_NAMES, raceUsesAccCatalog, typedRaceName } from '~/utils/raceCalendarOptions'

describe('the lists of the race window', () => {
  it('has every car of the catalogue once, under its category and in order', () => {
    expect(RACE_CAR_GROUPS.map(g => g.label)).toEqual(['GT3', 'GT4', 'GT2', 'Cup', 'Super Trofeo', 'TCX'])
    expect(RACE_CAR_GROUPS.flatMap(g => g.names).sort()).toEqual(ACC_CAR_OPTIONS.map(c => c.name).sort())
    for (const group of RACE_CAR_GROUPS) expect(group.names).toEqual([...group.names].sort((a, b) => a.localeCompare(b)))
    expect(RACE_CAR_GROUPS[4]!.names.every(name => /huracan|huracán|trofeo/i.test(name))).toBe(true)
  })
  it('lists the Nordschleife once, by the name ACC gives it', () => {
    expect(RACE_TRACK_NAMES).not.toContain('Nordschleife')
    expect(RACE_TRACK_NAMES.filter(name => /24h/i.test(name))).toHaveLength(1)
  })
  it.each([[undefined, true], [null, true], ['acc', true], ['evo', false], ['iracing', false]])('game %s: lists %s', (game, lists) => {
    expect(raceUsesAccCatalog(game)).toBe(lists)
  })
  it('keeps a name typed by hand, and only that', () => {
    expect(typedRaceName('Spa notturna', RACE_TRACK_NAMES)).toBe('Spa notturna')
    expect(typedRaceName(RACE_TRACK_NAMES[0]!, RACE_TRACK_NAMES)).toBeNull()
    expect(typedRaceName('  ', RACE_TRACK_NAMES)).toBeNull()
  })
})
