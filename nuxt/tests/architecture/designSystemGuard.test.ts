// PIP-809 (21/12): pilot pages may not add hand-written controls; the common components of the catalog are the way.
import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { describe, expect, it } from 'vitest'
import { countControls, openingTags, overBaseline, RULES, staleBaseline, type Counts } from '../../scripts/designSystemGuard'

const APP = resolve(process.cwd(), 'app')
const baseline = JSON.parse(readFileSync(resolve(process.cwd(), 'scripts/design-system-baseline.json'), 'utf8')) as Counts
const count = (template: string, id: keyof typeof RULES) => openingTags(template).filter(t => RULES[id].test(t)).length

describe('design system guard', () => {
  it('no pilot file writes more controls by hand than it did when the catalog was made', () => {
    expect(overBaseline(countControls(APP), baseline)).toEqual([])
  })
  it('the baseline comes down with the files (removed controls cannot come back unnoticed)', () => {
    expect(staleBaseline(countControls(APP), baseline)).toEqual([])
  })
  it('a new hand-written control is caught and names the component to use', () => {
    expect(overBaseline({ 'components/New.vue': { select: 1 } }, {})).toEqual(['components/New.vue: 1 select scritti a mano (prima 0) - usa RcSelect'])
    expect(overBaseline({ 'a.vue': { 'rc-btn': 2 } }, { 'a.vue': { 'rc-btn': 2 } })).toEqual([])
  })
  it('reads tags as Vue writes them: class in any position, :class, ">" inside an expression, comments ignored', () => {
    expect(count('<button class="extra rc-btn">x</button>', 'rc-btn')).toBe(1)
    expect(count('<button v-if="n > 1" class="rc-btn rc-btn--compact">x</button>', 'rc-btn')).toBe(1)
    expect(count(`<button :class="['rc-btn rc-btn--toggle', { on }]">x</button>`, 'rc-btn')).toBe(1)
    expect(count('<button class="rc-btn__arrow-host">x</button><RcButton class="rc-btn">x</RcButton>', 'rc-btn')).toBe(0)
    expect(count('<!-- <select> --><p data-type="checkbox"></p><select></select>', 'select')).toBe(1)
    expect(count('<p data-type="checkbox"></p><input type="checkbox">', 'checkbox')).toBe(1)
  })
})
