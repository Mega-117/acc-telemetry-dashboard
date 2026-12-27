<script setup lang="ts">
import TutorialTrigger from '~/components/TutorialTrigger.vue'
import DiscordIcon from '~/components/ui/DiscordIcon.vue'
import { MonitorPlay } from '@lucide/vue'
import { useI18n } from '~/i18n'
import { DISCORD_INVITE_URL } from '~/utils/communityLinks'

const { t } = useI18n()
</script>

<template>
  <div class="dashboard-links">
    <TutorialTrigger>
      <MonitorPlay :size="18" aria-hidden="true" />{{ t('userMenu.tutorial') }}
    </TutorialTrigger>
    <a :href="DISCORD_INVITE_URL" target="_blank" rel="noopener noreferrer">
      <DiscordIcon />
      {{ t('userMenu.discord') }}
    </a>
  </div>
</template>

<style scoped lang="scss">
.dashboard-links { display: flex; align-items: center; }
.dashboard-links :deep(button), .dashboard-links a {
  display: flex; align-items: center; justify-content: center; gap: 7px; min-height: 46px; flex: 1;
  background: transparent; border: 0; padding: 0 16px; cursor: pointer; color: var(--rc-ink);
  text-decoration: none; font: italic 700 14px/1.2 var(--rc-font-display); text-transform: uppercase;
  &:hover, &:focus-visible { background: var(--rc-surface-1); box-shadow: inset 0 -2px var(--rc-red); }
  &:focus-visible { outline: 2px solid currentColor; outline-offset: -2px; }
}
@media (max-width: 800px) { .dashboard-links :deep(button), .dashboard-links a { padding-inline: 3px; font-size: 13px; gap: 5px; } }
@media (max-width: 360px) { .dashboard-links :deep(button), .dashboard-links a { font-size: 12px; } }
</style>
