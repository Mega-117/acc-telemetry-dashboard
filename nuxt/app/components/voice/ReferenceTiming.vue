<script setup lang="ts">
import { computed, ref } from 'vue'
import { ChevronDown, Check } from '@lucide/vue'
const props = defineProps<{ seconds: number }>()
const emit = defineEmits<{ change: [seconds: number] }>()
const expanded = ref(false)
const open = ref(false)
const picker = ref<HTMLButtonElement>()
const label = computed(() => props.seconds
  ? Math.abs(props.seconds).toLocaleString('it-IT') + (props.seconds < 0 ? ' s prima' : ' s dopo') : 'Sul punto')
function choose(value: number) {
  emit('change', value)
  open.value = false
  picker.value?.focus()
}
function blur(event: FocusEvent) {
  if (!(event.currentTarget as HTMLElement).contains(event.relatedTarget as Node | null)) open.value = false
}
</script>
<template>
  <div class="when" :class="{ expanded, open }" @focusout="blur" @keydown.esc.stop="open = false; picker?.focus()">
    <button class="summary" type="button" :aria-expanded="expanded" @click="expanded = !expanded; open = false">
      Anticipo e ritardo <span :class="{ custom: seconds }">{{ label }}</span><ChevronDown :size="18" />
    </button>
    <div class="drawer" :inert="!expanded">
      <button ref="picker" class="pick" :aria-expanded="open" type="button" @click="open = !open">{{ label }} <ChevronDown :size="16" /></button>
      <div class="options" :inert="!open" role="group" aria-label="Anticipo o ritardo in secondi">
        <button type="button" :aria-pressed="seconds === 0" @click="choose(0)">Sul punto <Check v-if="!seconds" :size="15" /></button>
        <div v-for="direction in [-1, 1]" :key="direction">
          <strong>{{ direction < 0 ? 'Prima' : 'Dopo' }}</strong>
          <button v-for="n in 10" :key="n" type="button" :aria-pressed="seconds === direction*n/2"
            :aria-label="(n/2).toLocaleString('it-IT') + (direction < 0 ? ' s prima' : ' s dopo')" @click="choose(direction*n/2)">
            {{ (n/2).toLocaleString('it-IT') }} s <Check v-if="seconds === direction*n/2" :size="14" />
          </button>
        </div>
      </div>
    </div>
  </div>
</template>
<style scoped>
.when {border-top:1px solid #ffffff20;position:relative}
.when button {display:flex;align-items:center;justify-content:space-between;color:#fff;background:none;width:100%;border:0;font:inherit;cursor:pointer;padding:0 12px;height:29px}
.when button:hover,.when button[aria-pressed=true] {background:#ffffff18}
.when button[aria-pressed=true] {box-shadow:inset 3px 0 #ff0024}
.when .summary {height:44px;gap:12px;padding:0;font-weight:600}
.summary span {margin-left:auto;color:#ccc;font-weight:400}
.summary .custom {color:#ffd400}
.drawer {height:0;opacity:0;transform:translateY(-9px);transition:height .3s ease,opacity .2s,transform .3s;position:relative}
.expanded .drawer {height:48px;opacity:1;transform:none}
.when .pick {background:#09090b;border:1px solid #ffffff45;height:40px}
svg {transition:transform .28s}
.expanded .summary svg,.open .pick svg {transform:rotate(180deg)}
.options {pointer-events:none;position:absolute;bottom:calc(100% + 4px);left:0;right:0;background:#131317f2;backdrop-filter:blur(8px);border:1px solid #444;padding:6px;display:grid;grid-template-columns:1fr 1fr;gap:4px;box-shadow:0 6px 25px #0009;max-height:55vh;overflow:auto;opacity:0;transform:translateY(8px);visibility:hidden;transition:opacity .2s,transform .2s,visibility .2s}
.open .options {pointer-events:auto;visibility:visible;opacity:1;transform:none}
.options>button {grid-column:1/-1}
.options strong {color:#ccc;display:block;padding:6px 12px;border-top:1px solid #ffffff26}
@media(prefers-reduced-motion:reduce){.when *{transition:none!important}}
</style>
