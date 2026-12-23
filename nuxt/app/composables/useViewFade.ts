// PIP-817 (owner 23/12, rule R7): every change of view inside Ctrl+K looks the same - the old content fades, the panel
// takes its new size with its own animation, the new content appears. The new view is there and answers at once: what
// fades over it is only a picture of the old one.
import { nextTick, onBeforeUnmount, watch, type Ref } from 'vue'

export const VIEW_OUT_MS = 110
export const VIEW_IN_MS = 140

/** A picture: seen as it was, never found by a reader or by its name. Its buttons keep the attribute their look hangs on;
 * the wheel leaves out whatever is in a picture (useOverlayActionSelection.ts, actionButtons). */
export function disarm(picture: HTMLElement) {
  for (const el of [picture, ...picture.querySelectorAll('*')]) {
    for (const name of ['id', 'role', 'aria-live']) el.removeAttribute(name)
  }
  picture.inert = true
  picture.setAttribute('aria-hidden', 'true')
}

/** `swap`: a change of the whole content has its own transition with the same times (.content-swap): no picture for it. */
export function useViewFade(card: Ref<HTMLElement | null>, view: () => string, swap: () => string) {
  let picture: HTMLElement | null = null
  const drop = () => { picture?.remove(); picture = null }
  watch([view, swap], ([, now], [, before]) => {
    drop()
    const content = card.value?.querySelector<HTMLElement>('.overlay-content')
    if (now !== before || !content?.animate || window.matchMedia?.('(prefers-reduced-motion: reduce)').matches) return
    const copy = content.cloneNode(true) as HTMLElement
    disarm(copy)
    copy.classList.add('ck-view-picture')
    Object.assign(copy.style, { left: `${content.offsetLeft}px`, top: `${content.offsetTop}px`, width: `${content.offsetWidth}px`, height: `${content.offsetHeight}px` })
    picture = copy
    card.value!.append(copy)
    copy.animate([{ opacity: 1 }, { opacity: 0 }], { duration: VIEW_OUT_MS, easing: 'ease-in', fill: 'forwards' }).onfinish = () => { if (picture === copy) drop() }
    void nextTick(() => content.animate([{ opacity: 0 }, { opacity: 0, offset: VIEW_OUT_MS / (VIEW_OUT_MS + VIEW_IN_MS) }, { opacity: 1 }], { duration: VIEW_OUT_MS + VIEW_IN_MS }))
  })
  onBeforeUnmount(drop)
}
