<script setup lang="ts">
// Stanze accessibili: lo store fornisce una riga per stanza, senza duplicarla
// per ciascun amico presente. La home presenta dati e inoltra solo l'ingresso.
import { computed, ref } from "vue";
import PitwallConceptMore from "~/components/pitwall/concept/PitwallConceptMore.vue";
import {
  PITWALL_CONCEPT_LIST_LIMITS,
  describePitwallConceptWall,
  pitwallConceptAmInvited,
  pitwallConceptInitialsById,
  pitwallConceptNicknameById,
  splitPitwallConceptList,
} from "~/utils/pitwallConcept";
import type { PitwallConceptPerson, PitwallConceptRace } from "~/utils/pitwallConcept";
import { useI18n } from "~/i18n";

const props = defineProps<{
  races: PitwallConceptRace[];
  people: PitwallConceptPerson[];
  meId: string | null;
}>();
defineEmits<{ enter: [race: PitwallConceptRace] }>();

const { t } = useI18n();
const expanded = ref(false);
const me = computed(() => props.meId ?? "");

const invited = (race: PitwallConceptRace) => race.membershipModel !== "social" && pitwallConceptAmInvited(race, me.value);

/** Prima quelli in cui sei gia' dentro, poi gli inviti, in fondo le chiuse. */
const ordered = computed(() => [...props.races].sort((left, right) => {
  const weight = (race: PitwallConceptRace) => {
    if (race.closed) return 2;
    return invited(race) ? 1 : 0;
  };
  return weight(left) - weight(right);
}));

const split = computed(() => splitPitwallConceptList(
  ordered.value,
  expanded.value ? ordered.value.length : PITWALL_CONCEPT_LIST_LIMITS.races,
));

const nick = (id: string) => pitwallConceptNicknameById(id, props.people);
const initials = (id: string) => pitwallConceptInitialsById(id, props.people);

/** Dove sta guidando: pista e vettura, quando le sappiamo. */
function whereLabel(race: PitwallConceptRace): string {
  const number = race.carNumber ? `#${race.carNumber}` : "";
  return [race.track, race.carModel === race.label ? "" : race.carModel, number].filter(Boolean).join(" · ");
}

/**
 * Chi altro sta al muretto con te. Il pilota e' la riga stessa, quindi non si
 * conta: prima finiva fra gli assistenti e sembrava che si assistesse da solo.
 */
function wallLabel(race: PitwallConceptRace): string {
  const others = race.members
    .filter(member => member.role !== "invited")
    .map(member => member.personId);
  return describePitwallConceptWall(others, undefined, props.people);
}
</script>

<template>
  <div>
    <article
      v-for="race in split.visible"
      :key="race.id"
      class="pwc-race"
      :class="{
        'is-invited': invited(race),
        'is-closed': race.closed,
      }"
    >
      <div class="pwc-race__who">
        <span class="pwc-avatar">{{ initials(race.hostId) }}</span>
        <span class="pwc-race__copy">
          <strong>{{ race.label || nick(race.hostId) }}</strong>
          <small v-if="whereLabel(race)">{{ whereLabel(race) }}</small>
          <small v-if="invited(race) && !race.closed" class="pwc-invitation">{{ t('pitwallConcept.races.invite') }}</small>
        </span>
      </div>

      <span
        v-if="wallLabel(race)"
        class="pwc-role pwc-race__wall"
      >
        <small>{{ t('pitwallConcept.races.participants') }}</small>
        <b>{{ wallLabel(race) }}</b>
      </span>

      <span
        v-if="race.closed"
        class="pwc-chip is-waiting"
      >{{ t('pitwallConcept.races.closed') }}</span>


      <button
        v-if="!race.closed"
        type="button"
        class="rc-btn rc-btn--compact rc-btn--primary"
        @click="$emit('enter', race)"
      >
        {{ t('pitwallConcept.races.enter') }}
      </button>

    </article>

    <p
      v-if="!races.length"
      class="pwc-empty"
    >
      {{ t('pitwallConcept.races.empty') }}
    </p>

    <PitwallConceptMore
      :hidden="split.hidden"
      :expanded="expanded"
      noun="Pitwall"
      noun-one="Pitwall"
      @toggle="expanded = !expanded"
    />
  </div>
</template>

<style lang="scss">
@use "@/assets/scss/variables" as *;

.pwc-race {
  display: grid;
  grid-template-columns: minmax(0, 1fr) auto auto auto;
  align-items: center;
  gap: 24px;
  margin-top: var(--pwc-gap);
  padding: 20px 24px;
  border: 1px solid rgba(74, 222, 128, 0.3);
  border-radius: 14px;
  background: var(--pwc-raised);
}
/* Invitato e non ancora entrato: bordo d'attesa, non di gara in corso. */
.pwc-race.is-invited { border-color: rgba(245, 158, 11, 0.45); }
.pwc-race.is-closed { border-color: var(--pwc-line); opacity: 0.72; }

.pwc-race__who { display: flex; align-items: center; gap: 16px; min-width: 0; }
.pwc-race__copy { display: grid; gap: 4px; min-width: 0; }
.pwc-race__copy strong { font-size: 19px; overflow-wrap: anywhere; }
.pwc-race__copy small { font-size: 13px; }
.pwc-race__wall { align-self: center; }

.pwc-race__why {
  grid-column: 1 / -1;
  margin: 0;
  padding-top: 16px;
  border-top: 1px solid var(--pwc-line); border-image: var(--rc-rule-x-soft) 1;
  color: $text-muted;
  font-size: 13px;
}

@media (max-width: 1180px) {
  .pwc-race { grid-template-columns: minmax(0, 1fr) auto auto; }
  .pwc-race__wall { grid-column: 1 / -1; }
}

@media (max-width: 760px) {
  .pwc-race { grid-template-columns: 1fr; }
  .pwc-race > .rc-btn { justify-self: start; }
}
</style>
