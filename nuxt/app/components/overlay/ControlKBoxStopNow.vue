<script setup lang="ts">
// PIP-791 (owner 12/12): "Sosta ora" in the Box panel during the race, when Box proposes no stop. One press asks Box to
// decide the stop now (tyres, fuel, repair - as for any stop); its proposal then takes this place with the usual chain
// (confirm, "sosta pronta", "box, box"). Until it comes the button waits with a spinner; never pressed twice.
import { onBeforeUnmount, ref } from 'vue'
import { Flag, LoaderCircle } from '@lucide/vue'
import { useI18n } from '~/i18n'

// Decision 12 (owner 17/12): with nothing mandatory left, fuel to the end and no damage to repair the button stays in its
// place, greyed, with the reason under it (never hidden: the panel does not jump).
const props = defineProps<{ request?: () => Promise<{ ok: boolean, code?: string } | undefined>, notNeeded?: boolean }>()
const { t } = useI18n()
const sent = ref(false)
const STOP_NOW_WAIT_MS = 25_000          // main waits 20 s for Box's stop (runtime/stopNowAutoApply.js)
const failed = ref(false)
let alive = true
onBeforeUnmount(() => { alive = false })

async function press() {
  if (sent.value || !props.request || props.notNeeded) return
  sent.value = true
  failed.value = false
  const r = await props.request().catch(() => undefined)
  if (!alive) return
  // (Opus review: "not needed" refused by main just before the panel greys the button is not a failure)
  if (!r?.ok) { sent.value = false; failed.value = r?.code !== 'not-needed'; return }
  // (Astra review) an order Box gave up on (no stop within its wait, pit lane) never leaves the button spinning
  setTimeout(() => { if (alive) sent.value = false }, STOP_NOW_WAIT_MS)
}
</script>

<template>
  <div class="box__stop-now">
    <button type="button" class="box__primary" :disabled="sent || !request || notNeeded" :aria-busy="sent ? 'true' : undefined"
            data-overlay-wheel-action="engineer-stop-now" @click="press">
      <LoaderCircle v-if="sent" :size="15" class="box__spin" aria-hidden="true" /><Flag v-else :size="15" aria-hidden="true" />
      {{ sent ? t('box.stopNowCalculating') : t('box.stopNow') }}
    </button>
    <!-- one fixed line under the button (owner 06/12: panels never jump) -->
    <p class="box__message" role="status">{{ notNeeded && !sent ? t('box.stopNowNotNeeded') : failed ? t('box.stopNowFailed') : '\u00a0' }}</p>
  </div>
</template>

<!-- (owner 12/12: the panel's styles are scoped - the button takes them from the same sheet) -->
<style scoped src="./ControlKEngineerPanel.css"></style>
