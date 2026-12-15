<script setup lang="ts">
defineProps<{ label: string; themed?: boolean }>()
</script>

<template>
  <div
    class="scroll-area"
    :class="{ 'scroll-area--themed': themed }"
    data-page-scroll
    role="region"
    :aria-label="label"
    tabindex="0"
  >
    <slot></slot>
  </div>
</template>

<style scoped lang="scss">
@use '@/assets/scss/mixins' as mixins;
.scroll-area { scrollbar-width: thin; scrollbar-gutter: stable; }
.scroll-area.scroll-area--themed {
    @include mixins.custom-scrollbar;
    @supports selector(::-webkit-scrollbar) {
      scrollbar-width:auto;
      // scrollbar-activity paints the WebKit thumb itself. A non-auto
      // standard color would also replace the 6px geometry in Chromium.
      scrollbar-color:auto !important;
      &::-webkit-scrollbar-button {display:none;width:0;height:0}
    }
}
</style>
