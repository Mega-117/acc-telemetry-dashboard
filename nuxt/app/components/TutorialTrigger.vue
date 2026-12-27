<script setup lang="ts">
import { nextTick, ref } from 'vue'
import type { TutorialVideo } from '~/services/tutorial/tutorialVideos'

defineOptions({ inheritAttrs: false })
defineProps<{ initialVideo?: TutorialVideo['key'] }>()
const open = ref(false)
const trigger = ref<HTMLButtonElement>()
async function close() {
  open.value = false
  await nextTick()
  trigger.value?.focus({ preventScroll: true })
}
</script>

<template>
  <button ref="trigger" v-bind="$attrs" type="button" aria-haspopup="dialog" @click="open = true">
    <slot />
  </button>
  <TutorialDialog v-if="open" :initial-video="initialVideo" @close="close" />
</template>
