<script setup lang="ts">
import { usePitwallApplicationMethod } from "~/composables/usePitwallApplicationMethod"
import PitwallApplicationPanel from "~/components/pitwall/PitwallApplicationPanel.vue"
const { method } = usePitwallApplicationMethod()
// La decisione da mandare alla macchina (PIP-369, PIP-360): tutto il Pit MFD
// tranne il limitatore, che e' il limite dei 50 km/h e non una scelta del
// muretto.
//
// Non ha stato proprio: legge e scrive il pit stop dello store, che nel vero
// e' `usePitwallController` - la stessa logica della vista Legacy, in un posto
// solo. `null` vuol dire **non toccare**, ed e' un terzo stato, non un "no":
// con una casella booleana non esisteva modo di spegnere una riparazione gia'
// attiva. Il preset parte da "Off" perche' quella riga riscrive carburante,
// gomme e pressioni in blocco.
import { computed } from "vue";
import PitwallTyreCondition from "~/components/pitwall/PitwallTyreCondition.vue";
// Il controllo a tre stati e' quello vero della Classica, non una copia: la
// distinzione fra "spegni" e "non toccare" e' logica di prodotto, e averla in
// due posti vorrebbe dire vederla divergere.
import PitwallToggleField from "~/components/pitwall/PitwallToggleField.vue";
import PitwallConceptOrder from "~/components/pitwall/concept/PitwallConceptOrder.vue";
import { usePitwallStore } from "~/composables/usePitwallStore";
import {
  PITWALL_CONCEPT_SOURCE_LABELS,
} from "~/utils/pitwallConcept";
import type { PitwallConceptSource } from "~/utils/pitwallConcept";
// Le stesse funzioni pure della vista Legacy: il tempo della sosta e le tre
// risposte di una casella non hanno una seconda formula qui.
import {
  PITWALL_WHEELS,
  clampFuel,
  formatStopDuration,
  formatToggle,
  stepFuel,
} from "~/utils/pitwallPresentation";
import { useI18n } from "~/i18n";

const { stop } = usePitwallStore();
const { t } = useI18n();

/**
 * Le due righe che "Sostituisci freni" apre: davanti e dietro, da 1 a 4.
 * Stanno in una lista sola perche' sono la stessa riga due volte.
 */
const BRAKE_ROWS = [
  { field: "brakeFront", which: "front", labelKey: "pitwallConcept.pitStop.brakeFront" },
  { field: "brakeRear", which: "rear", labelKey: "pitwallConcept.pitStop.brakeRear" },
] as const;

/**
 * Da dove viene ogni riga della colonna "In macchina".
 *
 * Non e' decorazione: ACC rilegge carburante, set, mescola e pressioni, e
 * basta. Tutto il resto lo sappiamo solo perche' l'abbiamo chiesto noi, e il
 * preset non lo sappiamo affatto. Le stesse quattro parole della Legacy.
 */
const observed = computed<PitwallConceptSource>(() => {
  if (!stop.hasCarSnapshot.value) return "unavailable";
  return stop.carFresh.value ? "live" : "stale";
});
const freshness = computed(() => (
  stop.carFresh.value
    ? t("pitwallConcept.pitStop.carLinked")
    : stop.presenceAgeSeconds.value == null
    ? t("pitwallConcept.pitStop.waitingCar")
    : t("pitwallConcept.pitStop.carAge", { seconds: stop.presenceAgeSeconds.value })
));

/**
 * Le due righe delle mescole esistono nel menu finche' la casella e' accesa,
 * e la casella resta accesa dopo un ordine: non e' una richiesta che si
 * consuma. Quindi si mostrano anche quando la richiesta e' tornata a "non
 * toccare", purche' l'ultimo ordine le avesse accese - altrimenti per
 * ritoccare una mescola bisognerebbe rimandare i freni ogni volta.
 */
const brakeRowsVisible = computed(() => (
  stop.brakes.value === true || (stop.brakes.value == null && last.value?.brakes === true)
));

const yesNo = (value: boolean | null | undefined) => formatToggle(value ?? null);
/** Le caselle che ACC non rilegge: in macchina c'e' cio' che abbiamo chiesto l'ultima volta. */
const last = computed(() => stop.lastOrder.value);
const stopTime = computed(() => formatStopDuration(stop.stopEstimate.value.seconds));

/**
 * Cio' che il PC del pilota ha **visto** sul Pit MFD dopo l'ultimo ordine.
 *
 * Per le righe che ACC non rilegge la colonna "In macchina" mostrava cio'
 * che avevamo chiesto; quando l'esito porta `via: 'screen'` c'e' di meglio,
 * il valore letto a schermo, e la pastiglia lo dice. Vale anche per una
 * casella che ACC ha trascinato insieme a un'altra: e' quella la verita'.
 *
 * La memoria degli ordini passati sta nello store (`seenOnScreen`); qui sopra
 * si aggiunge l'ordine in corso, i cui esiti arrivano campo per campo.
 */
const seenOnScreen = computed(() => {
  const seen = new Map<string, unknown>(Object.entries(stop.seenOnScreen.value));
  for (const entry of stop.fieldOutcomes.value) {
    if (entry.via === "screen" && entry.observed != null && (entry.outcome === "verified" || entry.outcome === null)) {
      seen.set(entry.field, entry.observed);
    }
  }
  return seen;
});
const seen = (field: string) => seenOnScreen.value.has(field);
const seenToggle = (field: string, fallback: boolean | null | undefined) => (
  seen(field) ? yesNo(seenOnScreen.value.get(field) as boolean) : yesNo(fallback)
);
const seenValue = (field: string, fallback: unknown) => (
  seen(field) ? String(seenOnScreen.value.get(field)) : (fallback ?? "—")
);
const sourceOf = (field: string): PitwallConceptSource => (seen(field) ? "screen" : "order");

/** L'ultimo pilota, per nome: quello visto a schermo se c'e', altrimenti quello chiesto. */
const carDriver = computed(() => {
  const id = seen("driverId") ? String(seenOnScreen.value.get("driverId")) : (last.value?.driverId ?? null);
  if (id == null) return "—";
  return stop.drivers.value.find(driver => driver.id === String(id))?.name ?? t("pitwallConcept.pitStop.driver", { id: String(id) });
});

function stepAll(direction: 1 | -1) {
  for (const wheel of PITWALL_WHEELS) stop.adjustPressure(wheel, direction);
}
</script>

<template>
  <section class="pwc-panel pwc-strategy">
    <header class="pwc-panel__head">
      <h2>{{ t('pitwallConcept.pitStop.title') }}</h2>
      <span
        class="pwc-fresh"
        :class="`is-${observed}`"
      >
        {{ freshness }}
      </span>
    </header>

    <PitwallApplicationPanel :port="stop.application" />
    <div v-if="method === 'standard'">
    <div class="pwc-pit-head">
      <b>{{ t('pitwallConcept.pitStop.field') }}</b><b>{{ t('pitwallConcept.pitStop.strategy') }}</b><b>{{ t('pitwallConcept.pitStop.inCar') }}</b>
    </div>

    <div class="pwc-pit-row">
      <span>{{ t('pitwallConcept.pitStop.preset') }}</span>
      <div class="pwc-step">
        <button
          type="button"
          :aria-label="t('pitwallConcept.pitStop.presetPrev')"
          @click="stop.stepPitStrategy(-1)"
        >
          −
        </button>
        <b>{{ stop.pitStrategy.value ?? "Off" }}</b>
        <button
          type="button"
          :aria-label="t('pitwallConcept.pitStop.presetNext')"
          @click="stop.stepPitStrategy(1)"
        >
          +
        </button>
      </div>
      <!-- ACC non pubblica il preset: "in macchina" e' quello visto a schermo
           dopo l'ultimo ordine, o l'ultima richiesta fatta. Mai un valore inventato. -->
      <span class="pwc-pit-car">
        <b>{{ seenValue("pitStrategy", last?.pitStrategy) }}</b>
        <em
          class="pwc-src"
          :class="`is-${sourceOf('pitStrategy')}`"
        >{{ PITWALL_CONCEPT_SOURCE_LABELS[sourceOf("pitStrategy")] }}</em>
      </span>
    </div>

    <div class="pwc-pit-row">
      <span>{{ t('pitwallConcept.pitStop.fuel') }}</span>
      <div class="pwc-step">
        <button
          type="button"
          :aria-label="t('pitwallConcept.pitStop.fuelLess')"
          @click="stop.fuelLiters.value = stepFuel(stop.fuelLiters.value, -1)"
        >
          −
        </button>
        <b>{{ stop.fuelLiters.value }} L</b>
        <button
          type="button"
          :aria-label="t('pitwallConcept.pitStop.fuelMore')"
          @click="stop.fuelLiters.value = stepFuel(stop.fuelLiters.value, 1)"
        >
          +
        </button>
      </div>
      <span class="pwc-pit-car">
        <b>{{ clampFuel(stop.car.value.fuelLiters) }} L</b>
        <em
          class="pwc-src"
          :class="`is-${observed}`"
        >{{ PITWALL_CONCEPT_SOURCE_LABELS[observed] }}</em>
      </span>
    </div>

    <div class="pwc-pit-row">
      <span>{{ t('pitwallConcept.pitStop.changeTyres') }}</span>
      <PitwallToggleField
        v-model="stop.changeTyres.value"
        :label="t('pitwallConcept.pitStop.changeTyres')"
        hide-label
      />
      <span class="pwc-pit-car">
        <b>{{ seenToggle("changeTyres", last?.changeTyres) }}</b>
        <em
          class="pwc-src"
          :class="`is-${sourceOf('changeTyres')}`"
        >{{ PITWALL_CONCEPT_SOURCE_LABELS[sourceOf("changeTyres")] }}</em>
      </span>
    </div>

    <div class="pwc-pit-row">
      <span>{{ t('pitwallConcept.pitStop.tyreSet') }}</span>
      <div class="pwc-step">
        <button
          type="button"
          :aria-label="t('pitwallConcept.pitStop.setPrev')"
          @click="stop.adjustTyreSet(-1)"
        >
          −
        </button>
        <b>{{ stop.tyreSet.value ?? '—' }}</b>
        <button
          type="button"
          :aria-label="t('pitwallConcept.pitStop.setNext')"
          @click="stop.adjustTyreSet(1)"
        >
          +
        </button>
      </div>
      <span class="pwc-pit-car">
        <PitwallTyreCondition :tyre-set="stop.car.value.tyreSet" :condition="stop.car.value.tyreSetCondition" :fresh="stop.carFresh.value" />
      </span>
    </div>
    <p v-if="stop.tyreSetNotice.value" class="pwc-tyreset-note">{{ stop.tyreSetNotice.value }}</p>

    <div class="pwc-pit-row">
      <span>{{ t('pitwallConcept.pitStop.compound') }}</span>
      <select
        :value="stop.compound.value"
        :aria-label="t('pitwallConcept.pitStop.compound')"
        @change="stop.setCompound(($event.target as HTMLSelectElement).value)"
      >
        <option value="dry">Dry</option>
        <option value="wet">Wet</option>
      </select>
      <span class="pwc-pit-car">
        <b>{{ stop.car.value.compound === "wet" ? "Wet" : "Dry" }}</b>
        <em
          class="pwc-src"
          :class="`is-${observed}`"
        >{{ PITWALL_CONCEPT_SOURCE_LABELS[observed] }}</em>
      </span>
    </div>

    <div class="pwc-pit-row">
      <span>{{ t('pitwallConcept.pitStop.pressures') }}</span>
      <div class="pwc-step">
        <button
          type="button"
          :aria-label="t('pitwallConcept.pitStop.allDown')"
          @click="stepAll(-1)"
        >
          −
        </button>
        <b>{{ t('pitwallConcept.pitStop.all') }}</b>
        <button
          type="button"
          :aria-label="t('pitwallConcept.pitStop.allUp')"
          @click="stepAll(1)"
        >
          +
        </button>
      </div>
      <b>—</b>
    </div>

    <div
      v-for="wheel in PITWALL_WHEELS"
      :key="wheel"
      class="pwc-pit-row is-sub"
    >
      <span>{{ wheel }}</span>
      <div class="pwc-step">
        <button
          type="button"
          :aria-label="t('pitwallConcept.pitStop.wheelDown', { wheel })"
          @click="stop.adjustPressure(wheel, -1)"
        >
          −
        </button>
        <b>{{ stop.pressures.value[wheel].toFixed(1) }}</b>
        <button
          type="button"
          :aria-label="t('pitwallConcept.pitStop.wheelUp', { wheel })"
          @click="stop.adjustPressure(wheel, 1)"
        >
          +
        </button>
      </div>
      <span class="pwc-pit-car">
        <b>{{ stop.car.value.pressures[wheel].toFixed(1) }}</b>
        <em
          class="pwc-src"
          :class="`is-${observed}`"
        >{{ PITWALL_CONCEPT_SOURCE_LABELS[observed] }}</em>
      </span>
    </div>

    <div class="pwc-pit-row">
      <span>{{ t('pitwallConcept.pitStop.brakes') }}</span>
      <PitwallToggleField
        v-model="stop.brakes.value"
        :label="t('pitwallConcept.pitStop.brakes')"
        hide-label
      />
      <span class="pwc-pit-car">
        <b>{{ seenToggle("brakes", last?.brakes) }}</b>
        <em
          class="pwc-src"
          :class="`is-${sourceOf('brakes')}`"
        >{{ PITWALL_CONCEPT_SOURCE_LABELS[sourceOf("brakes")] }}</em>
      </span>
    </div>

    <!-- Le due mescole dei freni compaiono solo con la sostituzione accesa:
         sono le righe che quella casella apre nel Pit MFD, e senza di lei nel
         menu non esistono. Mostrarle sempre inviterebbe a impostare una cosa
         che non si puo' mandare. -->
    <template v-if="brakeRowsVisible">
      <div
        v-for="brake in BRAKE_ROWS"
        :key="brake.field"
        class="pwc-pit-row is-sub"
      >
        <span>{{ t(brake.labelKey) }}</span>
        <div class="pwc-step">
          <button
            type="button"
            :aria-label="t('pitwallConcept.pitStop.compoundPrev', { brake: t(brake.labelKey) })"
            @click="stop.stepBrakeCompound(brake.which, -1)"
          >
            −
          </button>
          <b>{{ stop[brake.field].value ?? t('pitwallConcept.pitStop.dontTouch') }}</b>
          <button
            type="button"
            :aria-label="t('pitwallConcept.pitStop.compoundNext', { brake: t(brake.labelKey) })"
            @click="stop.stepBrakeCompound(brake.which, 1)"
          >
            +
          </button>
        </div>
        <span class="pwc-pit-car">
          <b>{{ seenValue(brake.field, last?.[brake.field]) }}</b>
          <em
            class="pwc-src"
            :class="`is-${sourceOf(brake.field)}`"
          >{{ PITWALL_CONCEPT_SOURCE_LABELS[sourceOf(brake.field)] }}</em>
        </span>
      </div>
    </template>

    <div class="pwc-pit-row">
      <span>{{ t('pitwallConcept.pitStop.nextDriver') }}</span>
      <select
        v-model="stop.driverId.value"
        :aria-label="t('pitwallConcept.pitStop.nextDriver')"
      >
        <option :value="null">{{ t('pitwallConcept.pitStop.noChange') }}</option>
        <option
          v-for="driver in stop.drivers.value"
          :key="driver.id"
          :value="driver.id"
        >
          {{ driver.name }}
        </option>
      </select>
      <span class="pwc-pit-car">
        <b>{{ carDriver }}</b>
        <em
          class="pwc-src"
          :class="`is-${sourceOf('driverId')}`"
        >{{ PITWALL_CONCEPT_SOURCE_LABELS[sourceOf("driverId")] }}</em>
      </span>
    </div>

    <p class="pwc-repair-note">{{ t('pitwallConcept.pitStop.suspensionNote') }}</p>
    <div class="pwc-pit-row is-group">
      <span>{{ t('pitwallConcept.pitStop.repairs') }}</span>
    </div>

    <div class="pwc-pit-row is-sub">
      <span>{{ t('pitwallConcept.pitStop.suspension') }}</span>
      <PitwallToggleField
        v-model="stop.repairSuspension.value"
        :label="t('pitwallConcept.pitStop.suspension')"
        hide-label
      />
      <span class="pwc-pit-car">
        <b>{{ seenToggle("repairSuspension", last?.repairSuspension) }}</b>
        <em
          class="pwc-src"
          :class="`is-${sourceOf('repairSuspension')}`"
        >{{ PITWALL_CONCEPT_SOURCE_LABELS[sourceOf("repairSuspension")] }}</em>
      </span>
    </div>

    <div class="pwc-pit-row is-sub">
      <span>{{ t('pitwallConcept.pitStop.bodywork') }}</span>
      <PitwallToggleField
        v-model="stop.repairBodywork.value"
        :label="t('pitwallConcept.pitStop.bodywork')"
        hide-label
      />
      <span class="pwc-pit-car">
        <b>{{ seenToggle("repairBodywork", last?.repairBodywork) }}</b>
        <em
          class="pwc-src"
          :class="`is-${sourceOf('repairBodywork')}`"
        >{{ PITWALL_CONCEPT_SOURCE_LABELS[sourceOf("repairBodywork")] }}</em>
      </span>
    </div>

    <div class="pwc-pit-row is-total">
      <span>{{ t('pitwallConcept.pitStop.stopTime') }}</span>
      <b>{{ stopTime }}</b>
      <span class="pwc-pit-car">
        <b>—</b>
        <em class="pwc-src is-calculated">{{ t('pitwallConcept.pitStop.calculated') }}</em>
      </span>
    </div>

    <PitwallConceptOrder
      :status="['acc-drive-7.8.1', 'mfd-v2', 'mfd-v3', 'mfd-v4'].includes(stop.application?.orderMethod.value ?? '') ? null : stop.orderStatus.value"
      :reason="['acc-drive-7.8.1', 'mfd-v2', 'mfd-v3', 'mfd-v4'].includes(stop.application?.orderMethod.value ?? '') ? null : stop.orderReason.value"
      :outcomes="stop.fieldOutcomes.value"
      :blocked="stop.blockedReason.value"
      @send="stop.sendToCar()"
    />
    </div>
  </section>
</template>

<style lang="scss">
@use "@/assets/scss/variables" as *;

/* Righe e intestazione condividono le stesse tre colonne: i valori restano
   incolonnati sotto Campo / Strategia / In macchina. */
.pwc-pit-head,
.pwc-pit-row {
  display: grid;
  grid-template-columns: minmax(0, 1fr) 180px 150px;
  align-items: center;
  gap: 16px;
  min-height: 42px;
  padding: 0 20px;
  border-top: 1px solid rgba(255, 255, 255, 0.07); border-image: var(--rc-rule-x-soft) 1;
  font-size: 14px;
}
.pwc-pit-head {
  min-height: 32px;
  color: $text-secondary;
  font-size: 10px;
  letter-spacing: 0.06em;
  text-transform: uppercase;
}
.pwc-pit-head > b:last-child { text-align: right; }
.pwc-pit-row.is-sub { min-height: 38px; }
.pwc-pit-row.is-sub > span { padding-left: 20px; color: $text-secondary; }
/* "Riparazioni" e' solo il cappello delle due righe sotto: stessa griglia, ma
   letto come intestazione e non come campo da impostare. */
.pwc-repair-note { margin: 0; padding: 10px 20px; color: $text-secondary; font-size: 12px; }
.pwc-pit-row.is-group {
  min-height: 30px;
  color: $text-secondary;
  font-size: 10px;
  letter-spacing: 0.06em;
  text-transform: uppercase;
}
/* Il tempo non si imposta: si legge. Chiude la tabella come nel MFD, ma resta
   incolonnato con i controlli sopra invece di partire dal bordo sinistro. */
.pwc-pit-row.is-total > b {
  text-align: center;
  font-variant-numeric: tabular-nums;
}
.pwc-pit-row > b:last-child {
  text-align: right;
  color: $text-secondary;
  white-space: nowrap;
  font-variant-numeric: tabular-nums;
}
.pwc-pit-row select,
.pwc-pit-row label {
  display: flex;
  align-items: center;
  gap: 8px;
  width: 100%;
  height: 32px;
  padding: 0 10px;
  border: 1px solid var(--pwc-line);
  border-radius: 0;
  background: #0b1119;
  color: var(--rc-ink);
}

.pwc-step {
  display: grid;
  grid-template-columns: 36px minmax(0, 1fr) 36px;
  height: 32px;
  border: 1px solid var(--pwc-line);
  border-radius: 0;
  overflow: hidden;
}
.pwc-step button { border: 0; background: rgba(255, 255, 255, 0.05); color: var(--rc-ink); cursor: pointer; }
.pwc-step button:hover { background: rgba(255, 107, 0, 0.16); }
.pwc-step b {
  display: grid;
  place-items: center;
  border-inline: 1px solid rgba(255, 255, 255, 0.07); border-image: var(--rc-rule-y-soft) 1;
  font-variant-numeric: tabular-nums;
}

/* La colonna "In macchina" porta il valore e da dove viene. Senza la seconda
   riga, un dato dedotto dall'ultimo ordine si legge come se fosse letto
   adesso, che e' la bugia che questa colonna esiste per non dire. */
.pwc-pit-car {
  display: grid;
  justify-items: end;
  gap: 2px;
  text-align: right;
}
.pwc-pit-car > b {
  color: $text-secondary;
  white-space: nowrap;
  font-variant-numeric: tabular-nums;
}
.pwc-src {
  padding: 1px 6px;
  border: 1px solid var(--pwc-line);
  border-radius: 0;
  color: $text-muted;
  font-size: 9px;
  font-style: normal;
  font-weight: 700;
  letter-spacing: 0.06em;
  white-space: nowrap;
}
.pwc-src.is-live { border-color: rgba(74, 222, 128, 0.4); color: #4ade80; }
.pwc-src.is-stale { border-color: rgba(245, 158, 11, 0.45); color: #f59e0b; }
.pwc-src.is-order { border-color: rgba(96, 165, 250, 0.4); color: #60a5fa; }
/* Riletto a schermo dal PC del pilota: verde come LIVE, perche' e' cio' che c'e'. */
.pwc-src.is-screen { border-color: rgba(45, 212, 191, 0.5); color: #2dd4bf; }

/* La freschezza si legge in cima, con lo stesso colore delle righe. */
.pwc-fresh {
  padding: 2px 8px;
  border: 1px solid var(--pwc-line);
  border-radius: 0;
  color: $text-secondary;
  font-size: 12px;
}
.pwc-fresh.is-live { border-color: rgba(74, 222, 128, 0.4); color: #4ade80; }
.pwc-fresh.is-stale { border-color: rgba(245, 158, 11, 0.45); color: #f59e0b; }

@media (max-width: 760px) {
  .pwc-pit-head,
  .pwc-pit-row {
    grid-template-columns: minmax(0, 1fr) 132px 92px;
    gap: 10px;
    padding: 0 14px;
  }
}
.pwc-tyreset-note { margin: 4px 0 10px; font-size: 12px; color: #e7ba68; }
.pwc-recipient { display: flex; align-items: center; gap: 12px; flex-wrap: wrap; }
.pwc-recipient select { max-width: 100%; padding: 8px 12px; color: inherit; background: #17202b; border: 1px solid #526070; border-radius: 0; }
.pwc-strategy { container: strategy / inline-size; min-width: 0; }
@container strategy (max-width: 610px) {
  .pwc-pit-head, .pwc-pit-row {
    grid-template-columns: minmax(138px,1.3fr) minmax(0,1fr);
    gap: 6px 12px; padding: 10px;
    > * { min-width: 0; }
  }
  .pwc-pit-row > :first-child, .pwc-pit-row.is-sub > span:first-child {
    grid-column: 1 / -1; padding: 0; white-space: normal; text-align: left; font-size: 14px;
  }
  .pwc-pit-head > :first-child { display: none; }
  .pwc-pit-head { font-size: 11px; }
  .pwc-pit-row .pwc-pit-car, .pwc-pit-row .pwc-pit-car > * {
    max-width: 100%; padding-inline: 0; overflow-wrap: anywhere; white-space: normal;
  }
  .pwc-src { font-size: 11px; }
  .pwc-repair-note { font-size: 14px; padding-inline: 10px; }
}
@media (max-width: 1024px), (pointer: coarse) {
  .pwc-strategy .pwc-pit-row :is(.pwc-step, select, label, .pwc-toggle, .pwc-switch) { min-height: 46px; }
  .pwc-step { grid-template-columns: 42px minmax(0,1fr) 42px; }
  .pwc-pit-row select { font-size: 16px; }
}
</style>
