import { onBeforeUnmount, onMounted, readonly, ref } from 'vue'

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
