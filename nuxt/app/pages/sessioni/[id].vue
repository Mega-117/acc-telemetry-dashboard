<script setup lang="ts">
definePageMeta({
  layout: 'dashboard'
})

const route = useRoute()
const sessionId = computed(() => route.params.id as string)
// Get userId from query param for shared session viewing
const externalUserId = computed(() => route.query.userId as string | undefined)
// PIP-793: sessions imported from iRacing's .ibt files have their own detail (Telemetria only).
const isIracing = computed(() => sessionId.value.startsWith('iracing_'))
</script>

<template>
  <PagesIracingSessionDetailPage v-if="isIracing" :session-id="sessionId" @back="navigateTo('/sessioni')" />
  <PagesSessionDetailPage
    v-else
    :session-id="sessionId"
    :external-user-id="externalUserId"
    @back="navigateTo('/sessioni')"
    @go-to-track="(trackId: string) => navigateTo(`/piste/${trackId}?from=${sessionId}`)"
  />
</template>
