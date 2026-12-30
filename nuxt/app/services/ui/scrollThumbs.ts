// One pair of floating thumbs for the active scrollport. Native scrolling, focus,
// touch inertia and keyboard navigation remain on the original element.
export function installScrollThumbs(doc: Document) {
  const root = doc.documentElement
  const win = doc.defaultView!
  const controller = new AbortController()
  const capture = { capture: true, signal: controller.signal }
  const axes = ['x', 'y'] as const
  type Axis = typeof axes[number]
  const thumbs = axes.map(axis => {
    const node = doc.createElement('div')
    node.className = 'rc-scroll-thumb'
    node.dataset.axis = axis
    node.setAttribute('aria-hidden', 'true')
    doc.body.append(node)
    return node
  })
  let hover: Element | null = null
  let scrolling: Element | null = null
  let active: Element | null = null
  let drag: { axis: Axis; origin: number; offset: number; ratio: number; id: number } | null = null
  let frame = 0
  let mouse = false
  function schedule() {
    if (!frame) frame = win.requestAnimationFrame(paint)
  }
  const observer = typeof ResizeObserver === 'undefined' ? null : new ResizeObserver(schedule)
  function overflow(el: Element, axis: Axis) {
    const vertical = axis === 'y'
    const range = vertical ? el.scrollHeight - el.clientHeight : el.scrollWidth - el.clientWidth
    if (range <= 0) return 0
    const style = win.getComputedStyle(el)
    const mode = vertical ? style.overflowY : style.overflowX
    return /^(auto|scroll|overlay)$/.test(mode) || (el === root && mode === 'visible') ? range : 0
  }
  function findPort(target: Element | null) {
    if (!target?.isConnected) return null
    for (let el: Element | null = target; el; el = el.parentElement) {
      const port = el.hasAttribute('data-scroll-host') ? el.querySelector('[data-scroll-port]') : el
      if (port && (overflow(port,'y') || overflow(port,'x'))) return port
    }
    return null
  }
  function paint() {
    frame = 0
    const el = drag ? active : scrolling?.isConnected ? scrolling : findPort(hover)
    if (active !== el) {
      observer?.disconnect()
      active = el
      if (el) {
        observer?.observe(el)
        if (el.firstElementChild) observer?.observe(el.firstElementChild)
      }
    }
    const box = el && el !== root ? el.getBoundingClientRect() : null
    thumbs.forEach((thumb, i) => {
      const axis = axes[i]!
      const range = el && el.isConnected ? overflow(el, axis) : 0
      const vertical = axis === 'y'
      if (!el || !range || !el.clientHeight || !el.clientWidth) {
        thumb.classList.remove('visible')
        return
      }
      const extent = vertical ? el.clientHeight : el.clientWidth
      const track = Math.max(0, extent - 4)
      const length = Math.min(track, Math.max(24, track * extent / (extent + range)))
      const offset = vertical ? el.scrollTop : Math.abs(el.scrollLeft)
      const travel = track - length
      const pos = 2 + travel * Math.max(0, Math.min(1, offset / range))
      const x = (box ? box.left + el.clientLeft : 0) + (vertical ? el.clientWidth - 5 : pos)
      const y = (box ? box.top + el.clientTop : 0) + (vertical ? pos : el.clientHeight - 5)
      thumb.style.transform = 'translate3d(' + x + 'px,' + y + 'px,0)'
      thumb.style.setProperty('--thumb-length', length + 'px')
      thumb.classList.toggle('mouse', mouse)
      thumb.classList.toggle('visible', travel > 0)
    })
  }
  function reset() {
    hover = scrolling = drag = null
    schedule()
  }
  doc.addEventListener('pointerover', event => {
    if (drag || !(event.target instanceof Element) || event.target.classList.contains('rc-scroll-thumb')) return
    mouse = event.pointerType === 'mouse'
    hover = mouse ? event.target : null
    scrolling = null
    schedule()
  }, capture)
  doc.addEventListener('pointerout', e => { if (!e.relatedTarget && !drag) reset() }, capture)
  doc.addEventListener('pointerdown', event => {
    if (event.pointerType === 'touch') {
      mouse = false
      reset()
    }
  }, capture)
  win.addEventListener('blur', reset, capture)
  win.addEventListener('resize', schedule, capture)
  for (const [i, thumb] of thumbs.entries()) {
    const axis = axes[i]!
    const vertical = axis === 'y'
    thumb.addEventListener('pointerdown', e => {
      if (!active || e.pointerType !== 'mouse' || e.button !== 0) return
      const travel = (vertical ? active.clientHeight - thumb.offsetHeight : active.clientWidth - thumb.offsetWidth) - 4
      if (travel <= 0) return
      e.preventDefault()
      drag = { axis, id:e.pointerId, origin:vertical ? e.clientY : e.clientX,
        offset:vertical ? active.scrollTop : active.scrollLeft, ratio:overflow(active,axis)/travel }
      thumb.setPointerCapture(e.pointerId)
    })
    thumb.addEventListener('pointermove', e => {
      if (!active || drag?.id !== e.pointerId || drag.axis !== axis) return
      const value = drag.offset + ((vertical ? e.clientY : e.clientX) - drag.origin) * drag.ratio
      if (vertical) active.scrollTop = value
      else active.scrollLeft = value
    })
    thumb.addEventListener('lostpointercapture', () => { drag = null; schedule() })
    thumb.addEventListener('wheel', e => {
      if (!active || e.ctrlKey) return
      e.preventDefault()
      active.scrollBy(e.deltaX, e.deltaY)
    }, { passive: false })
  }
  return {
    scroll(el: Element) { scrolling = el; schedule() },
    idle(el: Element) { if (scrolling === el) { scrolling = null; schedule() } },
    dispose() {
      controller.abort()
      observer?.disconnect()
      win.cancelAnimationFrame(frame)
      thumbs.forEach(node => node.remove())
    },
  }
}
