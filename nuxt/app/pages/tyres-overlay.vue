<script setup lang="ts">
import { useHudShownReport } from '~/services/overlay/hudShownReport'
import { useHudValuesReport } from '~/services/overlay/hudValuesReport'
import { useI18n } from '~/i18n'
import TelemetryFeatureNotice from '~/components/overlay/TelemetryFeatureNotice.vue'
import { useHudPresentationMemory } from '~/services/overlay/hudPresentationMemory'
import OverlayPlacementLock from '~/components/overlay/OverlayPlacementLock.vue'
import { useOverlayRegionApi } from '~/composables/useOverlayRegionApi'
// Overlay HUD Gomme (PIP-175): finestra Electron indipendente. Dimensione decisa
// dal FORMATO (small/medium/large) lato Electron; qui si applica la scala dei
// font e lo stato di posizionamento. Riusa TyreSlipHud + il poller esistente.
import { computed, onBeforeUnmount, onMounted, watch } from 'vue'
import { useOverlayTelemetrySource } from '~/composables/useOverlayTelemetrySource'
import { useHudOverlay } from '~/composables/useHudOverlay'
import OverlaySoftwareCursor from '~/components/overlay/OverlaySoftwareCursor.vue'
import TyreRaceHud from '~/components/overlay/TyreRaceHud.vue'
import DamageRaceHud from '~/components/overlay/DamageRaceHud.vue'
import TyreSlipHud from '~/components/overlay/TyreSlipHud.vue'
import { useRaceHudPage, type RaceHudPage } from '~/composables/useRaceHudPage'
import { useHudOverlayBackground } from '~/composables/useHudOverlayBackground'

definePageMeta({ layout: 'hud-overlay' })

useHead({
  htmlAttrs: { class: 'training-overlay-document' },
  bodyAttrs: { class: 'training-overlay-runtime' },
})

const getApi = useOverlayRegionApi()

const route = useRoute()
const { fastState, startFastStatePolling, stopFastStatePolling } = useOverlayTelemetrySource(getApi)
// PIP-710: which lap this window shows and for how long it held retained data (hud.shown).
useHudShownReport('tyres', fastState)
// PIP-711: per wheel, the PSI and core temperature this window draws, read from the page itself
// (the race layout formats them inside its components), against the numbers it drew them from.
// Nothing is sent when the race tyre page is not on screen (classic layout, damage page).
const tyresValues = useHudValuesReport('tyres', fastState, () => {
  const inputs: Record<string, unknown> = {}
  const shown: Record<string, string> = {}
  for (const tyre of fastState.value.tyres ?? []) {
    const corner = typeof document === 'undefined' ? null : document.querySelector(`.tyre-race [data-wheel="${tyre.id}"]`)
    const psi = corner?.querySelector('.tyre-race__primary')?.textContent?.trim()
    const core = corner?.querySelector('.tyre-race__temperature')?.textContent?.trim()
    if (psi !== undefined) { inputs[`psi${tyre.id}`] = tyre.pressurePsi; shown[`psi${tyre.id}`] = psi }
    if (core !== undefined) { inputs[`core${tyre.id}`] = tyre.coreTempC; shown[`core${tyre.id}`] = core }
  }
  // Weather cells: the rain category each one draws and the letter of its icon ("3|M").
  const cells = typeof document === 'undefined' ? [] : Array.from(document.querySelectorAll('.tyre-race__weather-cell'))
  const rain: Record<string, unknown> = { 0: fastState.value.rainIntensity, 10: fastState.value.rainIntensity10Min,
    30: fastState.value.rainIntensity30Min }
  // By position (now, +10, +30): the cells are matched by order, not by their label (Codex 01/12).
  for (const [index, cell] of cells.entries()) {
    const minutes = (['0', '10', '30'] as const)[index]
    if (!minutes) continue
    inputs[`rain${minutes}`] = rain[minutes]
    shown[`weather${minutes}`] = `${cell.getAttribute('data-rain-intensity') ?? ''}|${(cell.querySelector('span')?.textContent ?? '').trim()}`
  }
  // Damage page (when on screen): percentage and repair time of each body zone.
  const body = fastState.value.damage?.body
  for (const zone of ['front', 'rear', 'left', 'right'] as const) {
    const group = typeof document === 'undefined' ? null : document.querySelector(`.damage-race__body--${zone}`)
    if (!group) continue
    const name = zone[0]!.toUpperCase() + zone.slice(1)
    inputs[`damage${name}`] = body?.[zone].percentage ?? null
    shown[`damage${name}`] = (group.querySelector('.damage-race__percentage')?.textContent ?? '').trim()
    inputs[`repair${name}`] = body?.[zone].repairTimeMs ?? null
    shown[`repair${name}`] = (group.querySelector('.damage-race__time')?.textContent ?? '').trim()
  }
  return { inputs, shown }
})
const displayFastState = useHudPresentationMemory(fastState, fastState)
const overlay = useHudOverlay('tyres', getApi)
const {
  isElectron,
  scale,
  settings,
  loadSettings,
  start,
  stop,
  startInteractionSurface,
  pointerState,
} = overlay
const variant = computed<'classic' | 'race'>(() => {
  const requested = route.query.variant ?? settings.value?.variant
  return requested === 'advanced' || requested === 'race' ? 'race' : 'classic'
})
// "Trasparenza sfondo" (owner 28/10): reaches ONLY the outer panel background (default 1 = opaque),
// never the cards, values, tyre/brake rectangles, slip bars, borders or icons.
const { backgroundOpacity } = useHudOverlayBackground(settings, 'tyres')
const racePager = useRaceHudPage(fastState)
const { activePage: racePage, damageFlash: raceDamageFlash } = racePager
// PIP-711: the damage page appears for a few seconds after a hit: check it while it is on screen.
watch(racePage, () => tyresValues.forceNext(), { flush: 'post' })

// PIP-270: la Race non si spegne piu'. Nascondere l'intera sezione lasciava
// visibile il solo pannello opaco, cioe' il rettangolo nero segnalato dal
// pilota quando passava alla visuale di un altro. Come Classico,
// la griglia resta montata e una fascia dice perche' i valori sono `--`.

function selectRacePage(page: RaceHudPage) {
  racePager.selectPage(page)
}

onMounted(async () => {
  startFastStatePolling()
  start(route.query.scale)
  startInteractionSurface()
  await loadSettings()
  await overlay.notifyContentReady()
})

onBeforeUnmount(() => {
  stopFastStatePolling()
  stop()
})
const { t } = useI18n()
</script>

<template>
  <div class="hud-tyres-scope" style="position:relative;width:100%;height:100%">
  <div
    class="hud-overlay"
    :style="{ '--hud-scale': scale }"
    :class="{ 'hud-overlay--web': !isElectron }"
  >
    <OverlayPlacementLock overlay-id="tyres" />
    <TelemetryFeatureNotice :live="fastState.commonLive" feature="tyrePressure" />
    <OverlaySoftwareCursor :state="pointerState" />
    <div
      class="hud-overlay__panel"
      :class="{
        'hud-overlay__panel--race': variant === 'race',
        'hud-overlay__panel--classic': variant === 'classic',
        'hud-overlay__panel--yellow-flag': displayFastState.flag === 2,
      }"
      :style="{ '--hud-tyres-bg-opacity': String(backgroundOpacity) }"
    >
      <section
        v-if="variant === 'race'"
        class="race-hud"
        :data-active-page="racePage"
      >
        <nav class="race-hud__switcher" data-overlay-interactive aria-label="Pagina Race HUD">
          <button type="button" :class="{ active: racePage === 'tyres' }" @click="selectRacePage('tyres')">{{ t('overlays.tabTyres') }}</button>
          <button type="button" :class="{ active: racePage === 'damage' }" @click="selectRacePage('damage')">{{ t('overlays.tabDamage') }}</button>
        </nav>
        <TyreRaceHud v-if="racePage === 'tyres'" :fast-state="displayFastState" />
        <DamageRaceHud v-else :fast-state="displayFastState" :flash="raceDamageFlash" />
      </section>
      <TyreSlipHud v-else :fast-state="displayFastState" />
    </div>
  </div>
  </div>
</template>

<style lang="scss">
@use '~/assets/scss/training-overlay' as *;
@use '~/assets/scss/hud-cut-corner' as *;
@use '~/assets/scss/hud-gauge' as *;

.hud-tyres-scope {

// Tutte le regole sono scopate sotto .hud-overlay per NON toccare l'overlay
// allenamento (le classi .tyre-slip-hud ecc. sono globali e condivise).
.hud-overlay {
  --hud-scale: 1;
  --overlay-accent-rgb: 34, 197, 94;
  position: absolute;
  inset: 0;
  display: flex;
  padding: 6px; // margine flottante: il pannello non tocca i bordi finestra
  background: transparent;
  box-sizing: border-box;
  color: #f4f8ff;
}

// Race: the floating margin scales with the HUD like the window (native size x scale), so the
// panel is never cut at the bottom below scale 1 (30/10).
.hud-overlay:has(.hud-overlay__panel--race) { padding: calc(6px * var(--hud-scale)); }

// Fuori da Electron (browser/Playwright): sfondo scuro per poter testare.
.hud-overlay--web { background: #0d0d12; }

// HUD style v2 (27/10): one opaque panel colour and a light border for both variants.
.hud-overlay__panel {
  position: relative;
  box-sizing: border-box;
  flex: 1;
  min-width: 0;
  display: flex;
  flex-direction: column;
  -webkit-app-region: drag;
  padding: calc(12px * var(--hud-scale));
  border: 1px solid rgba(255, 255, 255, 0.15);
  // Owner (28/10): square outer corners and an even 12px inner margin (scaled) on every side.
  border-radius: 0;
  // The ONLY background layer of the HUD (Classic and Race, tyres and Damage pages): opaque by
  // default, "Trasparenza sfondo" lowers its alpha only. No shadow.
  background: rgba(13, 14, 18, var(--hud-tyres-bg-opacity, 1));
}

// Classic (owner 30/10): a square panel, no corner cut. The four Classic tiles are flat, with no
// cut. The yellow flag frame follows the whole outline, above the content so nothing moves.
.hud-overlay__panel--classic {
  @include hud-cut-corner(0px, 0px, $hud-hairline-width, $hud-hairline-color, 'hud-overlay__panel--yellow-flag', $hud-flag-width);
}

// Race (PIP-671, approved draft "Gomme" 30/10): a square panel with the hairline frame (owner 30/10:
// damage only colours the two lines of the middle strip, never the frame); the yellow flag frame
// runs along the whole outline on the reserved band of .race-hud, for the tyres and the Damage pages
// alike. The panel hugs its content: the rest of the window stays transparent.
.hud-overlay__panel--race {
  --hud-frame: #{$hud-hairline-color};
  --hud-frame-width: #{$hud-hairline-width};
  flex: 0 0 auto;
  align-self: flex-start;
  // Owner (30/10): 404 (draft 360) for the wider slip and brake bars.
  width: round(calc(404px * var(--hud-scale)), 1px);
  padding: 0;
  @include hud-cut-corner(0px, 0px, var(--hud-frame-width), var(--hud-frame), 'hud-overlay__panel--yellow-flag', $hud-flag-width);
}

// The draft is drawn at native px; the whole Race content is zoomed by the HUD scale, and the
// components inside it read --hud-scale as 1.
.race-hud {
  position: relative;
  display: flex;
  flex-direction: column;
  min-width: 0;
  // Owner (30/10): the tyres and Damage pages have the same height, the tyres one (its content):
  // switching page never resizes the panel; the Damage drawing fits inside it. The padding is 3
  // screen pixels at any scale (zoom multiplies it by the scale): the yellow flag frame lies on
  // that band and never covers the content. The 654px of content are added to it.
  --race-hud-band: calc(3px / var(--hud-scale));
  height: calc(654px + 2 * var(--race-hud-band));
  padding: var(--race-hud-band);
  box-sizing: border-box;
  zoom: var(--hud-scale);
  > * { --hud-scale: 1; }
}

.race-hud__switcher { position:absolute; top:calc(7px * var(--hud-scale)); right:calc(7px * var(--hud-scale)); z-index:20; display:flex; overflow:hidden; border:1px solid #666; border-radius:999px; background:#050608; opacity:0; transition:opacity 120ms ease; -webkit-app-region:no-drag; }
// (PIP-817: the window hears the mouse only over its buttons; the class comes from the desktop app)
.hud-overlay__panel:hover .race-hud__switcher, :is(.overlay-pointer-surface-hovered *) .race-hud__switcher { opacity:1; }
.race-hud__switcher button { min-width:calc(52px * var(--hud-scale)); padding:calc(4px * var(--hud-scale)) calc(7px * var(--hud-scale)); border:0; background:transparent; color:#aaa; font:900 max(10px,calc(11px * var(--hud-scale)))/1 var(--font-primary),"Segoe UI",sans-serif; cursor:pointer; }
.race-hud__switcher button+button { border-left:1px solid #555; }.race-hud__switcher button.active { background:#f28a20;color:#050608; }
@media (prefers-reduced-motion: reduce) { .race-hud__switcher { transition:none; } }

// ── Classic aligned (owner 28/10, HUD style guide): title bar and 2×2 flat tiles ──
.hud-overlay .tyre-slip-hud {
  flex: 1;
  width: 100%;
  display: flex;
  flex-direction: column;
  gap: calc(8px * var(--hud-scale));
  background: transparent;
  border: none;
  padding: 0;
  font-family: var(--hud-font-num);
}

// Owner (30/10): no "GOMME" title bar on this HUD (the shared component keeps it elsewhere).
.hud-overlay .tyre-slip-hud__header { display: none; }

.hud-overlay .tyre-slip-grid {
  flex: 1;
  // The tiles fill the panel width, so the 12px panel padding is the same margin on all four sides.
  grid-template-columns: repeat(2, minmax(0, 1fr));
  grid-template-rows: 1fr 1fr;
  justify-content: center;
  gap: calc(8px * var(--hud-scale));
}

// Flat tile, a touch lighter than the panel: no border, band or cut of its own. The state adds a
// light tint of the slip colour that grows with it (limit < slide < spin/lock), none while waiting.
// The tile never reads "Trasparenza sfondo": only the outer panel background does.
.hud-overlay .tyre-slip {
  position: relative;
  grid-template-columns: 1fr;
  align-content: space-between;
  gap: calc(8px * var(--hud-scale));
  // Padding and gap scale with the HUD: at 0.6 the text floors (id and state 12px, values 14px)
  // keep the four tiles inside the 268px window.
  padding: calc(10px * var(--hud-scale)) calc(12px * var(--hud-scale));
  border: 0;
  border-radius: 0;
  background: color-mix(in srgb, var(--tyre-slip-color) var(--tyre-slip-alarm, 0%), rgba(255, 255, 255, 0.045));
}

// The OK band reads as plain white text and fill, like every other value.
.hud-overlay .tyre-slip--white { --tyre-slip-color: #f4f4f6; }

.hud-overlay .tyre-slip--state-limit { --tyre-slip-alarm: 8%; }
.hud-overlay .tyre-slip--state-sliding { --tyre-slip-alarm: 14%; }
.hud-overlay .tyre-slip--state-wheelspin,
.hud-overlay .tyre-slip--state-lockup { --tyre-slip-alarm: 20%; }
.hud-overlay .tyre-slip--waiting { --tyre-slip-alarm: 0%; }

.hud-overlay .tyre-slip__topline {
  align-items: baseline;
}

.hud-overlay .tyre-slip__topline strong {
  color: #f4f4f6;
  font: italic 700 max(12px, calc(16px * var(--hud-scale)))/1 var(--hud-font-num);
  letter-spacing: .04em;
}

// The state is coloured text only (no filled tag), in the slip colour; grey while waiting.
.hud-overlay .tyre-slip__state,
.hud-overlay .tyre-slip--state-limit .tyre-slip__state,
.hud-overlay .tyre-slip--state-sliding .tyre-slip__state,
.hud-overlay .tyre-slip--state-wheelspin .tyre-slip__state,
.hud-overlay .tyre-slip--state-lockup .tyre-slip__state {
  max-width: none;
  padding: 0;
  border-radius: 0;
  background: transparent;
  color: var(--tyre-slip-color, #f4f4f6);
  font: italic 700 max(12px, calc(13px * var(--hud-scale)))/1 var(--hud-font-num);
  letter-spacing: .06em;
}

.hud-overlay .tyre-slip--waiting .tyre-slip__state { color: #a3a5ae; }

// Straight gauge: ONE continuous fill sized by the slip formula, with thin separators drawn over
// it every tenth, so a partial value shows a partly filled step, never steps lighting up.
.hud-overlay .tyre-slip__bar {
  --tyre-slip-tick-gap: max(1px, calc(2px * var(--hud-scale)));
  position: relative;
  height: max(4px, calc(8px * var(--hud-scale)));
  overflow: hidden;
  border-radius: 0;
  background: rgba(255, 255, 255, 0.08);
}

.hud-overlay .tyre-slip__bar .tyre-slip__fill {
  position: absolute;
  inset: 0 auto 0 0;
  height: auto;
  border-radius: 0;
  background: var(--tyre-slip-color);
}

.hud-overlay .tyre-slip--waiting .tyre-slip__bar .tyre-slip__fill { background: rgba(255, 255, 255, 0.2); }

// Owner (30/10): one continuous bar, no separators splitting it into steps.
.hud-overlay .tyre-slip__ticks { display: none; }

// Slip bottom-left and pressure bottom-right on the same row.
.hud-overlay .tyre-slip__meta {
  align-items: baseline;
}

.hud-overlay .tyre-slip__slip,
.hud-overlay .tyre-slip__psi {
  overflow: visible;
  color: #f4f4f6;
  font: italic 700 max(14px, calc(20px * var(--hud-scale)))/1 var(--hud-font-num);
}

// The shared base styles size every `.tyre-slip__meta span` at 10px: the fixed-digit slots inherit instead.
.hud-overlay .tyre-slip__meta .hud-fixed-digits,
.hud-overlay .tyre-slip__meta .hud-fixed-digits__glyph {
  overflow: visible;
  color: inherit;
  font: inherit;
  letter-spacing: inherit;
}

// Units small and grey.
.hud-overlay .tyre-slip__meta small {
  color: #a3a5ae;
  font: italic 700 max(11px, calc(11px * var(--hud-scale)))/1 var(--hud-font-num);
  letter-spacing: .04em;
}
}
</style>
