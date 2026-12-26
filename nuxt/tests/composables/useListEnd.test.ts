// @vitest-environment jsdom
// PIP-823: the end of a growing list, seen inside its own area or in the whole page.
import { mount } from '@vue/test-utils'
import { defineComponent, h, nextTick, ref } from 'vue'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { positionOf, scrollerOf, useListEnd } from '~/composables/useListEnd'

interface Watcher { tell: (entries: { isIntersecting: boolean }[]) => void, root: Element | null, on: boolean }
let watchers: Watcher[] = []
beforeEach(() => {
  watchers = []
  vi.stubGlobal('IntersectionObserver', class {
    me: Watcher
    constructor(tell: Watcher['tell'], options: { root: Element | null }) { this.me = { tell, root: options.root, on: false }; watchers.push(this.me) }
    observe() { this.me.on = true }
    disconnect() { this.me.on = false }
  })
})
afterEach(() => { vi.unstubAllGlobals(); document.body.innerHTML = '' })

const area = (height: number) => {
  document.body.innerHTML = '<section style="overflow-y: auto"><p></p></section>'
  const box = document.querySelector('section')!
  Object.defineProperty(box, 'scrollHeight', { value: height })
  return { box, inside: document.querySelector('p')! }
}

describe('what scrolls around a list', () => {
  it('is its own area when the rows overflow it, otherwise the page', () => {
    const page = document.createElement('div')
    Object.defineProperty(document, 'scrollingElement', { configurable: true, value: page })
    const tall = area(900)
    expect(scrollerOf(tall.inside)).toBe(tall.box)
    expect(positionOf(tall.inside)).toBe(tall.box)
    const short = area(0)
    expect(scrollerOf(short.inside)).toBeNull()
    expect(positionOf(short.inside)).toBe(page)
  })
})

describe('the end of the list', () => {
  it('is told once in sight, watched again after every page, and never while loading or after leaving', async () => {
    const count = ref(25), busy = ref(false), reached = vi.fn()
    const w = mount(defineComponent({ setup() { const end = ref<HTMLElement | null>(null); useListEnd(end, () => count.value, busy, reached); return () => h('i', { ref: end }) } }))
    await nextTick()
    expect(watchers.at(-1)!.on).toBe(true)
    watchers.at(-1)!.tell([{ isIntersecting: false }])
    expect(reached).not.toHaveBeenCalled()
    watchers.at(-1)!.tell([{ isIntersecting: true }])
    expect(reached).toHaveBeenCalledTimes(1)
    busy.value = true; await nextTick()
    expect(watchers.some(x => x.on)).toBe(false)
    busy.value = false; count.value = 50; await nextTick()
    expect(watchers.filter(x => x.on)).toHaveLength(1)
    w.unmount()
    expect(watchers.some(x => x.on)).toBe(false)
  })
})
