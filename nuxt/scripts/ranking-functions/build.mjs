import { build } from 'esbuild'
// Bundle the same lap eligibility code as the client, without Vue or Firebase Web.
await build({entryPoints:['../../app/services/telemetry/accLapMinima.ts'],outfile:'laps.mjs',bundle:true,format:'esm',platform:'node',target:'node22'})
