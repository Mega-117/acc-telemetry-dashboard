import { computed, onBeforeUnmount, onMounted, ref } from 'vue'

export interface TourStep { step: number, ms: number }
/**
 * The small animations of the window "Novità" (owner 22/12): frames that follow one another by themselves and start again;
 * the mouse over them, or the keyboard's focus in them, stops them; a step pressed goes to its first frame. Who asked the
 * system for less motion gets still pictures: `still` names the one to show for each step; with `slides` (nothing to press
 * there) they follow one another slowly.
 */
export function useNewsTour<F extends TourStep>(frames: readonly F[], start: readonly number[], still: readonly number[] = start, slides = false) {
  const at = ref(0)
  const frame = computed(() => frames[at.value]!)
  const holds = { mouse: false, focus: false }
  let timer: ReturnType<typeof setTimeout> | undefined
  let reduced = false
  function run() {
    clearTimeout(timer)
    if (reduced && slides) { timer = setTimeout(() => { at.value = still[(still.indexOf(at.value) + 1) % still.length]!; run() }, 5000); return }
    if (reduced || holds.mouse || holds.focus) return
    timer = setTimeout(() => { at.value = (at.value + 1) % frames.length; run() }, frame.value.ms)
  }
  function hold(by: keyof typeof holds, value: boolean) { holds[by] = value; run() }
  function go(step: number) { at.value = (reduced ? still : start)[step]!; run() }
  onMounted(() => {
    reduced = window.matchMedia?.('(prefers-reduced-motion: reduce)').matches === true
    if (reduced) at.value = still[slides ? 0 : still.length - 1]!
    run()
  })
  onBeforeUnmount(() => clearTimeout(timer))
  const listeners = {
    mouseenter: () => hold('mouse', true), mouseleave: () => hold('mouse', false),
    // a step pressed with the mouse keeps the focus: only the keyboard's focus holds the tour
    focusin: (event: FocusEvent) => hold('focus', (event.target as HTMLElement).matches(':focus-visible')),
    focusout: () => hold('focus', false),
  }
  return { frame, go, listeners }
}
