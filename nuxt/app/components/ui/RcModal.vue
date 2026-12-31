<script setup lang="ts">
// PIP-809 (21/12): the window of the pilot UI, as the race calendar form (PIP-641): the page behind dimmed and
// blurred, a see-through panel with the section line, eyebrow + title, a close button, content and a footer for the
// actions. Esc (anywhere while open) and the close button emit close. Focus goes to the panel when it opens, Tab stays
// inside it, and it returns to what had it before when the window closes (review 21/12). A long content scrolls under a
// still header, with the app's own scrollbar (owner 22/12).
import { X } from '@lucide/vue'
import { nextTick, onBeforeUnmount, ref, watch } from 'vue'
import ScrollArea from '~/components/ui/ScrollArea.vue'
import { useI18n } from '~/i18n'

const props = withDefaults(defineProps<{ open: boolean, title: string, eyebrow?: string, width?: number, teleport?: boolean }>(), { eyebrow: '', width: 680, teleport: true })
const emit = defineEmits<{ close: [] }>()
const { t } = useI18n()
const panel = ref<HTMLElement | null>(null)
let before: HTMLElement | null = null
function onKey(event: KeyboardEvent) {
  if (event.key === 'Escape') { event.preventDefault(); emit('close'); return }
  if (event.key !== 'Tab' || !panel.value) return
  const items = [...panel.value.querySelectorAll<HTMLElement>('a[href], button:not([disabled]), input:not([disabled]), select:not([disabled]), textarea:not([disabled]), [tabindex]:not([tabindex="-1"])')]
  if (!items.length) { event.preventDefault(); return }
  const first = items[0]!, last = items[items.length - 1]!
  const at = document.activeElement
  if (event.shiftKey && (at === first || at === panel.value)) { event.preventDefault(); last.focus() }
  else if (!event.shiftKey && at === last) { event.preventDefault(); first.focus() }
}
watch(() => props.open, (open) => {
  if (typeof document === 'undefined') return
  if (open) {
    before = document.activeElement as HTMLElement | null
    document.addEventListener('keydown', onKey)
    void nextTick(() => panel.value?.focus())
  } else {
    document.removeEventListener('keydown', onKey)
    before?.focus?.(); before = null
  }
}, { immediate: true })
onBeforeUnmount(() => { if (typeof document !== 'undefined') document.removeEventListener('keydown', onKey) })
</script>

<template>
  <Teleport to="body" :disabled="!teleport">
    <Transition name="rc-modal">
      <div v-if="open" class="rc-modal-backdrop" @click.self="emit('close')">
        <section ref="panel" class="rc-modal" role="dialog" aria-modal="true" :aria-label="title" tabindex="-1" :style="{ width: `min(${width}px, 100%)` }">
          <header>
            <div><span v-if="eyebrow" class="rc-modal__eyebrow">{{ eyebrow }}</span><h2>{{ title }}</h2></div>
            <button type="button" class="rc-modal__close" :aria-label="t('common.close')" @click="emit('close')"><X :size="20" aria-hidden="true" /></button>
          </header>
          <ScrollArea class="rc-modal__body" themed :label="title"><slot /></ScrollArea>
          <footer v-if="$slots.footer"><slot name="footer" /></footer>
        </section>
      </div>
    </Transition>
  </Teleport>
</template>

<style scoped lang="scss">
@use '@/assets/scss/racing-modal' as modal;
@use '@/assets/scss/phone' as phone;
.rc-modal-backdrop { position: fixed; inset: 0; z-index: 1000; display: grid; place-items: center; padding: 24px; @include modal.backdrop; }
.rc-modal { display: flex; flex-direction: column; gap: 20px; box-sizing: border-box; max-height: calc(100dvh - 84px); overflow: hidden; padding: 28px; border: 1px solid; color: var(--rc-ink); @include modal.panel; }
.rc-modal:focus { outline: none; }
/* the scrollbar stands in the window's right padding, not over the content */
.rc-modal__body { flex: 0 1 auto; min-height: 0; overflow: hidden auto; margin-right: -18px; padding-right: 12px; }
.rc-modal__body:focus-visible { outline: 1px solid var(--rc-field-edge); outline-offset: 2px; }
header { display: flex; justify-content: space-between; align-items: flex-start; gap: 16px; padding-bottom: 20px; border-bottom: 1px solid var(--rc-section-line); border-image: var(--rc-rule-x) 1; }
h2 { margin: 0; @include modal.title; }
.rc-modal__eyebrow { display: block; margin-bottom: 7px; color: var(--rc-ink-eyebrow); font-size: 11px; letter-spacing: 1.5px; font-weight: 500; text-transform: uppercase; }
.rc-modal__close { display: grid; place-items: center; width: 40px; height: 40px; flex-shrink: 0; border: 1px solid var(--rc-section-line); background: transparent; color: var(--rc-close); cursor: pointer; transition: color 140ms ease, border-color 140ms ease, background-color 140ms ease; }
.rc-modal__close:hover { color: var(--rc-ink); border-color: var(--rc-close-edge-hover); background: var(--rc-close-fill-hover); }
.rc-modal__close:focus-visible { outline: 2px solid var(--rc-ink); outline-offset: -4px; }
footer { display: flex; justify-content: flex-end; gap: 12px; padding-top: 20px; border-top: 1px solid var(--rc-section-line); border-image: var(--rc-rule-x) 1; }
.rc-modal-enter-active { transition: opacity 220ms ease; }
.rc-modal-leave-active { transition: opacity 160ms ease; }
.rc-modal-enter-active .rc-modal { transition: transform 220ms cubic-bezier(.2,.7,.2,1); }
.rc-modal-enter-from, .rc-modal-leave-to { opacity: 0; }
.rc-modal-enter-from .rc-modal { transform: translateY(10px) scale(.98); }
@media (prefers-reduced-motion: reduce) { .rc-modal-enter-active, .rc-modal-leave-active, .rc-modal-enter-active .rc-modal { transition-duration: 1ms; } .rc-modal-enter-from .rc-modal { transform: none; } }
@media (max-width: 560px) { .rc-modal { padding: 20px; } h2 { font-size: 24px; } }
// PIP-823: on a phone the window comes up from the bottom, as wide as the screen, near the thumb.
@include phone.phone {
  .rc-modal-backdrop { place-items: end center; padding: calc(12px + env(safe-area-inset-top, 0px)) env(safe-area-inset-right, 0px) 0 env(safe-area-inset-left, 0px); }
  .rc-modal { gap: 16px; padding: 20px 16px calc(20px + env(safe-area-inset-bottom, 0px)); max-height: 100%; border-width: 1px 0 0; }
  .rc-modal__body { margin-right: -8px; padding-right: 8px; }
  header { padding-bottom: 14px; } h2 { font-size: 24px; } .rc-modal__close { width: 44px; height: 44px; }
  footer { padding-top: 16px; }
  footer :deep(.rc-btn) { flex: 1; min-height: 46px; }
  .rc-modal-enter-from .rc-modal { transform: translateY(40px); }
}
header { flex-shrink: 0; }
.rc-modal__body { overscroll-behavior: contain; }
@media (max-height: 500px) {
  .rc-modal { padding-block: 10px; gap: 10px; }
  header { padding-bottom: 8px; }
  h2 { font-size: 20px; }
  footer { padding-top: 8px; }
}
</style>
