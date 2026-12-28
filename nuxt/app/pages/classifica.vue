<script setup lang="ts">
import { useHeaderBack } from '~/composables/useHeaderBack'
import { useGameContext } from '~/composables/useGameContext'
import { useI18n } from '~/i18n'
import AccRanking from '~/components/overview/AccRanking.vue'

definePageMeta({ layout: 'dashboard' })
const { consultedGame } = useGameContext()
const { t } = useI18n()
const route = useRoute()
const router = useRouter()
useHeaderBack(() => router.push('/panoramica'), () => t('nav.overview'))
</script>

<template>
  <LayoutPageContainer>
    <AccRanking v-if="consultedGame === 'acc'" :initial-category="String(route.query.category || 'GT3')" :initial-track="String(route.query.track || 'monza')" />
    <p v-else>{{ t('stats.accOnly') }}</p>
  </LayoutPageContainer>
</template>
