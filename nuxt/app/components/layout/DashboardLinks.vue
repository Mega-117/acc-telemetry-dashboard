<script setup lang="ts">
import { nextTick, ref } from 'vue'
import DiscordIcon from '~/components/ui/DiscordIcon.vue'
import { MonitorPlay, User } from '@lucide/vue'
import { useI18n } from '~/i18n'
import { DISCORD_INVITE_URL } from '~/utils/communityLinks'

defineProps<{ onProfile?: boolean }>()
const { t } = useI18n()
const tutorialOpen = ref(false)
const trigger = ref<HTMLButtonElement>()
async function closeTutorial() {
  tutorialOpen.value = false
  await nextTick()
  trigger.value?.focus({ preventScroll: true })
}
</script>

<template>
  <div class="dashboard-links">
    <button ref="trigger" type="button" aria-haspopup="dialog" @click="tutorialOpen = true">
      <MonitorPlay :size="18" aria-hidden="true" />{{ t('userMenu.tutorial') }}
    </button>
    <a :href="DISCORD_INVITE_URL" target="_blank" rel="noopener noreferrer">
      <DiscordIcon />
      {{ t('userMenu.discord') }}
    </a>
    <NuxtLink v-if="!onProfile" to="/profilo"><User :size="17" aria-hidden="true" />{{ t('userMenu.profile') }}</NuxtLink>
    <TutorialDialog v-if="tutorialOpen" @close="closeTutorial" />
  </div>
</template>

<style scoped lang="scss">
.dashboard-links { display: flex; align-items: center; }
button, a {
  display: flex; align-items: center; justify-content: center; gap: 7px; min-height: 46px; flex: 1;
  background: transparent; border: 0; padding: 0 16px; cursor: pointer; color: var(--rc-ink);
  text-decoration: none; font: italic 700 14px/1.2 var(--rc-font-display); text-transform: uppercase;
  &:hover, &:focus-visible { background: var(--rc-surface-1); box-shadow: inset 0 -2px var(--rc-red); }
  &:focus-visible { outline: 2px solid currentColor; outline-offset: -2px; }
}
@media (max-width: 800px) { button, a { padding-inline: 3px; font-size: 13px; gap: 5px; } }
@media (max-width: 360px) { button, a { font-size: 12px; } }
</style>
