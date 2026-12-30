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
  it('a disabled link is a disabled button: it neither navigates nor fires its click', async () => {
    let clicks = 0
    const w = mount(RcButton, { props: { href: 'https://x', disabled: true }, attrs: { onClick: () => { clicks++ } } })
    expect(w.element.tagName).toBe('BUTTON')
    expect(w.attributes('href')).toBeUndefined()
    expect(w.attributes('disabled')).toBeDefined()
    await w.trigger('click')
    expect(clicks).toBe(0)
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
    const w = mount(RcSegmented, { attrs: { 'aria-label': 'Vista' }, props: { options, mode: 'tabs', modelValue: value.value, 'onUpdate:modelValue': (v: 'a' | 'b' | 'c') => { value.value = v; void w.setProps({ modelValue: v }) } }, attachTo: document.body })
    expect(w.attributes('role')).toBe('tablist')
    expect(w.attributes('aria-label')).toBe('Vista')
    const tabs = w.findAll('button')
    expect(tabs.map(t => t.attributes('aria-selected'))).toEqual(['true', 'false', 'false'])
    expect(new Set(tabs.map(t => t.attributes('id'))).size).toBe(3)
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
    const w = mount(RcSegmented, { attrs: { 'aria-label': 'Tipo' }, props: { options, modelValue: 'b' } })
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
    const w = mount(RcSelect, { attrs: { 'aria-label': 'Auto' }, props: { compact: true, width: 'car', options: [{ value: 'x', label: 'Ferrari' }], modelValue: 'x' } })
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
    expect(new Set(tokens.map(t => t.group))).toEqual(new Set(['Timing chart and telemetry navigation', 'Brand and actions', 'Text', 'Surfaces and lines', 'Cards over the game', 'Session colours', 'States', 'Small Ctrl+K copies', 'Fonts', 'Text sizes', 'Spaces', 'Controls', 'Motion']))
  })
})

describe('fields, states and window', async () => {
  const { setLocale } = await import('../../app/i18n')
  setLocale('it')
  const RcSlider = (await import('../../app/components/ui/RcSlider.vue')).default
  const RcTextField = (await import('../../app/components/ui/RcTextField.vue')).default
  const RcAlert = (await import('../../app/components/ui/RcAlert.vue')).default
  const RcEmptyState = (await import('../../app/components/ui/RcEmptyState.vue')).default
  const RcErrorState = (await import('../../app/components/ui/RcErrorState.vue')).default
  const RcSpinner = (await import('../../app/components/ui/RcSpinner.vue')).default
  const RcModal = (await import('../../app/components/ui/RcModal.vue')).default

  it('slider: shows and announces the value with its unit, emits numbers', async () => {
    const w = mount(RcSlider, { props: { label: 'Volume', unit: '%', modelValue: 80 } })
    expect(w.find('output').text()).toBe('80 %')
    expect(w.find('input').attributes('aria-valuetext')).toBe('80 %')
    await w.find('input').setValue('55')
    expect(w.emitted('update:modelValue')![0]).toEqual([55])
  })
  it('text field: label bound to the input, error marks it invalid and describes it', () => {
    const ok = mount(RcTextField, { props: { label: 'Pista', modelValue: 'Monza' } })
    expect(ok.find('label').attributes('for')).toBe(ok.find('input').attributes('id'))
    expect(ok.find('input').attributes('aria-invalid')).toBeUndefined()
    const bad = mount(RcTextField, { props: { label: 'Pista', modelValue: 'Monz', error: 'Scegli una pista' } })
    const input = bad.find('input')
    expect(input.classes()).toContain('is-invalid')
    expect(input.attributes('aria-invalid')).toBe('true')
    expect(bad.find(`#${input.attributes('aria-describedby')}`).text()).toBe('Scegli una pista')
    expect(ok.find('input').attributes('aria-describedby')).toBeUndefined()
  })
  it('alert: errors are alerts, the other tones status messages', () => {
    expect(mount(RcAlert, { slots: { default: 'x' } }).attributes('role')).toBe('alert')
    expect(mount(RcAlert, { props: { tone: 'success' }, slots: { default: 'x' } }).attributes('role')).toBe('status')
  })
  it('empty and error states: the message, the action, Retry emits retry', async () => {
    expect(mount(RcEmptyState, { props: { message: 'Nessuna gara' } }).text()).toBe('Nessuna gara')
    const e = mount(RcErrorState, { props: { message: 'Non caricata' } })
    expect(e.find('button.rc-btn').text()).toBe('Riprova')
    await e.find('button').trigger('click')
    expect(e.emitted('retry')).toHaveLength(1)
    expect(mount(RcErrorState, { props: { message: 'x', retry: false } }).find('button').exists()).toBe(false)
  })
  it('spinner: announced only with a label', () => {
    expect(mount(RcSpinner, { props: { label: 'Calcolo' } }).attributes('role')).toBe('status')
    expect(mount(RcSpinner).attributes('role')).toBeUndefined()
  })
  it('window: a modal dialog with its title; Esc anywhere and the close button emit close; closed renders nothing', async () => {
    const w = mount(RcModal, { props: { open: true, title: 'Nuova gara' }, slots: { default: 'corpo' }, attachTo: document.body, global: { stubs: { Teleport: true, Transition: false } } })
    const dialog = w.find('[role="dialog"]')
    expect(dialog.attributes('aria-modal')).toBe('true')
    expect(dialog.attributes('aria-label')).toBe('Nuova gara')
    document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape' }))
    await w.find('.rc-modal__close').trigger('click')
    expect(w.emitted('close')).toHaveLength(2)
    w.unmount()
    expect(mount(RcModal, { props: { open: false, title: 'x' }, global: { stubs: { Teleport: true } } }).find('[role="dialog"]').exists()).toBe(false)
  })
})
