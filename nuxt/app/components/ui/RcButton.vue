<script setup lang="ts">
// PIP-809 (21/12): the one action button of Racer Core's pilot UI (the .rc-btn look of _racing-theme.scss, PIP-633).
// variant: secondary (default, light edge), primary (red fill), danger (red, never filled). compact: the 34 px row
// size. toggle: an on/off choice (aria-pressed), coloured by --rc-toggle-color. arrow: the chevron at the end that
// says "goes somewhere". to / href: rendered as a link (NuxtLink / <a>) with the same look.
import { computed, resolveComponent } from 'vue'
import RacingIcon from './RacingIcon.vue'

const props = withDefaults(defineProps<{
  variant?: 'secondary' | 'primary' | 'danger'
  compact?: boolean
  toggle?: boolean
  pressed?: boolean
  arrow?: boolean
  to?: string
  href?: string
  type?: 'button' | 'submit' | 'reset'
  disabled?: boolean
}>(), { variant: 'secondary', compact: false, toggle: false, pressed: false, arrow: false, type: 'button', disabled: false })

// A disabled link becomes a disabled button: an <a> with aria-disabled would still navigate and fire its click
// (review 21/12).
const isLink = computed(() => !props.disabled && !!(props.to || props.href))
const tag = computed(() => !isLink.value ? 'button' : props.to ? resolveComponent('NuxtLink') : 'a')
const classes = computed(() => ['rc-btn', {
  'rc-btn--primary': props.variant === 'primary',
  'rc-btn--danger': props.variant === 'danger',
  'rc-btn--compact': props.compact,
  'rc-btn--toggle': props.toggle,
  'is-active': props.toggle && props.pressed,
}])
</script>

<template>
  <component
    :is="tag" :class="classes" :to="isLink ? to : undefined" :href="isLink ? href : undefined"
    :type="isLink ? undefined : type" :disabled="isLink ? undefined : disabled" :aria-pressed="toggle ? pressed : undefined"
  >
    <slot name="icon" /><slot /><RacingIcon v-if="arrow" name="chevron" :size="16" class="rc-btn__arrow" />
  </component>
</template>
