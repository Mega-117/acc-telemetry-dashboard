import { onBeforeUnmount, onMounted, readonly, ref, watch, type Ref } from 'vue'

// PIP-823: "phone" and "touch" (phone or tablet) are one definition for scripts and styles - assets/scss/_phone.scss has the
// same queries (a test keeps them equal). A PC with a mouse is never one of them, even with a touch screen, nor is the
// Suite, whose window is at least 1024x700.
export const PHONE_QUERY = '(max-width: 700px), (min-width: 560px) and (max-width: 950px) and (max-height: 500px) and (orientation: landscape)'
export const TOUCH_QUERY = `${PHONE_QUERY}, (hover: none) and (pointer: coarse) and (max-width: 1600px)`

function useMedia(text: string) {
  const query = typeof window === 'undefined' ? undefined : window.matchMedia?.(text)
  const matches = ref(query?.matches ?? false)
  const update = () => { matches.value = query?.matches ?? false }
  onMounted(() => { update(); query?.addEventListener?.('change', update) })
  onBeforeUnmount(() => query?.removeEventListener?.('change', update))
  return readonly(matches)
}

/** True on a phone, live: turning the phone or resizing the browser changes it. */
export const usePhoneLayout = () => useMedia(PHONE_QUERY)
/** True on a phone or a tablet: navigation under the thumb and lists that grow while scrolling. */
export const useTouchLayout = () => useMedia(TOUCH_QUERY)

// Safari can resume with stale viewport metrics, then settle without a resize event.
export function useTouchViewport(touch: Readonly<Ref<boolean>>) {
  const box = ref<Record<string, string>>({})
  onMounted(() => {
    watch(touch, (active, _, cleanup) => {
      const viewport = window.visualViewport
      if (!active || !viewport) return
      let frame = 0
      let settled = 0
      function measure() {
        frame = 0
        // Pinch zoom belongs to the browser. Do not reflow the app while magnified.
        if (!viewport || document.hidden || viewport.scale !== 1 || viewport.height <= 0) return
        box.value = {
          '--phone-visible-height': viewport.height + 'px',
          '--phone-visible-top': Math.max(0, viewport.offsetTop) + 'px',
        }
      }
      function schedule() {
        if (!frame) frame = requestAnimationFrame(measure)
      }
      function resume() {
        clearTimeout(settled)
        if (document.hidden) return
        schedule()
        settled = window.setTimeout(schedule, 350)
      }
      viewport.addEventListener('resize', schedule)
      viewport.addEventListener('scroll', schedule)
      window.addEventListener('pageshow', resume)
      window.addEventListener('resize', resume)
      document.addEventListener('visibilitychange', resume)
      resume()
      cleanup(() => {
        cancelAnimationFrame(frame)
        clearTimeout(settled)
        viewport.removeEventListener('resize', schedule)
        viewport.removeEventListener('scroll', schedule)
        window.removeEventListener('pageshow', resume)
        window.removeEventListener('resize', resume)
        document.removeEventListener('visibilitychange', resume)
        box.value = {}
      })
    }, { immediate: true })
  })
  return box
}
