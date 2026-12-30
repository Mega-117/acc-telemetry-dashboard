<script setup lang="ts">
// One moment of Box's panel with made-up numbers (services/news/boxTour.ts), drawn with the panel's own styles and words:
// the window "Novità" and the film of Ctrl+K (PIP-817) show the same one.
import { ArrowLeft, Check, Fuel, LoaderCircle, Wrench, X } from '@lucide/vue'
import MiniControlK from '~/components/news/MiniControlK.vue'
import { usePublicPath } from '~/composables/usePublicPath'
import { useI18n } from '~/i18n'
import { STOP_MINUTE, type BoxTourFrame } from '~/services/news/boxTour'

defineProps<{ frame: BoxTourFrame }>()
const { t } = useI18n()
const { getPublicPath } = usePublicPath()
const RACE_MIN = 30, WINDOW = [5, 27] as const
const pct = (minute: number) => `${minute / RACE_MIN * 100}%`
</script>

<template>
  <Transition name="view" mode="out-in">
    <div v-if="frame.view === 'main'" key="main" class="home"><img :src="getPublicPath('/branding/auth/racercore-rc.svg')" alt=""><MiniControlK :sel="frame.sel ?? -1" /></div>

    <section v-else-if="frame.view === 'plan'" key="plan" class="box">
      <header class="top"><i><ArrowLeft :size="16" /></i>Box<strong class="box__set">{{ t('box.planAccepted') }}</strong></header>
      <div>
        <div class="box__track-row plan"><span class="box__edge">0</span>
          <div class="box__track"><i class="box__line" /><i class="box__window" :style="{ left: pct(WINDOW[0]), right: pct(RACE_MIN - WINDOW[1]) }" /><em>PIT WINDOW</em>
            <i class="box__tick" :style="{ left: pct(STOP_MINUTE) }" /><span class="now" :style="{ left: pct(frame.minute ?? 0) }" /></div>
          <span class="box__edge">{{ RACE_MIN }} min</span></div>
        <div class="box__chips"><span class="box__chip on one"><span><small>Pit</small> 1 · {{ STOP_MINUTE }} min</span></span></div>
      </div>
    </section>

    <section v-else :key="frame.view === 'grid' ? 'grid' : 'stop'" class="box">
      <h4 class="box__popup-title">{{ frame.view === 'grid' ? t('box.gridPopupTitle') : t('box.popupTitle') }}<small v-if="frame.view !== 'grid'">{{ t('box.reason.mandatory') }}</small></h4>
      <div class="box__block">
        <div v-if="frame.busy" class="box__veil"><LoaderCircle :size="40" class="box__spin" /><span>{{ frame.view === 'grid' ? t('box.settingSetup') : t('box.settingStop') }}</span></div>
        <template v-if="frame.view === 'grid'">
          <dl class="box__facts">
            <div class="box__row"><dt class="box__label">{{ t('box.tyres') }}</dt><dd class="box__tyres"><span class="box__value">{{ t('box.dry') }}</span><span class="box__psi">26,0&ensp;26,4&emsp;25,5&ensp;25,9</span></dd></div>
            <div class="box__row"><dt class="box__label">{{ t('box.fuel') }}</dt><dd class="box__halves"><span class="box__value">47 L</span></dd></div>
          </dl>
          <div>
            <div class="box__soste-head"><span class="box__label">{{ t('box.stops') }}</span></div>
            <div class="box__track-row"><span class="box__edge">0</span>
              <div class="box__track"><i class="box__line" /><i class="box__window" :style="{ left: pct(WINDOW[0]), right: pct(RACE_MIN - WINDOW[1]) }" /><i class="box__tick" :style="{ left: pct(STOP_MINUTE) }" /></div>
              <span class="box__edge">{{ RACE_MIN }} min</span></div>
            <div class="box__chips"><span class="box__chip on one"><span><small>Pit</small> 1 · {{ STOP_MINUTE }} min</span></span></div>
          </div>
          <span class="box__primary" :class="{ 'box__primary--done': frame.done, sel: frame.sel === 0 }"><Check :size="15" />{{ frame.done ? t('box.setDone') : t('box.set') }}</span>
        </template>
        <template v-else>
          <div class="box__tiles">
            <div class="box__tile on"><b><svg class="box__tyre" viewBox="0 0 24 24"><circle cx="12" cy="12" r="9.5" stroke-width="3" /><circle cx="12" cy="12" r="4" stroke-width="1.8" /></svg>{{ t('box.tyres') }}</b><Check :size="16" class="box__yes" /><span>{{ t('box.dry') }}</span></div>
            <div class="box__tile on"><b><Fuel :size="14" />{{ t('box.fuel') }}</b><Check :size="16" class="box__yes" /><span>+23 L</span></div>
            <div class="box__tile"><b><Wrench :size="14" />{{ t('box.repair') }}</b><X :size="14" class="box__no" /><span>{{ t('box.no') }}</span></div>
          </div>
          <p v-if="frame.view === 'stopSet'" class="box__set final"><Check :size="16" />{{ t('box.stopSet') }}</p>
          <div v-else class="box__answer"><span class="box__primary" :class="{ sel: frame.sel === 0 }"><Check :size="15" />{{ t('box.apply') }}</span><span class="box__secondary"><X :size="15" />{{ t('box.decline') }}</span></div>
        </template>
      </div>
    </section>
  </Transition>
</template>

<style scoped src="../overlay/ControlKEngineerPanel.css"></style>
<style scoped>
.home { display: flex; align-items: center; gap: 8px; }
.home img { width: 44px; }
.home > div { flex: 1; min-width: 0; }
.top { display: flex; align-items: center; gap: 8px; padding-bottom: 8px; border-bottom: 1px solid var(--rc-surface-3); border-image: var(--rc-rule-x-soft) 1; color: var(--rc-ink); font-weight: 600; }
.top i { display: grid; place-items: center; width: 28px; height: 28px; border: 1px solid var(--rc-field-edge); }
.top .box__set { margin-left: auto; }
.plan { margin: 18px 0 30px; }
.plan em { position: absolute; top: -17px; left: 53%; transform: translateX(-50%); color: var(--rc-success); font-size: 11px; font-style: normal; font-weight: 700; }
.now { position: absolute; top: 34px; width: 10px; height: 10px; box-sizing: border-box; border: 2px solid var(--rc-ink); border-radius: 50%; background: var(--rc-red); transform: translateX(-50%); transition: left 800ms linear; }
.now::before { content: ''; position: absolute; bottom: 8px; left: 50%; width: 1px; height: 17px; background: var(--rc-ink); }
.one { display: grid; place-items: center; grid-template-columns: 1fr; }
.final { height: 34px; justify-content: center; }
.sel { box-shadow: 0 0 0 3px var(--rc-wheel); }
.view-enter-active { transition: opacity 180ms ease, transform 180ms ease; }
.view-leave-active { transition: opacity 90ms ease; }
.view-enter-from { opacity: 0; transform: translateX(12px); }
.view-leave-to { opacity: 0; }
@media (prefers-reduced-motion: reduce) { .view-enter-active, .view-leave-active, .now { transition: none; } }
</style>
