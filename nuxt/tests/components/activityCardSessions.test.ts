// @vitest-environment jsdom
// PIP-797 (owner 13/12): games other than ACC show the 7 days as a number of sessions, ACC keeps its hours.
import { mount } from '@vue/test-utils'
import { expect, it } from 'vitest'
import { setLocale } from '~/i18n'
import ActivityCard from '~/components/cards/ActivityCard.vue'

setLocale('it')
const data = [{ day: 'Lun', practice: 1, qualify: 1, race: 1 }, { day: 'Mar', practice: 0, qualify: 0, race: 0 }]
const totals = { practiceTotal: { minutes: 90, sessions: 1 }, qualifyTotal: { minutes: 20, sessions: 1 }, raceTotal: { minutes: 45, sessions: 1 } }

it('counts sessions: whole-number axis, no hours anywhere', () => {
  const w = mount(ActivityCard, { props: { data, ...totals, countSessions: true } })
  expect(w.findAll('.y-axis span').map(s => s.text())).toEqual(['4', '2', '0'])
  expect(w.findAll('.bar-total').map(s => s.text())).toEqual(['3', '0'])
  expect(w.get('.legend-item--practice .legend-value').text()).toContain('1')
  expect(w.text()).not.toMatch(/\d+h|min/)
})

it('ACC (default) keeps the hours', () => {
  const w = mount(ActivityCard, { props: { data, ...totals } })
  expect(w.get('.legend-item--practice .legend-value').text()).toContain('1h')
})
