<script setup lang="ts">
// PIP-809 (21/12): the tick box of the pilot UI, as in the registration consent and the profile (PIP-698): native
// box 16 px in the brand red, text 13 px beside it, the whole row clickable. Native input: keyboard and screen
// readers work as the browser does.
withDefaults(defineProps<{ disabled?: boolean, required?: boolean }>(), { disabled: false, required: false })
const model = defineModel<boolean>({ default: false })
</script>

<template>
  <label :class="['rc-check', { 'rc-check--disabled': disabled }]">
    <input v-model="model" type="checkbox" :disabled="disabled" :required="required"><span><slot /></span>
  </label>
</template>

<style scoped>
.rc-check { display: flex; align-items: flex-start; gap: 10px; color: var(--rc-ink-check); font-size: 13px; line-height: 1.4; cursor: pointer; }
.rc-check input { flex: none; width: 16px; height: 16px; margin: 1px 0 0; accent-color: var(--rc-red); cursor: pointer; }
.rc-check :deep(a) { color: var(--rc-ink); text-decoration: underline; text-underline-offset: 2px; }
.rc-check--disabled { opacity: .4; cursor: default; }
.rc-check--disabled input { cursor: default; }
</style>
