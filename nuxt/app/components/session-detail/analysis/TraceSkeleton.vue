<script setup lang="ts">
defineProps<{ height: number, label: string }>()
</script>

<template>
  <div class="trace-skeleton layout-tracce" :style="{ height: `${height}px` }" role="status" data-testid="trace-skeleton">
    <span class="sr-only">{{ label }}</span>
    <div class="sk-col sk-track" aria-hidden="true">
      <div class="sk-map">
        <svg viewBox="0 0 220 200" fill="none" stroke="currentColor" stroke-width="8" stroke-linejoin="round">
          <path d="M37 139 62 61Q65 51 77 48L164 23C181 18 190 35 179 48L130 99Q123 107 133 117L161 140C174 151 166 171 150 168L97 157Q87 155 79 163L62 178C44 192 25 176 37 139Z"/>
        </svg>
      </div>
      <i class="sk-heading" />
      <div class="sk-list">
        <div v-for="n in 7" :key="n" class="sk-row"><i /><i /><i /></div>
      </div>
      <i class="sk-heading" />
    </div>
    <div class="sk-col sk-charts" aria-hidden="true">
      <div class="sk-controls">
        <i /><div class="sk-sectors"><i v-for="n in 3" :key="n" /></div>
        <div class="sk-arrows"><i /><i /></div>
        <div class="sk-segments"><i v-for="n in 7" :key="n" /></div>
      </div>
      <div v-for="n in 4" :key="n" class="sk--chart"><i /><div /></div>
    </div>
  </div>
</template>

<style scoped lang="scss">
.trace-skeleton { pointer-events:none; }
.sr-only { position:absolute; width:1px; height:1px; overflow:hidden; clip-path:inset(50%); }
.sk-col {
  min-width:0; min-height:0; display:flex; flex-direction:column; overflow:hidden;
  i { display:block; background:var(--rc-surface-3); }
}
.sk-track { grid-area:track; margin-top:var(--track-top,0px); gap:6px; }
.sk-map {
  flex:none; height:var(--map-width); max-height:50%; display:grid; place-items:center;
  svg { width:82%; height:86%; color:var(--rc-surface-3); }
}
.sk-heading { flex:none; width:46%; height:14px; margin:16px 0; &:last-child {width:35%} }
.sk-list { display:grid; gap:2px; overflow:hidden; grid-auto-rows:29px; }
.sk-row {
  display:grid; grid-template-columns:44px minmax(0,174px) 52px; gap:10px; align-items:center; padding-inline:6px;
  i {height:24px}
  i:nth-child(2) {height:6px}
  i:last-child {height:12px}
}
.sk-charts { grid-area:charts; gap:6px; }
.sk-controls {
  display:grid; grid-template-columns:clamp(94px,8vw,112px) minmax(0,1fr);
  grid-template-rows:28px 40px; gap:4px 8px; padding-block:2px;
  > div { display:grid; grid-auto-flow:column; grid-auto-columns:1fr; gap:3px; }
}
.sk--chart {
  flex:1 1 0; display:grid; grid-template-rows:14px 1fr; gap:9px; padding:6px 0 4px;
  &:nth-child(2) {flex-grow:.85}
  i {width:clamp(70px,12%,120px)}
  div {
    margin-left:clamp(32px,5%,64px);
    border-left:1px solid var(--rc-surface-3);
    background:linear-gradient(to top,var(--rc-surface-2) 1px,transparent 1px) 0 0/100% 25%,var(--rc-surface-1);
  }
}
@media (prefers-reduced-motion:no-preference) {
  .sk-col { animation:trace-pulse 1.6s ease-in-out infinite alternate; }
  @keyframes trace-pulse { from {opacity:.65} to {opacity:1} }
}
@media(max-width:980px) {
  .sk-track {display:none}
  .sk-charts {min-height:clamp(480px,75dvh,760px)}
  .sk-controls {grid-template-columns:68px 1fr}
}
</style>
