<script setup lang="ts" generic="T extends string">
// PIP-809 (21/12): the view switch of the pilot UI (.rc-switch, e.g. Sessione / Telemetria, Focus / Completa,
// Giro / Box), with the sliding selection of v-rc-switch. mode "tabs": a tablist that switches what the page shows
// (arrows, Home, End move and choose, as WAI-ARIA tabs); mode "toggle": a group of pressed buttons (a filter).
import { nextTick, useId } from 'vue'
import { vRcSwitch } from '~/directives/rcSwitch'

const props = withDefaults(defineProps<{
  /** action: the wheel's name of the option, in Ctrl+K. panel: id of the element the tab shows (tabs mode), so a screen reader can go from the tab to its content. */
  options: ReadonlyArray<{ value: T, label: string, title?: string, panel?: string, action?: string }>
  mode?: 'tabs' | 'toggle'
  compact?: boolean
}>(), { mode: 'toggle', compact: false })
const model = defineModel<T>({ required: true })
const uid = useId()
// the name of the group (aria-label) falls through to the root element

function onKey(event: KeyboardEvent) {
  if (props.mode !== 'tabs') return
  const order = props.options.map(o => o.value)
  const at = order.indexOf(model.value)
  const next = event.key === 'ArrowRight' ? order[(at + 1) % order.length] : event.key === 'ArrowLeft' ? order[(at - 1 + order.length) % order.length]
    : event.key === 'Home' ? order[0] : event.key === 'End' ? order[order.length - 1] : undefined
  if (next === undefined) return
  event.preventDefault()
  const list = event.currentTarget as HTMLElement | null
  model.value = next
  void nextTick(() => list?.querySelector<HTMLElement>('[aria-selected="true"]')?.focus())
}
</script>

<template>
  <div
    v-rc-switch :class="['rc-switch', { 'rc-switch--compact': compact }]"
    :role="mode === 'tabs' ? 'tablist' : 'group'" @keydown="onKey"
  >
    <button
      v-for="o in options" :key="o.value" type="button" :title="o.title"
      :id="mode === 'tabs' ? `${uid}-${o.value}` : undefined" :role="mode === 'tabs' ? 'tab' : undefined"
      :aria-controls="mode === 'tabs' ? o.panel : undefined"
      :aria-selected="mode === 'tabs' ? model === o.value : undefined"
      :aria-pressed="mode === 'toggle' ? model === o.value : undefined"
      :tabindex="mode === 'tabs' ? (model === o.value ? 0 : -1) : undefined"
      :data-overlay-wheel-action="o.action" :class="{ active: model === o.value }" @click="model = o.value"
    >{{ o.label }}</button>
  </div>
</template>
