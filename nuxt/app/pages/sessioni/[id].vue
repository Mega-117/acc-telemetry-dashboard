<script setup lang="ts">
import { defineAsyncComponent } from 'vue'
import { localSimulatorForSession } from '~/simulators/registry'
import { LOCAL_DETAIL_PAGES } from '~/simulators/detailPages'

definePageMeta({
  layout: 'dashboard'
})

const route = useRoute()
const sessionId = computed(() => route.params.id as string)
// Get userId from query param for shared session viewing
const externalUserId = computed(() => route.query.userId as string | undefined)
// PIP-793/794: a session of a local game (read from this PC) opens its game's own detail page, chosen by the simulator
// registry; the app's cloud sessions (ACC, EVO) keep the standard page.
const localDetail = computed(() => {
  const game = localSimulatorForSession(sessionId.value)
  const loader = game ? LOCAL_DETAIL_PAGES[game.id] : undefined
  return loader ? defineAsyncComponent(loader) : null
})
const localGameId = computed(() => localSimulatorForSession(sessionId.value)?.id)
</script>

<template>
  <component :is="localDetail" v-if="localDetail" :session-id="sessionId" :game-id="localGameId" @back="navigateTo('/sessioni')" />
  <PagesSessionDetailPage
    v-else
    :key="sessionId"
    :session-id="sessionId"
    :external-user-id="externalUserId"
    @back="navigateTo('/sessioni')"
    @go-to-track="(trackId: string) => navigateTo(`/piste/${trackId}?from=${sessionId}`)"
  />
</template>
