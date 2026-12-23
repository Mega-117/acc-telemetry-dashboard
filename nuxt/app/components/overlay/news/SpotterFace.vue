<script setup lang="ts">
// PIP-817: the face of the voice the driver chose, with the green ring that says "the spotter is speaking".
import { computed } from 'vue'
import { voiceEntry, type VoiceId } from '~/config/voiceCatalog'
import { useSpotterVoiceSettings } from '~/composables/useSpotterVoiceSettings'

const props = withDefaults(defineProps<{ size?: number, voice?: VoiceId }>(), { size: 58, voice: undefined })
const { selectedVoice } = useSpotterVoiceSettings()
const image = computed(() => voiceEntry(props.voice ?? selectedVoice.value).image)
</script>

<template>
  <span class="face" :style="{ width: `${size}px`, height: `${size}px`, flexBasis: `${size}px` }" aria-hidden="true">
    <span><UiResponsiveImage :src="image" alt="" sizes="256px" loading="eager" /></span>
  </span>
</template>

<style scoped>
.face { position: relative; flex-shrink: 0; flex-grow: 0; border: 2px solid var(--rc-success); border-radius: 50%; box-shadow: 0 0 0 3px var(--rc-overlay-shadow), 0 0 0 5px color-mix(in srgb, var(--rc-success) 45%, transparent); }
/* the pictures are wide, with the face on the right: this is the face alone */
.face > span { position: absolute; inset: 0; overflow: hidden; border-radius: 50%; background: var(--rc-field); }
.face :deep(img) { display: block; width: 100%; height: 100%; object-fit: cover; object-position: 92% 0; transform: scale(1.5); transform-origin: 45% 28%; }
</style>
