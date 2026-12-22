<script setup lang="ts">
// Window "Novità" (owner 22/12: draft approved). It waits for the introduction to decide: a new user sees that one
// instead, and never both together.
import { onBeforeUnmount, watch } from 'vue'
import RcModal from '~/components/ui/RcModal.vue'
import { useAppNews } from '~/composables/useAppNews'
import { useOnboardingIntro } from '~/composables/useOnboardingIntro'
import { useI18n } from '~/i18n'
import { APP_NEWS, APP_NEWS_VERSION } from '~/services/news/appNews'

const news = useAppNews()
const intro = useOnboardingIntro()
const { t } = useI18n()

const free = () => intro.decided.value && !intro.visible.value
watch([intro.decided, intro.visible], () => {
  // first time in Racer Core: nothing is "new" for this user
  if (intro.visible.value && intro.firstTime.value) { news.markSeen(); news.drop() }
  else if (free()) void news.showIfNew(free)
}, { immediate: true })
onBeforeUnmount(news.drop)   // the account left: the next one starts from its own introduction
</script>

<template>
  <RcModal :open="news.visible.value && !intro.visible.value" :eyebrow="t('news.version', { version: APP_NEWS_VERSION })" :title="t('news.title')" @close="news.close()">
    <div class="news" data-app-news>
      <p>{{ t('news.intro') }}</p>
      <section v-for="group in APP_NEWS" :key="group.title">
        <h3>{{ t(group.title) }}</h3>
        <ul>
          <li v-for="item in group.items" :key="item.lead"><strong>{{ t(item.lead) }}</strong><template v-if="item.text">{{ ' ' }}{{ t(item.text) }}</template></li>
        </ul>
      </section>
    </div>
  </RcModal>
</template>

<style scoped lang="scss">
.news { display: grid; gap: 20px; font-size: 14px; line-height: 1.5; color: var(--rc-ink-soft, #ddd); }
p { margin: 0; }
h3 { margin: 0 0 8px; color: var(--rc-ink-eyebrow); font-size: 11px; font-weight: 500; letter-spacing: 1.5px; text-transform: uppercase; }
ul { display: grid; gap: 8px; margin: 0; padding: 0; list-style: none; }
li { padding-left: 14px; border-left: 2px solid var(--racing-race); }
strong { color: var(--rc-ink); font-weight: 700; }
</style>
