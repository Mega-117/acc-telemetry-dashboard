<script setup lang="ts">
// The icons of the voice orders (config/voicePanel.json, `icon`), one drawing for the panel shown while the talk key is
// held and for the window "Novità". Put it once in the page, then <use href="#vp-…">.
</script>

<template>
  <svg width="0" height="0" class="defs" aria-hidden="true">
    <symbol id="vp-tyre" viewBox="0 0 24 24"><circle cx="12" cy="12" r="9" /><circle cx="12" cy="12" r="3.5" /></symbol>
    <symbol id="vp-can" viewBox="0 0 24 24"><path d="M5 8 3 5l3-2 2 3h10a2 2 0 0 1 2 2v12a1 1 0 0 1-1 1H5a1 1 0 0 1-1-1V10a2 2 0 0 1 1-2Z" /><path d="M10 6V3h7v3M8 11l8 6m0-6-8 6" /></symbol>
    <symbol id="vp-fuel" viewBox="0 0 24 24"><path d="M4 21V5a2 2 0 0 1 2-2h6a2 2 0 0 1 2 2v16" /><path d="M3 21h12" /><rect x="6.5" y="6" width="5" height="4" rx=".5" /><path d="M14 9h2a2 2 0 0 1 2 2v6a1.5 1.5 0 0 0 3 0V8.5L18 5.5" /></symbol>
    <symbol id="vp-wrench" viewBox="0 0 24 24"><path d="M21.2 6.4a5.2 5.2 0 0 1-6.9 6.2L6.6 20.3a2.2 2.2 0 0 1-3.1-3.1l7.7-7.7A5.2 5.2 0 0 1 17.6 2.8l-3.4 3.4.4 2.9 2.9.4z" /><circle class="dot" cx="5.1" cy="18.7" r=".9" /></symbol>
    <symbol id="vp-gauge" viewBox="0 0 24 24"><path d="m12 14 4-4" /><path d="M3.34 19a10 10 0 1 1 17.32 0" /></symbol>
    <symbol id="vp-yes" viewBox="0 0 24 24"><path d="m4 12.5 5.5 5.5L20 6.5" /></symbol>
    <symbol id="vp-no" viewBox="0 0 24 24"><path d="M6 6l12 12M18 6 6 18" /></symbol>
    <symbol id="vp-stop" viewBox="0 0 24 24"><circle cx="12" cy="13" r="8" /><path d="M12 9v4l2.5 2M9.5 2h5" /></symbol>
    <symbol id="vp-wall" viewBox="0 0 24 24"><path d="M3 11h3a2 2 0 0 1 2 2v3a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-5Zm0 0a9 9 0 1 1 18 0m0 0v5a2 2 0 0 1-2 2h-1a2 2 0 0 1-2-2v-3a2 2 0 0 1 2-2h3Z" /><path d="M21 16v2a4 4 0 0 1-4 4h-5" /></symbol>
  </svg>
</template>

<style scoped>
.defs {position:absolute}
symbol {fill:none;stroke:var(--rc-ink);stroke-width:1.9;stroke-linecap:round;stroke-linejoin:round}
.dot {fill:var(--rc-ink);stroke:none}
</style>
