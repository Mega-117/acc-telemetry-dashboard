// Owner 23/12 (rule R7, panel of the sentences): Ctrl+K and the sentences shown while the talk key is held look like one
// panel. They are two cards in the same place: the one that arrives starts with the size and the mark of the one that
// leaves, and carries a picture of its content while it fades.
import { disarm, VIEW_IN_MS, VIEW_OUT_MS } from './useViewFade'

export const HAND_OVER_MS = 260
const GLIDE = { duration: HAND_OVER_MS, easing: 'cubic-bezier(0.16, 1, 0.3, 1)' }

export interface PanelParts { card: HTMLElement, logo: HTMLElement | null, content: HTMLElement | null }
export interface PanelPicture { width: number, height: number, logoLeft: number | null, picture: HTMLElement | null, opacity: number }

/** How much of it is seen now: released before it had appeared, it leaves from there and never flashes. */
const seen = (el: HTMLElement | null) => el ? Number(getComputedStyle(el).opacity || 1) : 1
const lessMotion = () => !!window.matchMedia?.('(prefers-reduced-motion: reduce)').matches
let running: Animation[] = []
let shownPicture: HTMLElement | null = null
/** Whatever was still moving stops: a quick press and release never leaves a picture or a wrong size behind. */
export function stopHandOver() {
  for (const animation of running) animation.cancel()
  running = []
  shownPicture?.remove()
  shownPicture = null
}

/** Ctrl+K as it is on screen now, or null: hidden, closed, or not in this window. */
export function controlKParts(root: ParentNode = document): PanelParts | null {
  const card = root.querySelector<HTMLElement>('[data-surface-region="training"][data-presentation-hidden="false"] .overlay-card')
  if (!card?.getClientRects().length) return null
  return { card, logo: card.querySelector<HTMLElement>('.ck-logo-anchor'), content: card.querySelector<HTMLElement>('.overlay-content') }
}

/** The leaving card, taken before it goes: size, place of the mark, and its content as a picture nobody can use. */
export function takePicture({ card, logo, content }: PanelParts): PanelPicture {
  const box = card.getBoundingClientRect()
  let picture: HTMLElement | null = null
  if (content) {
    const at = content.getBoundingClientRect()
    let copy = content.cloneNode(true) as HTMLElement
    Object.assign(copy.style, { position: 'absolute', left: `${at.left - box.left}px`, top: `${at.top - box.top}px`, width: `${at.width}px`, height: `${at.height}px`, margin: '0', maxWidth: 'none', maxHeight: 'none' })
    // Ctrl+K's styles are written from its page down: the picture keeps the empty shells of the page and of the card
    const page = card.closest<HTMLElement>('.training-overlay')
    for (const shell of page ? [card, page] : []) {
      const around = shell.cloneNode(false) as HTMLElement
      Object.assign(around.style, { position: 'absolute', inset: '0', width: 'auto', height: 'auto', maxWidth: 'none', maxHeight: 'none', padding: '0', border: '0', background: 'none', boxShadow: 'none', overflow: 'visible', transform: 'none' })
      around.append(copy)
      copy = around
    }
    picture = document.createElement('div')
    picture.className = 'panel-picture ck-view-picture'
    Object.assign(picture.style, { position: 'absolute', inset: '0', pointerEvents: 'none' })
    picture.append(copy)
    disarm(picture)
  }
  return { width: box.width, height: box.height, logoLeft: logo ? logo.getBoundingClientRect().left - box.left : null, picture, opacity: seen(content) }
}

/** The arriving card: from the size of the leaving one to its own; alone on the screen it only appears. */
export function handOver(to: PanelParts, from: PanelPicture | null) {
  stopHandOver()
  if (lessMotion() || !to.card.animate) return
  const late = [{ opacity: 0 }, { opacity: 0, offset: VIEW_OUT_MS / (VIEW_OUT_MS + VIEW_IN_MS) }, { opacity: 1 }]
  if (!from) { running.push(to.card.animate([{ opacity: 0 }, { opacity: 1 }], { duration: VIEW_IN_MS, easing: 'ease-out' })); return }
  const own = to.card.getBoundingClientRect(), left = to.logo ? to.logo.getBoundingClientRect().left - own.left : 0
  const size = (width: number, height: number) => ({ width: `${width}px`, height: `${height}px`, maxWidth: 'none', maxHeight: 'none' })
  running.push(to.card.animate([size(from.width, from.height), size(own.width, own.height)], GLIDE))
  if (to.logo && from.logoLeft !== null) running.push(to.logo.animate([{ marginLeft: `${from.logoLeft - left}px`, marginRight: `${left - from.logoLeft}px` }, { marginLeft: '0px', marginRight: '0px' }], GLIDE))
  if (to.content) running.push(to.content.animate(late, { duration: VIEW_OUT_MS + VIEW_IN_MS }))
  if (from.picture) {
    const picture = shownPicture = from.picture
    to.card.append(picture)
    const out = picture.animate([{ opacity: from.opacity }, { opacity: 0 }], { duration: VIEW_OUT_MS, easing: 'ease-in', fill: 'forwards' })
    out.onfinish = () => { if (shownPicture === picture) { picture.remove(); shownPicture = null } }
    running.push(out)
  }
}

/** Alone on the screen it fades before it goes (the program hides its place a moment later, runtime/voicePanel.js). */
export function fadeAway(card: HTMLElement, done: () => void) {
  const opacity = seen(card)
  stopHandOver()
  if (lessMotion() || !card.animate) { done(); return }
  const out = card.animate([{ opacity }, { opacity: 0 }], { duration: VIEW_OUT_MS, easing: 'ease-in', fill: 'forwards' })
  out.onfinish = done
  running.push(out)
}
