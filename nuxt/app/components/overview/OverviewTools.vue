<script setup lang="ts">
import DashboardLinks from '~/components/layout/DashboardLinks.vue'
import RaceGuide from '~/components/overview/RaceGuide.vue'

defineProps<{ showGuide: boolean }>()
</script>

<template>
  <div class="overview-tools">
    <RaceGuide v-if="showGuide" />
    <DashboardLinks />
  </div>
</template>

<style scoped lang="scss">
@use '@/assets/scss/phone';

@media (min-width: 1051px) {
  .overview-tools:has(.race-guide) { display: none; }
}
.overview-tools {
  display: flex;
  align-items: flex-start;
  flex-wrap: wrap;
  margin-bottom: 12px;
  border-block: 1px solid var(--rc-section-line); border-image: var(--rc-rule-x) 1;
  .race-guide { flex: 1 1 330px; }
  .dashboard-links { margin-left: auto; }
}
@media (max-width: 640px) {
  .overview-tools .dashboard-links { width: 100%; }
  .race-guide + .dashboard-links { border-top: 1px solid var(--rc-section-line); border-image: var(--rc-rule-x) 1; }
}
@include phone.touch {
  .overview-tools { margin: 4px 0; }
}
</style>
