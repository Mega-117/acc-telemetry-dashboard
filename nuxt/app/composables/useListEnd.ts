import { onBeforeUnmount, watch, type Ref } from 'vue'

/** What really scrolls around an element: a list's own area, or - in the coach's page on a phone - the whole page. */
export function scrollerOf(from: HTMLElement | null): Element | null {
  for (let el = from?.parentElement; el; el = el.parentElement) {
    if (/auto|scroll/.test(getComputedStyle(el).overflowY) && el.scrollHeight > el.clientHeight + 1) return el
  }
  return null
}

/** The same, or the whole document when that is what scrolls: for reading and setting the position. */
export const positionOf = (from: HTMLElement | null) => scrollerOf(from) ?? document.scrollingElement

// PIP-823: tells when the end of a growing list is within one screen. It is watched again after every page: on a tall
// screen the end may still be in sight, and an observer speaks only when something changes.
export function useListEnd(end: Ref<HTMLElement | null>, count: () => number, busy: Ref<boolean>, reached: () => void) {
  let observer: IntersectionObserver | null = null
  watch([end, count, busy], () => {
    observer?.disconnect()
    observer = null
    if (!end.value || busy.value || typeof IntersectionObserver === 'undefined') return
    observer = new IntersectionObserver((entries) => {
      if (entries.some(entry => entry.isIntersecting)) reached()
    }, { root: scrollerOf(end.value), rootMargin: '0px 0px 600px 0px' })
    observer.observe(end.value)
  }, { flush: 'post' })
  onBeforeUnmount(() => observer?.disconnect())
}
