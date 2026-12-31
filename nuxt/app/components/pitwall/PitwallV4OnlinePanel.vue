<script setup lang="ts">
import { computed, onMounted, onBeforeUnmount, ref, watch } from 'vue'
import type { usePitwallRoom } from '~/composables/usePitwallRoom'
import { canUseDevTools } from '~/utils/devToolsAccess'
import { boundPitwallStrategy, boundPitwallTyreCondition, describePitwallOrderStatus } from '~/services/pitwall/pitwallLink'
import { usePitwallApplicationMethod } from '~/composables/usePitwallApplicationMethod'
import { useI18n } from '~/i18n'
const { t } = useI18n()
const props = defineProps<{ port?: ReturnType<typeof usePitwallRoom> }>()
// Same short names as the form (texts 09/11), for "Impostata in parte: Set, FL".
const V4_FIELD_LABEL: Record<string, string> = {
  fuelLiters: 'Benzina', changeTyres: 'Cambia gomme', compound: 'Mescola', tyreSet: 'Set', FL: 'FL', FR: 'FR', RL: 'RL', RR: 'RR',
  brakes: 'Freni', brakeFront: 'Pastiglia ant.', brakeRear: 'Pastiglia post.', repairSuspension: 'Sospensioni',
  repairBodywork: 'Carrozzeria', driverId: 'Pilota', pitStrategy: 'Preset', newTyreMarker: 'Gomme nuove',
}
// Public assets share Nuxt's deployment base, including static hosted builds.
const formUrl = `${useRuntimeConfig().app.baseURL}mfd-v4-online.html`
const { v4Drafts } = usePitwallApplicationMethod()
const draftKey = computed(() => JSON.stringify([props.port?.selectedRoomId?.value, props.port?.selectedTargetUid?.value]))
const v4Draft = computed({
  get: () => v4Drafts.value[draftKey.value] ?? null,
  set: value => { v4Drafts.value[draftKey.value] = value },
})
const frame = ref<HTMLIFrameElement | null>(null)
const frameReady = ref(false)
const frameHeight = ref(1040)
type LocalIdentity = { ok: boolean, key?: string, reason?: string, drivers?: Array<{ driverIndex: number, firstName: string, lastName: string }> }
const identity = ref<LocalIdentity | null>(null)
const selectedIdentity = ref<number | null>(null)
const localApi = typeof window === 'undefined' ? null : (window as unknown as { electronAPI?: { pitwallV4Identity?: (request: unknown) => Promise<LocalIdentity> } }).electronAPI
async function associate(save = false) {
  if (busy.value || !localApi?.pitwallV4Identity) return
  try { identity.value = await localApi.pitwallV4Identity(save
    ? { action: 'associate', key: identity.value?.key, driverIndex: selectedIdentity.value }
    : { action: 'status' }) }
  catch { identity.value = { ok: false, reason: t('pitwall.v4.identityUnavailable') } }
}
const development = ref(false)
const recipientLabel = computed(() => props.port?.availableTargets?.value.find(target => target.uid === props.port?.selectedTargetUid?.value)?.nickname || '')
// PIP-515: ask at send time whenever the recipient is not unambiguous.
const recipientChoiceNeeded = computed(() => {
  const targets = props.port?.availableTargets?.value ?? []
  return targets.length > 1 || (targets.length > 0 && !recipientLabel.value)
})
const error = ref('')
const busy = computed(() => props.port?.sending.value || ['pending', 'applying'].includes(props.port?.orderStatus.value ?? ''))
const car = computed(() => boundPitwallStrategy(props.port?.carSnapshot.value?.strategy, ''))
// PIP-516: the driver state explains a blocked button (menus, offline, order in flight).
const receive = computed(() => props.port?.driverReceive?.value ?? null)
const reason = computed(() => !props.port?.canSend.value
  ? (receive.value && receive.value.state !== 'ready' ? receive.value.label : null)
    || props.port?.sendReadiness.value.reason || t('pitwall.v4.selectRoom')
  : !car.value?.applicationMethods?.includes('mfd-v4') ? t('pitwall.v4.noV4')
    : !car.value.mfdV4?.ready ? car.value.mfdV4?.reason || t('pitwall.v4.v4Unavailable') : null)
const outcome = computed(() => props.port?.orderMethod.value === 'mfd-v4'
  ? [props.port.orderDiary?.value, props.port.orderReason.value, ...Object.entries(props.port.orderFields.value).map(([key, value]) => `${key}: ${JSON.stringify(value)}`)].filter(Boolean).join('\n') : '')
const result = computed(() => {
  if (error.value) return { label: t('pitwall.v4.notSent'), reason: error.value, problem: true }
  const port = props.port
  if (port?.orderMethod.value !== 'mfd-v4' || !port.orderStatus.value) return null
  const status = describePitwallOrderStatus(port.orderStatus.value)
  const detail = port.orderReason.value
  // Use the completed order, never the editable draft. Keep the raw reason in outcome/console.
  const preset = (port.orderFields.value.pitStrategy as { requested?: unknown } | undefined)?.requested
  const presetOnly = Object.keys(port.orderFields.value).length === 1
    && typeof preset === 'number' && Number.isInteger(preset) && preset >= 1 && preset <= 30
  // PIP-761: a preset-only order sends nothing else. Never "all fields verified";
  // a selection that did not advance is "not confirmed", not proof of absence.
  if (presetOnly && port.orderStatus.value === 'applied') {
    return { ...status, label: detail?.includes('già selezionato') ? t('pitwall.v4.presetAlreadySelected', { preset }) : t('pitwall.v4.presetSelected', { preset }),
      reason: t('pitwall.v4.presetNothingElse') }
  }
  if (presetOnly && ['partial', 'failed', 'rejected'].includes(port.orderStatus.value)
    && (detail?.includes('Preset richiesto non disponibile: selezione ferma o limite raggiunto.')
      || detail?.includes('Preset non applicato: selezione non avanzata entro il tempo previsto.')
      || detail?.includes('non confermato: la selezione non è avanzata'))) {
    return { ...status, label: t('pitwall.v4.presetNotApplied', { preset }),
      reason: t('pitwall.v4.presetReason') }
  }
  // Texts 09/11: a partial result names the fields that did not match.
  if (port.orderStatus.value === 'partial') {
    const off = Object.entries(port.orderFields.value)
      .filter(([, value]) => (value as { outcome?: unknown } | null)?.outcome !== 'verified')
      .map(([key]) => V4_FIELD_LABEL[key] ?? key)
    if (off.length) return { ...status, label: t('pitwall.v4.partialFields', { fields: off.join(', ') }), reason: detail }
  }
  return { ...status, reason: detail }
})
function publish() {
  if (!frameReady.value) return
  // The room and draft contain nested Vue proxies, which postMessage cannot clone.
  // This boundary carries JSON data only, like the remote strategy contract.
  const snapshot = { channel: 'mfd-v4-online', type: 'snapshot', value: {
    development: development.value, recipientLabel: recipientLabel.value, ready: !reason.value, reason: error.value || reason.value, busy: !!busy.value,
    contextId: car.value?.mfdV4?.contextId, strategy: car.value,
    crew: props.port?.carSnapshot.value?.crew || [], draft: v4Draft.value, outcome: outcome.value, result: result.value,
    verification: props.port?.orderMethod.value === 'mfd-v4' ? {
      orderId: props.port.orderId?.value, contextId: props.port.orderContextId?.value,
      fields: props.port.orderFields.value,
      tyreSetCondition: boundPitwallTyreCondition(props.port.orderTyreSetCondition?.value),
    } : null,
  } }
  frame.value?.contentWindow?.postMessage(JSON.parse(JSON.stringify(snapshot)), '*')
}
async function message(event: MessageEvent) {
  if (!frame.value?.contentWindow || event.source !== frame.value.contentWindow || event.data?.channel !== 'mfd-v4-online') return
  if (event.data.type === 'layout-height') {
    const height = event.data.value
    if (typeof height === 'number' && Number.isFinite(height) && height >= 100 && height <= 10000) {
      frameHeight.value = Math.ceil(height)
    }
    return
  }
  if (event.data.type === 'ready') { frameReady.value = true; publish(); return }
  if (event.data.type === 'draft' && !busy.value) {
    if (event.data.value && JSON.stringify(event.data.value).length < 4000) v4Draft.value = event.data.value
    return
  }
  if (event.data.type !== 'submit' || busy.value || reason.value || !props.port) return
  error.value = ''
  try {
    const plan = event.data.value
    if (!plan || typeof plan !== 'object' || JSON.stringify(plan).length > 4000 || plan.contextId !== car.value?.mfdV4?.contextId) throw new Error(t('pitwall.v4.contextChanged'))
    const sent = await props.port.sendPlan({ method: 'mfd-v4', mfdV4: plan })
    if (!sent) error.value = props.port.lastError.value || props.port.orderReason.value || t('pitwall.v4.sendFailed')
  } catch (cause) { error.value = cause instanceof Error ? cause.message : t('pitwall.v4.sendFailed') }
  finally { publish() }
}
watch(draftKey, () => { frameReady.value = false; frameHeight.value = 1040; error.value = '' }, { flush: 'sync' })
watch([development, recipientLabel, car, busy, reason, outcome, result, () => props.port?.carSnapshot.value?.crew], publish, { deep: true })
onMounted(() => { development.value = canUseDevTools(); window.addEventListener('message', message) })
onBeforeUnmount(() => window.removeEventListener('message', message))
</script>
<template>
  <div class="v4-online">
    <p v-if="error || (!frameReady && reason)" role="status">{{ error || reason }}</p>
    <label v-if="port?.availableTargets && recipientChoiceNeeded" class="v4-target v4-target--choice">
      <span>{{ t('pitwall.v4.chooseRecipient') }}</span>
      <select :value="port.selectedTargetUid.value ?? ''" :disabled="busy" :aria-label="t('pitwall.v4.recipient')"
        @change="port.selectTarget(($event.target as HTMLSelectElement).value || null)">
        <option value="">{{ t('pitwall.v4.selectDriver') }}</option>
        <option v-for="target in port.availableTargets.value" :key="target.uid" :value="target.uid">{{ target.nickname }}</option>
      </select>
    </label>
    <p v-else class="v4-recipient"><span>{{ t('pitwall.v4.sendTo') }} <strong>{{ recipientLabel || t('pitwall.v4.noDriver') }}</strong><template v-if="recipientLabel && receive?.state === 'ready'"> · {{ t('pitwall.v4.readyShort') }}</template></span></p>
    <p v-if="receive && receive.state !== 'ready'" class="v4-receive" :class="`v4-receive--${receive.state}`" role="status">{{ receive.label }}</p>
    <details v-if="development" class="v4-tools">
      <summary>Strumenti di sviluppo</summary>
      <label v-if="port?.availableTargets" class="v4-target">
        Destinatario strategia
        <select :value="port.selectedTargetUid.value ?? ''" :disabled="busy"
          @change="port.selectTarget(($event.target as HTMLSelectElement).value || null)">
          <option value="">Seleziona un pilota</option>
          <option v-for="target in port.availableTargets.value" :key="target.uid" :value="target.uid">{{ target.nickname }}</option>
          <option v-if="port.selectedTargetUid.value && !port.availableTargets.value.some(target => target.uid === port?.selectedTargetUid.value)" :value="port.selectedTargetUid.value" disabled>Pilota non disponibile</option>
        </select>
      </label>
    <details v-if="localApi?.pitwallV4Identity">
      <summary>Identità sul PC del pilota</summary>
      <p>Solo se il nome locale di ACC è ambiguo, indica a quale pilota appartiene questo PC.</p>
      <button type="button" :disabled="busy" @click="associate()">Leggi equipaggio locale</button>
      <p role="status">{{ identity?.reason }}</p>
      <template v-if="identity?.drivers?.length">
        <select v-model="selectedIdentity" aria-label="Pilota di questo PC" :disabled="busy">
          <option :value="null">Scegli il tuo pilota</option>
          <option v-for="driver in identity.drivers" :key="driver.driverIndex" :value="driver.driverIndex">{{ driver.firstName }} {{ driver.lastName }}</option>
        </select>
        <button type="button" :disabled="busy || selectedIdentity === null" @click="associate(true)">Conferma associazione locale</button>
      </template>
    </details>
    </details>
    <iframe :key="draftKey" ref="frame" :title="t('pitwall.v4.frameTitle')" :src="formUrl" sandbox="allow-scripts" class="v4-frame" :style="{ height: `${frameHeight}px` }" />
  </div>
</template>
<style scoped>
.v4-frame { display: block; width: 100%; border: 0; background: transparent; color-scheme: dark; }
.v4-online > details { margin: 12px 0; font-size: 12px; }
.v4-online > p:not(.v4-recipient) { color: #ff6178; font-size: 12px; }

.v4-recipient { display: flex; flex-wrap: wrap; gap: 8px; margin: 0 16px 12px; color: #a9a9b2; font-size: 12px; }
.v4-recipient strong { color: #e8e8eb; font-weight: 600; }
.v4-tools { margin: 0 16px 12px !important; color: #a9a9b2; }
.v4-tools summary { cursor: pointer; }
.v4-target { display: flex; flex-wrap: wrap; gap: 12px; align-items: center; margin: 12px 0; }
.v4-target select { padding: 8px 12px; color: #e8e8eb; background: #101014; border: 1px solid var(--rc-field-edge); }
.v4-target--choice { margin: 0 16px 12px; color: #ffc400; font-size: 12px; }
.v4-online > p.v4-receive { margin: -4px 16px 12px; color: #e0b84a; font-size: 12px; }
.v4-online > p.v4-receive--ready { color: #42cda5; }
.v4-online > p.v4-receive--applying { color: #8fb8ff; }
.v4-target select { max-width: 100%; min-width: 0; border-radius: 0; }
@media (max-width: 700px) {
  .v4-target select { font-size: 16px; min-height: 44px; }
  .v4-recipient, .v4-tools { overflow-wrap: anywhere; }
}
</style>
