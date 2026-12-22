<script setup lang="ts">
// Window "Novità" (owner 22/12: draft approved). It waits for the introduction to decide: a new user sees that one
// instead, and never both together. Content of the second draft (22/12): the spotter's settings shown where they are,
// the voice orders as in the panel of the talk key, Box, AC EVO.
import { computed, onBeforeUnmount, watch } from 'vue'
import { Info } from '@lucide/vue'
import BoxTour from '~/components/news/BoxTour.vue'
import SpotterSettingsTour from '~/components/news/SpotterSettingsTour.vue'
import TalkKeyCard from '~/components/news/TalkKeyCard.vue'
import TrackReferencesTour from '~/components/news/TrackReferencesTour.vue'
import VoiceCommandIcons from '~/components/spotter/VoiceCommandIcons.vue'
import RcModal from '~/components/ui/RcModal.vue'
import { useAppNews } from '~/composables/useAppNews'
import { useOnboardingIntro } from '~/composables/useOnboardingIntro'
import { useI18n } from '~/i18n'
import { APP_NEWS_VERSION } from '~/services/news/appNews'
import { voicePanelRows } from '~/services/spotter/voicePanel'

const news = useAppNews()
const intro = useOnboardingIntro()
const { t, locale } = useI18n()
const orders = computed(() => (['driving', 'stopped'] as const).map(list => ({ list, rows: voicePanelRows(list, locale.value) })))

// the spotter's settings open on their guide the first time: the info button is there only after it (SpotterSettingsPanel)
const guideSeen = typeof window !== 'undefined' && window.localStorage.getItem('acc.spotter.voiceIntroSeen') === '1'

const free = () => intro.decided.value && !intro.visible.value
watch([intro.decided, intro.visible], () => {
  // first time in Racer Core: nothing is "new" for this user
  if (intro.visible.value && intro.firstTime.value) { news.markSeen(); news.drop() }
  else if (free()) void news.showIfNew(free)
}, { immediate: true })
onBeforeUnmount(news.drop)   // the account left: the next one starts from its own introduction
</script>

<template>
  <RcModal :open="news.visible.value && !intro.visible.value" :eyebrow="t('news.version', { version: APP_NEWS_VERSION })" :title="t('news.title')" :width="760" @close="news.close()">
    <div class="news" data-app-news>
      <section>
        <h3>{{ t('news.spotter.title') }}</h3>
        <SpotterSettingsTour />
      </section>
      <section>
        <h3>{{ t('news.voice.title') }}</h3>
        <TalkKeyCard />
        <p>{{ t('news.voice.lead') }}</p>
        <VoiceCommandIcons />
        <div class="orders">
          <div v-for="group in orders" :key="group.list">
            <h4>{{ t(`news.voice.${group.list}`) }}</h4>
            <ul>
              <li v-for="row in group.rows" :key="row.intent">
                <svg aria-hidden="true"><use :href="`#vp-${row.icon}`" /></svg>
                <span><component :is="part.bold ? 'b' : 'span'" v-for="(part, i) in row.parts" :key="i">{{ part.text }}</component></span>
              </li>
            </ul>
          </div>
        </div>
        <p v-if="guideSeen" class="note">{{ t('news.voice.try') }} <Info :size="14" aria-hidden="true" /> {{ t('news.voice.tryThen') }}</p>
        <p v-else class="note">{{ t('news.voice.tryFirst') }}</p>
      </section>
      <section>
        <h3>{{ t('news.refs.title') }}</h3>
        <TrackReferencesTour />
      </section>
      <section>
        <h3>{{ t('news.box.title') }}</h3>
        <BoxTour />
      </section>
      <section>
        <h3>{{ t('news.evo.title') }}</h3>
        <p>{{ t('news.evo.text') }}</p>
      </section>
    </div>
  </RcModal>
</template>

<style scoped lang="scss">
.news { display: grid; gap: 32px; font-size: 14px; line-height: 1.5; color: var(--rc-overlay-ink); }
p { margin: 0; }
/* owner 22/12: the section titles stand out - white, the font of the window's title, a line that opens the section */
h3 { display: flex; align-items: center; gap: 14px; margin: 0 0 14px; color: var(--rc-ink); font: italic 700 21px/1.2 'Racer Display', sans-serif; text-transform: uppercase; }
h3::after { content: ''; flex: 1; height: 1px; background: var(--rc-section-line); }
h4 { margin: 0 0 8px; color: var(--rc-ink); font-size: 13px; font-weight: 700; }
ul { margin: 0; padding: 0; list-style: none; }
.orders { display: grid; grid-template-columns: 1fr 1fr; gap: 12px; margin-top: 10px; }
.orders > div { padding: 12px; border: 1px solid var(--rc-field-edge); background: var(--rc-overlay-card); }
.orders ul { display: grid; gap: 2px; }
.orders li { display: flex; align-items: center; gap: 10px; min-height: 30px; padding: 0 8px; background: var(--rc-surface-1); color: var(--rc-overlay-ink); }
.orders li > span { white-space: pre-wrap; }
.orders b { color: var(--rc-ink); font-weight: 700; }
.orders svg { flex: 0 0 16px; width: 16px; height: 16px; opacity: .8; }
.note { margin-top: 8px; color: var(--rc-ink-eyebrow); font-size: 13px; }
.note svg { display: inline; vertical-align: -2px; }
@media (max-width: 640px) { .orders { grid-template-columns: 1fr; } }
</style>
