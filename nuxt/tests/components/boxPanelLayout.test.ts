// @vitest-environment jsdom
// PIP-786 (owner 06/12): the Box panel never pushes or adds elements when Box calculates, writes or answers - every
// qualifying state has the same rows in the same order and the message slot is always there (its height is fixed in
// CSS, measured on the gallery page /dev-box-panel).
import { flushPromises, mount } from '@vue/test-utils'
import { expect, it } from 'vitest'
import Panel from '~/components/overlay/ControlKEngineerPanel.vue'
import { BOX_PANEL_STATES } from '~/services/overlay/boxPanelStates'
import { resetFuelChoiceForTests } from '~/services/overlay/boxFuelChoice'

async function skeleton(id: string) {
  resetFuelChoiceForTests()
  const s = BOX_PANEL_STATES.find(x => x.id === id)!
  const w = mount(Panel, { props: { engineer: s.engineer, api: s.api as never }, attachTo: document.body })
  await flushPromises()
  if (s.clickApply) { await w.find('[data-overlay-wheel-action="engineer-grid-apply"]').trigger('click'); await flushPromises() }
  const block = w.find('.box__block')
  // the veil (Box at work) lies over the content, it is not part of the layout
  const shape = [...block.element.children].filter(c => !c.classList.contains('box__veil'))
    .map(c => c.className.replace(/\bbox__(message|primary)--\w+\b/g, '').replace(/\s+/g, ' ').trim())   // tone and the green "Impostato" are colours, not layout
  const rows = w.findAll('.box__row').map(r => r.find('.box__label').text())
  const msg = w.find('.box__message')
  w.unmount()
  return { shape, rows, hasMessage: msg.exists() }
}

it('every qualifying state has the same elements in the same order, the message slot included', async () => {
  const ids = ['quali-ready', 'quali-full', 'quali-not-ready', 'calculating', 'applying', 'done-ok', 'done-error']
  const first = await skeleton(ids[0]!)
  expect(first.hasMessage).toBe(true)
  expect(first.rows).toEqual(['Gomme', 'Benzina', 'Condotti'])
  for (const id of ids.slice(1)) {
    const s = await skeleton(id)
    expect({ id, shape: s.shape, rows: s.rows }).toEqual({ id, shape: first.shape, rows: first.rows })
  }
})

it('the race grid keeps its own fixed shape too, with or without stops close together', async () => {
  const one = await skeleton('race-grid')
  const three = await skeleton('race-3-stops')
  expect(three.shape).toEqual(one.shape)
  expect(one.hasMessage).toBe(true)
})
