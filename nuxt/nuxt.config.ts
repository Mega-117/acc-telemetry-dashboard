import { readdir, readFile, writeFile } from 'node:fs/promises'
import { PRODUCT } from './shared/productIdentity'
import { removeDesktopExcludedPages, removeDevServerOnlyPages } from './shared/desktopBundleRoutes'
import { siteRobotsMeta } from './shared/siteIndexing'
import { spaLoadingHtml } from './shared/spaLoading'
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { createHash } from 'node:crypto'
import { dirname, join } from 'node:path'

const isDev = process.env.NODE_ENV === 'development'
const desktopBundle = process.env.ACC_DESKTOP_BUNDLE === '1'
// PIP-805 (17/12): Storybook (component catalog + style guide) only in `npm run storybook`: a dev server started
// with RACERCORE_STORYBOOK=1. Never in ordinary `nuxt dev`, in `nuxt generate` or in the desktop bundle.
const storybook = isDev && !desktopBundle && process.env.RACERCORE_STORYBOOK === '1'
const qaEmulatorPorts = isDev ? [process.env.VITE_ACC_AUTH_EMULATOR_PORT, process.env.VITE_ACC_FIRESTORE_EMULATOR_PORT, process.env.VITE_ACC_DATABASE_EMULATOR_PORT]
  .map(Number).filter(port => Number.isInteger(port) && port >= 1024 && port <= 65535) : []
const qaEmulatorSources = [...new Set(qaEmulatorPorts)].map(port => ` http://127.0.0.1:${port} ws://127.0.0.1:${port}`).join('')
// PIP-672: every build lives at the root (app.racercore.app, dev.racercore.app, the program's
// racercore://app/). Links from the old /acc-telemetry-dashboard/docs/ address go through public/404.html.
const baseURL = '/'
const robotsMeta = siteRobotsMeta(process.env)
// PIP-640: the HTML loading screen (logo at once, before the JavaScript) needs the base path of this build,
// so it is written next to the build cache and handed to Nuxt as its spaLoadingTemplate.
const spaLoadingTemplatePath = join(process.cwd(), 'node_modules', '.cache', 'racer-spa-loading.html')
mkdirSync(dirname(spaLoadingTemplatePath), { recursive: true })
writeFileSync(spaLoadingTemplatePath, spaLoadingHtml(baseURL), 'utf8')
// The source ICO is mirrored from the suite root; its hash invalidates browser caches.
const iconRevision = createHash('sha256')
  .update(readFileSync(new URL('./public/favicon.ico', import.meta.url)))
  .digest('hex').slice(0, 12)
// In dev usa _nuxt default, in production usa assets
const buildAssetsDir = isDev ? '/_nuxt/' : '/assets/'
const ignoredRuntimePaths = ['**/.tmp_edge_profile/**', '**/.tmp_edge_profile', '**/dist/**', '**/dist']
const staticPublicDir = process.env.ACC_NUXT_PUBLIC_DIR
// Owner 21/12: Storybook is a second dev server on the same sources; in the same folders it emptied the build of the
// Nuxt dev used by the Suite (empty window). It has its own build folder and its own Vite cache.
const standingsSmokeBuildDir = (process.env.ACC_NUXT_BUILD_DIR || process.env.STANDINGS_SMOKE_BUILD_DIR)?.trim() || (storybook ? '.nuxt-storybook' : '')
const standingsSmokeWithoutOptimizeDeps = process.env.STANDINGS_SMOKE_DISABLE_OPTIMIZER === '1'

async function patchWindowsNitroPrerenderImports(dir: string) {
  const entries = await readdir(dir, { withFileTypes: true }).catch(() => [])

  for (const entry of entries) {
    const path = join(dir, entry.name)

    if (entry.isDirectory()) {
      await patchWindowsNitroPrerenderImports(path)
      continue
    }

    if (!entry.isFile() || !entry.name.endsWith('.mjs')) {
      continue
    }

    const source = await readFile(path, 'utf8')
    const patched = source
      // Nitro can emit Windows absolute paths inside dynamic imports during
      // prerender. Node ESM requires file URLs for those imports.
      .replace(/import\((['"])([A-Za-z]:\/[^'"]+)\1\)/g, 'import($1file:///$2$1)')
      .replace(/file:\/\/([A-Za-z]:\/)/g, 'file:///$1')

    if (patched !== source) {
      await writeFile(path, patched, 'utf8')
    }
  }
}

export default defineNuxtConfig({
  ssr: false,
  modules: storybook ? ['@nuxtjs/storybook'] : [],
  spaLoadingTemplate: spaLoadingTemplatePath,
  // diagnosticsIngestUrl (PIP-567): vuoto = Worker di produzione; durante i collaudi
  // NUXT_PUBLIC_DIAGNOSTICS_INGEST_URL=http://127.0.0.1:8787 punta il pannello admin a `wrangler dev`.
  runtimeConfig: { public: { desktopUiContract: desktopBundle ? 1 : 0, diagnosticsIngestUrl: '', assistantRelayUrl: '' } },
  ignore: ignoredRuntimePaths,
  plugins: isDev ? ['~/plugins/firebase-emulators.client'] : [],
  ...(standingsSmokeBuildDir ? { buildDir: standingsSmokeBuildDir } : {}),
  // Installed desktop bundle: developer pages are not built at all (F5, PIP-501).
  ...(desktopBundle ? { hooks: { 'pages:extend': removeDesktopExcludedPages } } : {}),
  // Every build (installer, online site, any other): the dev-server-only pages are not built at all (owner 06/12).
  ...(isDev ? {} : { hooks: { 'pages:extend': (pages: { path: string }[]) => {
    removeDevServerOnlyPages(pages, Boolean(desktopBundle))
    if (desktopBundle) removeDesktopExcludedPages(pages)
  } } }),

  // === COMPATIBILITÀ ===
  compatibilityDate: '2025-01-11',

  // Necessario con ssr:false per configurare correttamente il socket IPC vite-node
  experimental: {
    viteEnvironmentApi: true
  },

  app: {
    // URL dinamico: locale vs produzione
    baseURL,
    buildAssetsDir,

    // Page transitions
    // 06/11: no Nuxt page transition. With it every page left stayed in memory (Vue's Suspense keeps its afterLeave
    // callback with the old page: +11 MB per Telemetria opened, measured; Codex). The new page fades in with our own
    // CSS (layouts/dashboard.vue); the old page still stays until the new one is ready (Suspense, PIP-455).
    pageTransition: false,

    // Meta tags e font
    head: {
      title: PRODUCT.displayName,
      htmlAttrs: {
        lang: 'it'
      },
      meta: [
        { charset: 'utf-8' },
        { name: 'viewport', content: 'width=device-width, initial-scale=1' },
        { name: 'description', content: 'Dashboard telemetria per Assetto Corsa Competizione' },
        // PIP-638: fuori da Google finche' RACER_SITE_INDEXABLE=1 non lo rende indicizzabile.
        ...(robotsMeta ? [robotsMeta] : []),
        // Content-Security-Policy: blocca inline scripts non autorizzati e risorse esterne non previste
        {
          'http-equiv': 'Content-Security-Policy',
          content: [
            "default-src 'self'",
            // RTDB redirects its HTTP fallback to variable servers in our region.
            "script-src 'self' 'unsafe-inline' https://*.europe-west1.firebasedatabase.app",
            // Tutorial videos (user menu): only the privacy-enhanced YouTube player, as on the landing.
            "frame-src 'self' https://*.europe-west1.firebasedatabase.app https://www.youtube-nocookie.com http://127.0.0.1:*",
            "style-src 'self' 'unsafe-inline' https://fonts.googleapis.com",
            "font-src 'self' https://fonts.gstatic.com",
            "img-src 'self' data: https:",
            // acc-voice: e' il protocollo Electron che serve i WAV locali dei
            // riferimenti nella release desktop (PIP-211).
            "media-src 'self' data: blob: acc-voice: http://127.0.0.1:5112 http://localhost:5112",
            `connect-src 'self' http://127.0.0.1:5112 http://localhost:5112${isDev ? ' http://127.0.0.1:8080 http://localhost:8080 http://127.0.0.1:9099 http://localhost:9099 http://127.0.0.1:9000 http://localhost:9000 ws://127.0.0.1:9000 ws://localhost:9000 http://127.0.0.1:8787 http://localhost:8787' : ''}${qaEmulatorSources} https://*.googleapis.com https://racercore-diagnostics-ingest.enricosaian.workers.dev https://racercore-mcp.enricosaian.workers.dev https://*.firebaseio.com wss://*.firebaseio.com https://*.firebasedatabase.app wss://*.firebasedatabase.app`,
            // PIP-640: no frame-ancestors here: browsers ignore it in a <meta> CSP and log an error
            // (GitHub Pages cannot send it as a header).
          ].join('; ')
        }
      ],
      script: isDev ? [] : [
        {
          innerHTML: `(() => {
            const queryPath = new URLSearchParams(window.location.search).get('spa-redirect-path')
            const savedPath = window.sessionStorage.getItem('spa-redirect-path')
            const redirectPath = queryPath || savedPath
            if (!redirectPath) return

            window.sessionStorage.removeItem('spa-redirect-path')
            const appBase = ${JSON.stringify(baseURL.replace(/\/$/, ''))}
            window.history.replaceState(null, '', appBase + redirectPath)
          })()`
        }
      ],
      link: [
        { rel: 'icon', type: 'image/x-icon', href: `${baseURL}favicon.ico?v=${iconRevision}` },
        // Google Fonts: Outfit
        ...(desktopBundle ? [] : [{ rel: 'preconnect', href: 'https://fonts.googleapis.com' },
          { rel: 'preconnect', href: 'https://fonts.gstatic.com', crossorigin: '' as const },
        // PIP-640: loaded without blocking the first paint (text shows in the fallback font, then swaps).
        {
          rel: 'stylesheet',
          href: 'https://fonts.googleapis.com/css2?family=Outfit:wght@400;500;600;700&display=swap',
          media: 'print',
          onload: "this.media='all'"
        }])
      ]
    }
  },

  // === CSS GLOBALE ===
  css: [
    '~/assets/scss/main.scss',
    // Storybook too (Opus 17/12): the reference images must use the app's own local fonts, not a system fallback
    ...(desktopBundle || storybook ? ['~/assets/scss/_desktop-fonts.scss'] : [])
  ],

  vite: {
    // All clients must read and maintain the same boards, even on a clean build machine.
    define: {
      'import.meta.env.VITE_ACC_RANKING_SPARK': JSON.stringify('1'),
      'import.meta.env.VITE_ACC_RANKING_PROJECTION': JSON.stringify('0')
    },
    ...(storybook ? { cacheDir: 'node_modules/.cache/vite-storybook' } : {}),
    optimizeDeps: {
      // chartjs-plugin-zoom imports the CommonJS-only hammerjs package. Keep
      // discovery constrained, but pre-bundle these explicit dependencies in
      // dev so SessionDetailPage can be loaded through client-side routing.
      noDiscovery: true,
      include: standingsSmokeWithoutOptimizeDeps ? [] : ['chartjs-plugin-zoom', 'hammerjs']
    },
    server: {
      watch: {
        ignored: ignoredRuntimePaths
      }
    },
    // Owner 09/12 (PIP-783, item 12): the online site loaded one 1.37 MB entry with Firebase inside. Firebase goes in
    // its own chunk, fetched in parallel and kept in the browser cache across releases (it changes only when the
    // library is updated). The desktop bundle, read from disk, keeps its layout.
    ...(desktopBundle ? {} : {
      build: {
        rollupOptions: {
          output: {
            manualChunks(id: string) {
              if (/[\\/]node_modules[\\/](?:firebase|@firebase)[\\/]/.test(id)) return 'firebase'
              return undefined
            }
          }
        }
      }
    })
  },

  nitro: {
    preset: 'static',
    watchOptions: {
      ignored: ignoredRuntimePaths
    },
    ...(!isDev && staticPublicDir ? {
      output: {
        // Optional release target. Keep normal builds in Nuxt/Nitro's default
        // output folder so Windows does not try to clean the repo docs folder.
        publicDir: staticPublicDir
      }
    } : {}),
    hooks: {
      async compiled(nitro) {
        if (process.platform !== 'win32') {
          return
        }

        await patchWindowsNitroPrerenderImports(join(nitro.options.buildDir, 'prerender'))
      }
    }
  }
})
