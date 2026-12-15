<script setup lang="ts">
import { computed } from 'vue'
import type { ActiveRacePlan } from '~/services/overlay/tyreEngineerViewModel'
import { useI18n } from '~/i18n'

const props = defineProps<{ plan: ActiveRacePlan }>()
const { t } = useI18n()
const duration = computed(() => {
  const { elapsed, left } = props.plan
  return elapsed !== null && left !== null && elapsed >= 0 && left >= 0 ? (elapsed + left) / 60 : 0
})
const pct = (minute: number) => Math.min(100, Math.max(0, minute / duration.value * 100)) + '%'
const limits = computed(() => props.plan.window && props.plan.window[1] <= duration.value + 0.1 ? props.plan.window : null)
</script>

<template>
  <div class="plan">
    <div v-if="duration" class="box__track-row">
      <span class="box__edge">0</span>
      <div class="box__track" role="img" :aria-label="t('box.stopsAt', { list: plan.stops.join(', ') })">
        <i class="box__line" />
        <template v-if="limits">
          <i class="box__window" :style="{ left: pct(limits[0]), right: pct(duration - limits[1]) }" />
          <span v-for="m in limits" :key="m" class="boundary" :style="{ left: pct(m) }">{{ Math.round(m) }}′</span>
          <em v-if="(limits[1] - limits[0]) / duration > 0.42" class="boundary" :style="{left: pct((limits[0] + limits[1]) / 2)}">PIT WINDOW</em>
        </template>
        <i v-for="(m, i) of plan.stops" :key="i" class="box__tick" :class="{ 'box__tick--picked': i === plan.nextIndex }" :style="{ left: pct(m) }" />
        <span class="box__now" :style="{ left: pct((plan.elapsed ?? 0) / 60) }" />
      </div>
      <span class="box__edge">{{ Math.round(duration) }} min</span>
    </div>
    <div class="box__chips">
      <span v-for="(m, i) of plan.stops" :key="i" class="box__chip" :class="{on: i === plan.nextIndex}">
        <span><small>Pit</small> {{ i + 1 }} · {{ m }} min</span>
      </span>
    </div>
  </div>
</template>

<style scoped src="./ControlKEngineerPanel.css"></style>
<style scoped>
.box__track-row { margin: 11px 0 27px; }
.boundary { position:absolute; top:-17px; transform:translateX(-50%); color:var(--box-ok); white-space:nowrap; font-size:11px; font-weight:700; }
.box__now { position:absolute; top:34px; transform:translateX(-50%); width:10px; height:10px; border:2px solid white; box-sizing:border-box; background:var(--box-red); border-radius:50%; z-index:2; }
.box__now::before { content:''; position:absolute; bottom:8px; height:17px; width:1px; background:white; left:50%; }
.box__chips { grid-template-columns:repeat(auto-fit,minmax(102px,1fr)); }
.box__chip { display:flex; align-items:center; justify-content:center; height:39px; text-transform:none; }
</style>
