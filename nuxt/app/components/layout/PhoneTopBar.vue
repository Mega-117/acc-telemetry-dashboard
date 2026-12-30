<script setup lang="ts">
// PIP-823: the header of phones and tablets, one row: the RC symbol - or, in an inner page, the way back in its place,
// top left, where phones have it - then the game and the Pit Wall bell.
// Name, profile and reserved areas are in the Menu of the bar below (PhoneNav). A page with its own title shows it here.
import { ArrowLeft } from '@lucide/vue'
import { PRODUCT } from '../../../shared/productIdentity'
import PitwallConceptBell from '~/components/pitwall/concept/PitwallConceptBell.vue'

defineProps<{ backLabel?: string }>()
const emit = defineEmits<{ back: [] }>()
const brandBase = useRuntimeConfig().app.baseURL
const route = useRoute()
const pageTitle = computed(() => typeof route.meta?.navigationTitle === 'string' ? route.meta.navigationTitle : '')
</script>

<template>
  <header class="phone-top">
    <button v-if="backLabel" type="button" class="phone-top__back" @click="emit('back')"><ArrowLeft :size="22" aria-hidden="true" /><span>{{ backLabel }}</span></button>
    <strong v-if="pageTitle && !backLabel" class="phone-top__title">{{ pageTitle }}</strong>
    <NuxtLink v-else-if="!backLabel" to="/panoramica" class="phone-top__brand" :aria-label="PRODUCT.displayName"><img :src="`${brandBase}branding/racercore-horizontal-v1.svg`" alt=""></NuxtLink>
    <LayoutGameSelector class="phone-top__game" />
    <PitwallConceptBell />
  </header>
</template>

<style scoped lang="scss">
.phone-top {
  display: flex; align-items: center; gap: 8px; box-sizing: border-box; height: calc(52px + env(safe-area-inset-top, 0px));
  padding: env(safe-area-inset-top, 0px) calc(16px + env(safe-area-inset-right, 0px)) 0 calc(16px + env(safe-area-inset-left, 0px));
  border-bottom: 1px solid var(--rc-section-line); border-image: var(--rc-rule-x) 1;
}
.phone-top__back { display: flex; align-items: center; gap: 6px; min-width: 0; height: 44px; margin: 0 auto 0 -6px; padding: 0 6px 0 0; font: 500 14px/1.15 var(--rc-font-body); text-align: left; svg { flex-shrink: 0; } border: 0; background: none; color: var(--rc-ink); cursor: pointer; }
.phone-top__back:focus-visible, .phone-top__brand:focus-visible { outline: 2px solid var(--rc-ink); outline-offset: -2px; }
// Only the symbol of the horizontal logo (its first 222 of 760 units): one file, already loaded.
.phone-top__brand { flex: none; display: flex; align-items: center; min-height: 44px; margin-right: auto; overflow: hidden; width: 54px; img { display: block; width: 180px; max-width: none; height: auto; margin-left: -5px; } }
.phone-top__title { margin-right: auto; min-width: 0; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; font: italic 700 18px/1 'Racer Display', sans-serif; text-transform: uppercase; }
// The phone cannot see a game running on the PC: no "Nessun gioco collegato" line.
.phone-top :deep(.connection) { display: none; }
.phone-top :deep(.game-selector) { flex-shrink: 0; width: 124px; height: 44px; margin: 0; summary { height: 44px; padding-inline: 10px; gap: 6px; } .game-logo { width: 80px; } }
.phone-top :deep(.game-options) { position: fixed; top: calc(58px + env(safe-area-inset-top, 0px)); right: 12px; left: 12px; width: auto; max-width: 340px; margin-left: auto; max-height: calc(100dvh - 140px); overflow-y: auto; }
.phone-top :deep(.pwc-bell-wrap) { margin: 0; }
.phone-top :deep(.pwc-bell) { width: 44px; height: 44px; }
.phone-top.phone-top.phone-top :deep(.pwc-notices) { position: fixed; top: calc(58px + env(safe-area-inset-top, 0px)); right: 12px; left: auto; width: min(366px, calc(100vw - 24px)); max-height: calc(100dvh - 140px); overflow-y: auto; }
</style>
