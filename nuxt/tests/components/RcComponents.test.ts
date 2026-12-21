// @vitest-environment jsdom
// PIP-809 (21/12): the common components of the pilot UI render exactly the markup the approved pages use, so a page
// that adopts them does not change a pixel; the view switch behaves as WAI-ARIA tabs or as a pressed-button group.
import { mount } from '@vue/test-utils'
import { describe, expect, it } from 'vitest'
import { defineComponent, h, ref } from 'vue'
import RcButton from '../../app/components/ui/RcButton.vue'
import RcCheckbox from '../../app/components/ui/RcCheckbox.vue'
import RcSegmented from '../../app/components/ui/RcSegmented.vue'
import RcSelect from '../../app/components/ui/RcSelect.vue'
import { parseRcTokens } from '../../stories/basi/rcTokens'
import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'

// read from disk: in the test runner a ?raw stylesheet import comes back processed
const tokensScss = readFileSync(resolve(process.cwd(), 'app/assets/scss/_rc-tokens.scss'), 'utf8')

const stubs = { NuxtLink: defineComponent({ props: ['to'], setup: (p, { slots }) => () => h('a', { href: p.to }, slots.default?.()) }) }

describe('RcButton', () => {
  it('renders the rc-btn classes of each variant and size', () => {
    expect(mount(RcButton, { slots: { default: 'Salva' } }).classes()).toEqual(['rc-btn'])
    expect(mount(RcButton, { props: { variant: 'primary', compact: true } }).classes()).toEqual(['rc-btn', 'rc-btn--primary', 'rc-btn--compact'])
    expect(mount(RcButton, { props: { variant: 'danger' } }).classes()).toContain('rc-btn--danger')
  })
  it('is a button of type button by default, a link when given to or href', () => {
    const b = mount(RcButton)
    expect(b.element.tagName).toBe('BUTTON')
    expect(b.attributes('type')).toBe('button')
    expect(mount(RcButton, { props: { href: 'https://x' } }).element.tagName).toBe('A')
    const link = mount(RcButton, { props: { to: '/sessioni' }, global: { stubs } })
    expect(link.element.tagName).toBe('A')
    expect(link.attributes('type')).toBeUndefined()
  })
  it('a toggle says pressed and is-active only when pressed', () => {
    const on = mount(RcButton, { props: { toggle: true, pressed: true } })
    expect(on.attributes('aria-pressed')).toBe('true')
    expect(on.classes()).toContain('is-active')
    const off = mount(RcButton, { props: { toggle: true } })
    expect(off.attributes('aria-pressed')).toBe('false')
    expect(off.classes()).not.toContain('is-active')
    expect(mount(RcButton).attributes('aria-pressed')).toBeUndefined()
  })
  it('the arrow is the chevron with rc-btn__arrow', () => {
    expect(mount(RcButton, { props: { arrow: true } }).find('svg.rc-btn__arrow').exists()).toBe(true)
  })
})

const options = [{ value: 'a', label: 'Sessione' }, { value: 'b', label: 'Telemetria' }, { value: 'c', label: 'Giro' }] as const

describe('RcSegmented', () => {
  it('tabs: a tablist, arrows and End move the choice and the focus', async () => {
    const value = ref<'a' | 'b' | 'c'>('a')
    const w = mount(RcSegmented, { props: { options, ariaLabel: 'Vista', mode: 'tabs', modelValue: value.value, 'onUpdate:modelValue': (v: 'a' | 'b' | 'c') => { value.value = v; void w.setProps({ modelValue: v }) } }, attachTo: document.body })
    expect(w.attributes('role')).toBe('tablist')
    const tabs = w.findAll('button')
    expect(tabs.map(t => t.attributes('aria-selected'))).toEqual(['true', 'false', 'false'])
    expect(tabs.map(t => t.attributes('tabindex'))).toEqual(['0', '-1', '-1'])
    await w.trigger('keydown', { key: 'ArrowRight' })
    expect(value.value).toBe('b')
    await w.trigger('keydown', { key: 'End' })
    expect(value.value).toBe('c')
    await w.trigger('keydown', { key: 'ArrowRight' })
    expect(value.value).toBe('a')
    w.unmount()
  })
  it('toggle: a group of pressed buttons, keys do nothing', async () => {
    const w = mount(RcSegmented, { props: { options, ariaLabel: 'Tipo', modelValue: 'b' } })
    expect(w.attributes('role')).toBe('group')
    expect(w.findAll('button').map(t => t.attributes('aria-pressed'))).toEqual(['false', 'true', 'false'])
    await w.trigger('keydown', { key: 'ArrowRight' })
    expect(w.emitted('update:modelValue')).toBeUndefined()
    await w.findAll('button')[2]!.trigger('click')
    expect(w.emitted('update:modelValue')![0]).toEqual(['c'])
  })
})

describe('RcSelect and RcCheckbox', () => {
  it('select: racing-select classes and options from the list', () => {
    const w = mount(RcSelect, { props: { ariaLabel: 'Auto', compact: true, width: 'car', options: [{ value: 'x', label: 'Ferrari' }], modelValue: 'x' } })
    expect(w.classes()).toEqual(['racing-select', 'racing-select--compact', 'racing-select--car'])
    expect(w.attributes('aria-label')).toBe('Auto')
    expect(w.findAll('option').map(o => o.text())).toEqual(['Ferrari'])
  })
  it('checkbox: the whole row toggles the native box', async () => {
    const w = mount(RcCheckbox, { props: { modelValue: false }, slots: { default: 'Accetto' } })
    await w.find('input').setValue(true)
    expect(w.emitted('update:modelValue')![0]).toEqual([true])
  })
})

describe('design tokens', () => {
  it('every token of _rc-tokens.scss is read, in its group, and the brand red is the approved one', () => {
    const tokens = parseRcTokens(tokensScss)
    expect(tokens.length).toBeGreaterThan(40)
    expect(tokens.find(t => t.name === '--rc-red')).toMatchObject({ value: '#ff0024', group: 'Brand and actions' })
    expect(tokens.find(t => t.name === '--rc-red-strong')?.value).toBe('#eb0020')
    expect(new Set(tokens.map(t => t.group))).toEqual(new Set(['Brand and actions', 'Text', 'Surfaces and lines', 'Session colours', 'States', 'Fonts', 'Text sizes', 'Spaces', 'Controls', 'Motion']))
  })
})
