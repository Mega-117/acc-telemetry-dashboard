// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from 'vitest'
import { installScrollbarActivity } from '~/services/ui/scrollbarActivity'

let dispose: (() => void) | undefined
afterEach(() => { dispose?.(); document.body.innerHTML = ''; vi.useRealTimers() })
describe('global scrollbar activity', () => {
  it('reveals only overflowing panels, including a delegated history region, and cleans up', () => {
    vi.useFakeTimers()
    document.body.innerHTML = '<aside data-scroll-host><h3>Summary</h3><section data-scroll-port style="overflow-y:auto"></section></aside>'
    const port = document.querySelector('section')!
    let height = 100
    Object.defineProperties(port, {
      clientHeight: {value:100}, clientWidth: {value:200}, scrollHeight: {get:()=>height},
    })
    dispose = installScrollbarActivity()
    const hover = (pointerType:string) => {
      const event = new Event('pointerover', {bubbles:true})
      Object.defineProperty(event, 'pointerType', {value:pointerType})
      document.querySelector('h3')!.dispatchEvent(event)
      vi.advanceTimersByTime(35)
    }
    const visible = () => document.querySelectorAll('.rc-scroll-thumb.visible')
    hover('mouse')
    expect(visible()).toHaveLength(0)
    height = 400
    hover('mouse')
    expect(visible()).toHaveLength(1)
    expect(visible()[0]?.getAttribute('data-axis')).toBe('y')
    hover('touch')
    expect(visible()).toHaveLength(0)
    port.dispatchEvent(new Event('scroll'))
    vi.advanceTimersByTime(35)
    expect(visible()).toHaveLength(1)
    vi.advanceTimersByTime(700)
    expect(visible()).toHaveLength(0)
    dispose()
    expect(document.querySelector('.rc-scroll-thumb')).toBeNull()
  })
  it('tracks nested and document scrolling independently and resets the idle delay', () => {
    vi.useFakeTimers(); dispose = installScrollbarActivity()
    const parent = document.createElement('div'), child = document.createElement('div')
    document.body.append(parent); parent.append(child)
    child.dispatchEvent(new Event('scroll'))
    expect(child.classList.contains('is-scrolling')).toBe(true)
    expect(parent.classList.contains('is-scrolling')).toBe(false)
    vi.advanceTimersByTime(500)
    child.dispatchEvent(new Event('scroll'))
    document.dispatchEvent(new Event('scroll'))
    vi.advanceTimersByTime(500)
    expect(child.classList.contains('is-scrolling')).toBe(true)
    vi.advanceTimersByTime(150)
    expect(child.classList.contains('is-scrolling')).toBe(false)
    expect(document.documentElement.classList.contains('is-scrolling')).toBe(false)
    child.dispatchEvent(new Event('scroll')); child.remove(); dispose()
    expect(vi.getTimerCount()).toBe(0)
    expect(child.classList.contains('is-scrolling')).toBe(false)
  })
})
