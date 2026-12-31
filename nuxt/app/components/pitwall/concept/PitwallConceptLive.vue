<script setup lang="ts">
// La schermata di assistenza (PIP-369, PIP-360): chi ha il volante, chi sta al
// muretto, chi puo' entrare, e sotto la decisione da mandare. Niente header di
// gara e niente seconda colonna: quelle il muretto le legge in ACC.
//
// Legge lo store fornito dall'antenato: mock nella demo, vero altrove.
import { computed, ref } from "vue";
import { useHeaderBack } from "~/composables/useHeaderBack";
import PitwallConceptPitStop from "~/components/pitwall/concept/PitwallConceptPitStop.vue";
import PitwallConceptSearch from "~/components/pitwall/concept/PitwallConceptSearch.vue";
import PitwallConceptWall from "~/components/pitwall/concept/PitwallConceptWall.vue";
import PitwallLocalCrew from "~/components/pitwall/PitwallLocalCrew.vue";
import { usePitwallStore } from "~/composables/usePitwallStore";
import {
  searchPitwallConceptDirectory,
  pitwallConceptIsManager,
  pitwallConceptRoomIsFull,
} from "~/utils/pitwallConcept";
import { useI18n } from "~/i18n";

const emit = defineEmits<{ back: [] }>();
const { t } = useI18n();
const hasHeaderBack = useHeaderBack(() => emit("back"), () => t("pitwallConcept.live.back"), 'view');

const state = usePitwallStore();
const race = computed(() => state.selectedRace.value);
const people = computed(() => state.people.value);
const me = computed(() => state.meId.value ?? "");

const guestOpen = ref(false);


const isManager = computed(() => pitwallConceptIsManager(race.value, me.value));
const isFull = computed(() => pitwallConceptRoomIsFull(race.value));

/**
 * Per invitare si cerca fra chi non e' gia' dentro. La ricerca e' quella dello
 * store - e' lei che interroga la directory - ma qui i "gia' collegati" sono i
 * membri della gara, non i permessi. Chi c'e' gia' compare spento invece di
 * sparire: sparire risponde "non esiste" a chi chiede "chi e'?".
 */
const guestQuery = computed({
  get: () => state.searchQuery.value,
  set: (value: string) => { state.searchQuery.value = value; },
});
const guestFound = computed(() => searchPitwallConceptDirectory(
  guestQuery.value,
  (race.value?.members ?? []).map(member => member.personId),
  people.value,
));

function closeGuest() {
  guestQuery.value = "";
  guestOpen.value = false;
}

function invite(personId: string) {
  if (!race.value) return;
  state.inviteToRace(race.value.id, personId);
  closeGuest();
}

/** Uscendo dalla gara non si resta su una schermata che non ci riguarda piu'. */
function leave() {
  if (!race.value) return;
  state.leaveRace(race.value.id);
  emit("back");
}
</script>

<template>
  <div class="pwc-live">
    <button
      type="button"
      v-if="!hasHeaderBack"
      class="pwc-back pwc-live__back"
      @click="$emit('back')"
    >
      {{ t('pitwallConcept.live.backButton') }}
    </button>

    <header class="pwc-live__heading"><h2>{{ race?.label || 'Pitwall' }}</h2>
      <button v-if="isManager && !isFull && race?.membershipModel !== 'social'" type="button" class="rc-btn rc-btn--compact" @click="guestOpen = true">{{ t('pitwallConcept.live.guest') }}</button>
    </header>
    <PitwallConceptWall
      v-if="race"
      :race="race"
      :people="people"
      :me-id="state.meId.value"
      @promote="state.promoteInRace(race.id, $event)"
      @remove="state.removeFromRace(race.id, $event)"
      @leave="leave"
      @close="state.closeRace(race.id)"
    />

    <PitwallLocalCrew v-if="race && race.id === state.myRoom.value?.id" />
    <PitwallConceptPitStop :race="race" />

    <div
      v-if="guestOpen && race?.membershipModel !== 'social'"
      class="pwc-modal"
      @click.self="closeGuest"
    >
      <section
        class="pwc-dialog"
        role="dialog"
        aria-modal="true"
        aria-labelledby="pwc-guest-title"
      >
        <button
          type="button"
          class="pwc-close"
          :aria-label="t('pitwallConcept.live.close')"
          @click="closeGuest"
        >
          ×
        </button>
        <h2 id="pwc-guest-title">
          {{ t('pitwallConcept.live.guestTitle') }}
        </h2>
        <div class="pwc-dialog__body">
          <p>{{ t('pitwallConcept.live.guestBody') }}</p>

          <PitwallConceptSearch
            v-model="guestQuery"
            :found="guestFound"
            :placeholder="t('pitwallConcept.live.guestSearch')"
            :linked-label="t('pitwallConcept.live.guestLinked')"
            :empty-label="t('pitwallConcept.search.empty')"
          >
            <template #actions="{ person }">
              <button
                type="button"
                class="rc-btn rc-btn--compact rc-btn--primary"
                @click="invite(person.id)"
              >
                {{ t('pitwallConcept.live.invite') }}
              </button>
            </template>
          </PitwallConceptSearch>
        </div>
      </section>
    </div>
  </div>
</template>

<style lang="scss">
@use "@/assets/scss/variables" as *;

/* Stili della sola assistenza. Le basi condivise (bottoni, avatar, persone,
   pannelli) vivono in PitwallConcept.vue: qui non si ridefiniscono.
   Una colonna sola e stretta: la schermata ha una decisione sola da prendere. */
.pwc-live {
  display: grid;
  gap: 16px;
  width: 100%;
  margin: 0 auto;
}
.pwc-live__back { justify-self: start; padding: 4px 0; }

.pwc-wall {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: 32px;
  padding: 16px 20px;
  border: 1px solid var(--pwc-line);
  border-radius: 0;
  background: var(--pwc-raised);
}
/* I due ruoli partono dall'alto: le etichette restano sulla stessa riga anche
   quando sotto al volante c'e' una frase in piu'. */
.pwc-wall .pwc-role { align-self: start; }
.pwc-wall .rc-btn { margin-left: auto; }
.pwc-wall__full { margin-left: auto; }
.pwc-avatar.is-more { border-style: dashed; color: $text-secondary; font-size: 9px; }

.pwc-modal {
  position: fixed;
  z-index: 1000;
  inset: 0;
  display: grid;
  place-items: center;
  padding: 20px;
  background: rgba(0, 0, 0, 0.7); -webkit-backdrop-filter: blur(8px); backdrop-filter: blur(8px);
}
.pwc-dialog {
  position: relative;
  width: min(480px, 100%);
  padding: 28px;
  border: 1px solid var(--pwc-line);
  border-radius: 0;
  background: #121820;
}
.pwc-dialog__body > p { margin: 8px 0 0; color: $text-secondary; font-size: 14px; }
.pwc-dialog .pwc-person { grid-template-columns: 36px minmax(0, 1fr) auto; }
.pwc-close {
  position: absolute;
  top: 14px;
  right: 16px;
  border: 0;
  background: none;
  color: $text-secondary;
  font-size: 26px;
  line-height: 1;
  cursor: pointer;
}

@media (max-width: 760px) {
  .pwc-wall { gap: 20px; }
  .pwc-wall .rc-btn { margin-left: 0; }
}
.pwc-dialog { display: flex; flex-direction: column; min-width: 0; max-height: calc(100dvh - 60px); padding: 18px; }
.pwc-dialog h2 { padding-right: 44px; min-height: 44px; }
.pwc-dialog__body { min-height: 0; overflow-y: auto; overscroll-behavior: contain; }
.pwc-close { width: 44px; height: 44px; top: 10px; right: 10px; }
</style>
