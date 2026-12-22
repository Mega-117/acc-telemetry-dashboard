<script setup lang="ts">
// Window "Novità" (owner 22/12): the references made on the minimap in the Voice Lab. A drawing, not the Voice Lab's own
// map: the measured track shapes stay in the desktop app.
import { useI18n } from '~/i18n'

const { t } = useI18n()
const TRACK = 'M486 592 H800 C842 590 862 560 853 520 C843 490 790 410 768 388 C748 374 722 376 705 388 C672 420 650 429 610 429 C570 430 548 426 525 405 L485 370 C466 354 444 354 424 367 L370 400 C345 415 318 410 262 412 C232 415 220 425 205 448 L172 512 C162 540 172 558 195 560 H440 C466 562 466 588 442 595 L292 643 C268 654 280 674 302 666 L396 632 C420 622 450 632 466 620 C476 608 474 594 486 592 Z'
</script>

<template>
  <div class="refs">
    <p>{{ t('news.refs.text') }}</p>
    <svg viewBox="150 335 725 350" role="img" :aria-label="t('news.refs.aria')">
      <path class="edge" :d="TRACK" />
      <path class="road" :d="TRACK" />
      <g class="point" transform="translate(853 520)"><circle class="wave" r="15" /><circle r="15" /></g>
      <g class="point" transform="translate(205 448)"><circle class="wave late" r="15" /><circle r="15" /></g>
      <g class="say"><path d="M834 512 L800 494 V526 Z" /><rect x="560" y="482" width="242" height="54" rx="4" /><text x="681" y="517">{{ t('news.refs.first') }}</text></g>
      <g class="say"><path d="M224 452 L258 440 V472 Z" /><rect x="256" y="428" width="242" height="54" rx="4" /><text x="377" y="463">{{ t('news.refs.second') }}</text></g>
    </svg>
  </div>
</template>

<style scoped lang="scss">
.refs { display: grid; grid-template-columns: minmax(0, 1fr) minmax(0, 1.35fr); align-items: center; gap: 20px; }
p { margin: 0; }
svg { display: block; width: 100%; padding: 12px; box-sizing: border-box; border: 1px solid var(--rc-field-edge); background: var(--rc-overlay-card); }
.edge, .road { fill: none; stroke-linejoin: round; }
.edge { stroke: var(--rc-ink-eyebrow); stroke-width: 20; }
.road { stroke: var(--rc-key-bottom); stroke-width: 15; }
.point circle { fill: var(--rc-key-side); stroke: var(--racing-race); stroke-width: 4; }
.point .wave { fill: none; animation: wave 2.4s ease-out infinite; }
.point .late { animation-delay: 1.2s; }
.say rect, .say path { fill: var(--rc-ink); }
.say text { fill: var(--rc-key-side); font-size: 26px; font-weight: 700; text-anchor: middle; }
@keyframes wave { from { transform: scale(1); opacity: .9; } to { transform: scale(2.2); opacity: 0; } }
@media (max-width: 640px) { .refs { grid-template-columns: 1fr; } }
@media (prefers-reduced-motion: reduce) { .point .wave { animation: none; opacity: 0; } }
</style>
