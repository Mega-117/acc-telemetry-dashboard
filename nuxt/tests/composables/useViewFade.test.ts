// @vitest-environment jsdom
// PIP-817 R7 (owner 23/12): the view that leaves is only a picture - out of reach of the wheel, gone by itself.
import { mount } from '@vue/test-utils'
import { defineComponent, h, nextTick, ref } from 'vue'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { actionButtons } from '~/composables/useOverlayActionSelection'
import { useViewFade } from '~/composables/useViewFade'

const ends: (() => void)[] = []
const view = ref('main'), swap = ref('launcher')
let wrapper: ReturnType<typeof mount>
const Card = defineComponent({ setup() {
  const card = ref<HTMLElement | null>(null)
  useViewFade(card, () => view.value, () => swap.value)
  return () => h('section', { ref: card }, [h('div', { class: 'overlay-content' }, [h('button', { 'id': view.value, 'data-overlay-wheel-action': view.value }, view.value)])])
} })
const pictures = () => [...wrapper.element.querySelectorAll<HTMLElement>('.ck-view-picture')]
beforeEach(() => {
  view.value = 'main'; swap.value = 'launcher'; ends.length = 0
  HTMLElement.prototype.animate = vi.fn(() => { const a = { onfinish: null as null | (() => void) }; ends.push(() => a.onfinish?.()); return a }) as never
  window.matchMedia = (() => ({ matches: false })) as never
  wrapper = mount(Card)
})
afterEach(() => { wrapper.unmount(); delete (HTMLElement.prototype as Partial<HTMLElement>).animate })

describe('the change of view in Ctrl+K', () => {
  it('shows the new view at once, with the old one fading over it as a picture', async () => {
    view.value = 'voice'; await nextTick(); await nextTick()
    expect(wrapper.find('.overlay-content').text()).toBe('voice')
    expect(pictures().map(p => p.textContent)).toEqual(['main'])
    expect(pictures()[0]!.inert).toBe(true)
    expect(pictures()[0]!.querySelector('[id]')).toBeNull()
    // the look of a button hangs on its action (order, size): the picture keeps it, the wheel does not see it
    expect(pictures()[0]!.querySelector('[data-overlay-wheel-action="main"]')).not.toBeNull()
    expect(actionButtons(wrapper.element).map(b => b.textContent)).toEqual(['voice'])
    ends[0]!()
    expect(pictures()).toEqual([])
  })
  it('three changes in a row leave one picture, and none at the end', async () => {
    for (const next of ['voice', 'news', 'tools']) { view.value = next; await nextTick() }
    expect(pictures().map(p => p.textContent)).toEqual(['news'])
    ends.forEach(end => end())
    expect(pictures()).toEqual([])
  })
  it('no picture when the whole content changes, nor with less motion', async () => {
    view.value = 'timer'; swap.value = 'quick-timer'; await nextTick()
    expect(pictures()).toEqual([])
    window.matchMedia = (() => ({ matches: true })) as never
    view.value = 'main'; await nextTick()
    expect(pictures()).toEqual([])
  })
})
