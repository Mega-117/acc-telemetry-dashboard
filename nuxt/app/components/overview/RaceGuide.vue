<script setup lang="ts">
import { ChevronDown, Headset } from '@lucide/vue'
import { useI18n } from '~/i18n'

const { t } = useI18n()
// Same capability required by the settings page. A narrow desktop is still a desktop.
const bridge = typeof window !== 'undefined'
  ? (window as Window & { electronAPI?: { localIdentityRole?: string, controlsGetState?: unknown } }).electronAPI
  : undefined
const hasControls = bridge?.localIdentityRole === 'primary' && !!bridge.controlsGetState
</script>

<template>
  <details class="race-guide">
    <summary>
      <Headset :size="19" aria-hidden="true" />
      <strong>{{ t('overview.guide.title') }}</strong>
      <span>{{ t('overview.guide.intro') }}</span>
      <kbd v-if="hasControls">Ctrl+K</kbd>
      <span v-else class="guide-platform">PC · Ctrl+K</span>
      <ChevronDown class="guide-chevron" :size="18" aria-hidden="true" />
    </summary>
    <div class="guide-steps">
      <section>
        <h2>{{ t('overview.guide.before') }}</h2>
        <p>{{ t('overview.guide.voice') }}</p>
        <NuxtLink to="/spotter">{{ t('overview.guide.spotter') }}</NuxtLink>
      </section>
      <section>
        <h2>{{ t('overview.guide.during') }}</h2>
        <p>{{ t(hasControls ? 'overview.guide.desktop' : 'overview.guide.web') }}</p>
        <NuxtLink v-if="hasControls" to="/impostazioni">{{ t('overview.guide.controls') }}</NuxtLink>
      </section>
      <section>
        <h2>{{ t('overview.guide.after') }}</h2>
        <p>{{ t('overview.guide.analyse') }}</p>
        <NuxtLink to="/sessioni">{{ t('overview.guide.sessions') }}</NuxtLink>
      </section>
    </div>
  </details>
</template>

<style scoped lang="scss">
.race-guide {
  min-width: 0;
  color: var(--rc-ink);
  font: 500 14px/1.5 var(--rc-font-body);
  background: transparent;
}
summary {
  display: flex;
  align-items: center;
  min-height: 46px;
  padding: 0 14px;
  gap: 12px;
  cursor: pointer;
  list-style: none;
  &::-webkit-details-marker { display: none; }
  &:hover { background: var(--rc-surface-1); }
  span:not(.guide-platform) { color: var(--rc-ink-eyebrow); }
  svg { flex: none; }
}
summary:focus-visible, a:focus-visible { outline: 2px solid currentColor; outline-offset: -2px; }
strong, h2 { margin: 0; font: italic 700 16px/1.25 var(--rc-font-display); text-transform: uppercase; }
.guide-platform { margin-left: auto; font-size: 13px; white-space: nowrap; color: var(--rc-ink-label); }
kbd { margin-left: auto; padding: 2px 8px; border: 1px solid var(--rc-section-line); font: 600 13px/1.5 var(--rc-font-body); }
details[open] .guide-chevron { transform: rotate(180deg); }
.guide-steps {
  display: grid;
  grid-template-columns: repeat(3, minmax(0, 1fr));
  border-top: 1px solid var(--rc-section-line); border-image: var(--rc-rule-x) 1;
}
section { display: flex; flex-direction: column; padding: 16px 18px 8px; }
section + section { border-left: 1px solid var(--rc-section-line); border-image: var(--rc-rule-y) 1; }
p { margin: 6px 0 8px; color: var(--rc-ink-eyebrow); }
a { display: flex; align-items: center; min-height: 44px; margin-top: auto; align-self: flex-start; color: inherit; text-decoration: underline; text-decoration-color: var(--rc-red); text-underline-offset: 5px; }
a:hover { text-decoration-color: currentColor; }
@media (max-width: 1100px) {
  summary { padding-inline: 8px; gap: 8px; }
  summary span:not(.guide-platform) { display: none; }
  .guide-steps { grid-template-columns: 1fr; }
  section + section { border-left: 0; border-top: 1px solid var(--rc-section-line); border-image: var(--rc-rule-x) 1; }
}
@media (max-width: 360px) {
  summary { padding-inline: 0; gap: 5px; }
  strong { font-size: 14px; }
  .guide-platform { font-size: 11px; }
}
</style>
