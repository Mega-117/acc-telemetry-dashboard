<script setup lang="ts">
// PIP-791 (owner 12/12): "Sosta ora" in the Box panel during the race, when Box proposes no stop. One press asks Box to
// decide the stop now (tyres, fuel, repair - as for any stop); its proposal then takes this place with the usual chain
// (confirm, "sosta pronta", "box, box"). Until it comes the button waits with a spinner; never pressed twice.
import { onBeforeUnmount, ref } from 'vue'
import { Flag, LoaderCircle } from '@lucide/vue'
import { useI18n } from '~/i18n'

// Decision 12 (owner 17/12): with nothing mandatory left, fuel to the end and no damage to repair the button stays in its
// place, greyed, with the reason under it (never hidden: the panel does not jump).
const props = defineProps<{ request?: () => Promise<{ ok: boolean } | undefined>, notNeeded?: boolean }>()
const { t } = useI18n()
const sent = ref(false)
const failed = ref(false)
let alive = true
onBeforeUnmount(() => { alive = false })

async function press() {
  if (sent.value || !props.request || props.notNeeded) return
  sent.value = true
  failed.value = false
  const r = await props.request().catch(() => undefined)
  if (!alive) return
  if (!r?.ok) { sent.value = false; failed.value = true }
}
</script>

<template>
  <div class="box__stop-now">
    <button type="button" class="box__primary" :disabled="sent || !request || notNeeded" :aria-busy="sent ? 'true' : undefined"
            data-overlay-wheel-action="engineer-stop-now" @click="press">
      <LoaderCircle v-if="sent" :size="15" class="box__spin" aria-hidden="true" /><Flag v-else :size="15" aria-hidden="true" />
      {{ sent ? t('box.stopNowCalculating') : t('box.stopNow') }}
    </button>
    <p v-if="notNeeded && !sent" class="box__message" role="status">{{ t('box.stopNowNotNeeded') }}</p>
    <p v-else-if="failed" class="box__message" role="status">{{ t('box.stopNowFailed') }}</p>
  </div>
</template>

<!-- (owner 12/12: the panel's styles are scoped - the button takes them from the same sheet) -->
<style scoped src="./ControlKEngineerPanel.css"></style>
