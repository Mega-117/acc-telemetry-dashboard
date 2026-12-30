<script setup lang="ts">
// ============================================
// TabsBar - Navigation tabs
// ============================================

const props = defineProps<{
  activeTab: 'panoramica' | 'sessioni' | 'piste' | 'spotter' | 'area-pilota'
}>()

const emit = defineEmits<{
  navigate: [tab: string]
}>()

const tabs = [
  { id: 'panoramica', label: 'PANORAMICA' },
  { id: 'sessioni', label: 'SESSIONI' },
  { id: 'piste', label: 'PISTE' },
  { id: 'spotter', label: 'SPOTTER' }
]
</script>

<template>
  <nav class="tabsbar">
    <div class="tabsbar__inner">
      <button
        v-for="tab in tabs"
        :key="tab.id"
        class="tab"
        :class="{ 'tab--active': activeTab === tab.id, 'tab--section-start': tab.id === 'spotter' }"
        @click="emit('navigate', tab.id)"
      >
        {{ tab.label }}
      </button>
    </div>
  </nav>
</template>

<style lang="scss" scoped>
@use '@/assets/scss/variables' as *;

.tabsbar {
  background: rgba(255, 255, 255, 0.01);
  border-bottom: 1px solid rgba(255, 255, 255, 0.06); border-image: var(--rc-rule-x-soft) 1;
}

.tabsbar__inner {
  display: flex;
  gap: 8px;
  align-items: center;
  max-width: var(--app-content-max-width);
  margin: 0 auto;
  padding: 0 24px;
}

.tab {
  position: relative;
  padding: 16px 24px;
  background: none;
  border: none;
  color: rgba(255, 255, 255, 0.5);
  font-family: $font-primary;
  font-size: 13px;
  font-weight: 600;
  letter-spacing: 1px;
  cursor: pointer;
  transition: all 0.2s ease;

  &:hover {
    color: rgba(255, 255, 255, 0.8);
  }

  &--section-start {
    margin-left: 12px;

    &::before {
      content: '';
      position: absolute;
      top: 50%;
      left: -10px;
      width: 1px;
      height: 20px;
      background: rgba(255, 255, 255, 0.16);
      transform: translateY(-50%);
    }
  }

  &--active {
    color: var(--rc-ink);

    &::after {
      content: '';
      position: absolute;
      bottom: 0;
      left: 0;
      right: 0;
      height: 2px;
      background: linear-gradient(90deg, $racing-red, $racing-orange);
    }
  }
}
</style>

