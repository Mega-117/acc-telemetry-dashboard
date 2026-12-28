// @vitest-environment jsdom
// PIP-641: the site's date and time picker for a planned race, and the checks of the race form.
import { flushPromises, mount } from '@vue/test-utils'
import { setLocale } from '~/i18n'
import { describe, expect, it } from 'vitest'
import RaceDateTimePicker from '~/components/overview/RaceDateTimePicker.vue'
import { validateRaceForm } from '~/utils/raceCalendarForm'
import { placeFloating } from '~/utils/floatingPlacement'
import { addDays, displayRaceDateTime, formatRaceDateTime, monthCells, parseRaceDateTime, parseTimePart } from '~/utils/raceDateTime'

// PIP-665: these checks read the Italian texts; the default would follow the system language.
setLocale('it')

describe('race date helpers', () => {
  it('reads and writes the calendar format, rejecting impossible dates', () => {
    const value = parseRaceDateTime('2026-10-28T20:50')
    expect(value).toEqual({ year: 2026, month: 9, day: 28, hour: 20, minute: 50 })
    expect(formatRaceDateTime(value!)).toBe('2026-10-28T20:50')
    expect(parseRaceDateTime('2026-02-30T20:00')).toBeNull()
    expect(parseRaceDateTime('')).toBeNull()
  })

  it('builds six weeks starting on Monday', () => {
    const cells = monthCells(2026, 9) // October 2026 starts on a Thursday
    expect(cells).toHaveLength(42)
    expect(cells[0]).toEqual({ year: 2026, month: 8, day: 28, inMonth: false })
    expect(cells[3]).toEqual({ year: 2026, month: 9, day: 1, inMonth: true })
  })

  it('moves across months and parses typed times', () => {
    expect(addDays({ year: 2026, month: 9, day: 31 }, 1)).toEqual({ year: 2026, month: 10, day: 1 })
    expect(parseTimePart('07', 23)).toBe(7)
    expect(parseTimePart('24', 23)).toBeNull()
    expect(parseTimePart('x', 59)).toBeNull()
    expect(displayRaceDateTime({ year: 2026, month: 9, day: 28, hour: 20, minute: 5 })).toMatch(/^Mer 28 ott 2026 · 20:05$/)
  })
})

describe('validateRaceForm', () => {
  const ok = { title: 'Gara', startsAt: '2099-01-01T21:00', trackName: 'Spa', carName: '', simGridUrl: '', raceUrl: '' }
  it('returns one message per wrong field', () => {
    expect(validateRaceForm(ok, Date.now())).toEqual({})
    expect(validateRaceForm({ ...ok, title: ' ', trackName: '', startsAt: '' }, Date.now()))
      .toEqual({ trackName: 'Indica la pista.', startsAt: 'Scegli data e ora.' })
  })
  it('refuses a past date and links without http(s)', () => {
    const errors = validateRaceForm({ ...ok, startsAt: '2020-01-01T21:00', raceUrl: 'discord.gg/x' }, Date.now())
    expect(errors.startsAt).toBe('Questa data è già passata.')
    expect(errors.raceUrl).toBe('Il link deve iniziare con https://')
  })
})

describe('RaceDateTimePicker', () => {
  it('updates native date and time separately in local time', async () => {
    const view = mount(RaceDateTimePicker, { props: { modelValue: '2099-10-02T18:00' } })
    await view.get('input[type=time]').setValue('20:30')
    await flushPromises()
    expect(view.emitted('update:modelValue')?.[0]).toEqual(['2099-10-02T20:30'])
    await view.setProps({ modelValue: '2099-10-02T20:30' })
    await view.get('input[type=date]').setValue('2099-10-03')
    expect(view.emitted('update:modelValue')?.[1]).toEqual(['2099-10-03T20:30'])
    view.unmount()
  })
})

describe('placeFloating', () => {
  const viewport = { width: 1440, height: 900 }
  const anchor = { left: 400, top: 300, right: 700, bottom: 346, width: 300, height: 46 }
  it('opens below the control, aligned to its start or end', () => {
    expect(placeFloating(anchor, { width: 312, height: 360 }, viewport, { align: 'start' })).toEqual({ left: 400, top: 352, placement: 'below' })
    expect(placeFloating(anchor, { width: 216, height: 150 }, viewport, { align: 'end' })).toEqual({ left: 484, top: 352, placement: 'below' })
  })
  it('opens above when there is no room below, and stays inside the window', () => {
    const low = { ...anchor, top: 700, bottom: 746 }
    expect(placeFloating(low, { width: 312, height: 360 }, viewport, { align: 'start' })).toEqual({ left: 400, top: 334, placement: 'above' })
    expect(placeFloating({ ...anchor, left: 1300, right: 1420 }, { width: 312, height: 100 }, viewport, { align: 'start' }).left).toBe(1120)
  })
  it('becomes a full-width sheet at the bottom on a phone', () => {
    expect(placeFloating(anchor, { width: 312, height: 400 }, { width: 390, height: 750 }, { align: 'start', sheetBelow: 560 }))
      .toEqual({ left: 8, top: 342, width: 374, placement: 'sheet' })
  })
})
