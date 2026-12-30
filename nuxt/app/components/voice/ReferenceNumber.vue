<script setup lang="ts">
import { computed, onMounted, ref } from 'vue'

const props = defineProps<{ number: number }>()
const ready = ref(false)
onMounted(async () => {
  if (!document.fonts) return
  await document.fonts.ready
  ready.value = true
})
// Align the ink, not the advance width. The same geometry is used in the map and editor.
const offset = computed(() => {
  const ctx = ready.value && document.createElement('canvas').getContext('2d')
  if (!ctx) return { x: 0, y: 5 }
  ctx.font = '700 15px var(--font-primary)'
  ctx.textAlign = 'center'
  const m = ctx.measureText(String(props.number))
  return { x: (m.actualBoundingBoxLeft - m.actualBoundingBoxRight) / 2,
    y: (m.actualBoundingBoxAscent - m.actualBoundingBoxDescent) / 2 }
})
</script>
<template>
  <text :x="offset.x" :y="offset.y" text-anchor="middle" fill="currentColor"
    style="font:700 15px var(--font-primary);pointer-events:none">{{ number }}</text>
</template>
