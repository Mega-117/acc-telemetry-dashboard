<script setup lang="ts">
import { computed, ref } from 'vue'
import { useCarLogo } from '~/composables/useCarLogo'
import { formatCarName } from '~/utils/telemetryFormat'

const props = defineProps<{ car: string }>()
const carLogo = useCarLogo()
const name = computed(() => formatCarName(props.car) || props.car)
const src = computed(() => carLogo(name.value)?.src)
const failed = ref<string>()
</script>

<template>
  <span class="track-car" :title="name">
    <img v-if="src && failed !== src" :key="src" :src="src" alt="" width="18" height="18" @error="failed = src">
    <span class="sr-only">{{ name }}</span>
    <span v-if="!src || failed === src" aria-hidden="true">–</span>
  </span>
</template>

<style scoped>
.track-car { display: flex; align-items: center; justify-content: center; min-width: 0; overflow-wrap: anywhere; color: var(--rc-ink-muted); font: 500 12px/1.35 var(--rc-font-body); }
.track-car img { width: 18px; height: 20px; object-fit: contain; flex: none; }
</style>
