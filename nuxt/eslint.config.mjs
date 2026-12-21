// eslint.config.mjs — Flat Config (ESLint 9+)
// Nuxt FE / Vue 3 + TypeScript
//
// Obiettivo qualità (Phase 3):
//   - max-lines a 550 per .vue (training-overlay.vue è a 531), target definitivo 300
//   - max-lines a 400 per .ts (nuovi composables Phase 3 ≤ 130 righe)
//   - TypeScript strict già attivo via tsconfig → solo regole @typescript-eslint
//     senza duplicare i controlli del compilatore
//   - Regole type-aware abilitate tramite TypeScript Project Service
//
// Progressione soglie:
//   Phase 1: .vue 900 / .ts 400
//   Phase 2: .vue 700 / .ts 400
//   Phase 3: .vue 550 / .ts 400
//   Phase 4: .vue 550 / .ts 400 (nuovi file estratti ≤ 350 righe)
//   Phase 5 (target): .vue 300 / .ts 300

import pluginVue from 'eslint-plugin-vue'
import tsParser from '@typescript-eslint/parser'
import tsPlugin from '@typescript-eslint/eslint-plugin'
import vueParser from 'vue-eslint-parser'

/** @type {import('eslint').Linter.Config[]} */
export default [
  // ── Global ignores ───────────────────────────────────────────────────────────
  {
    ignores: [
      'node_modules/**',
      'dist/**',
      '.nuxt/**',
      '.nuxt-check/**',
      '.nuxt-storybook/**',
      '.output/**',
      'coverage/**',
      'public/**',
      '*.config.mjs',        // questo file stesso
      'scripts/**',
    ],
  },

  // ── Vue SFC — eslint-plugin-vue (recommended) ────────────────────────────────
  ...pluginVue.configs['flat/recommended'],
  {
    files: ['app/**/*.vue'],
    languageOptions: {
      parser: vueParser,
      parserOptions: {
        parser: tsParser,
        sourceType: 'module',
        extraFileExtensions: ['.vue'],
      },
    },
    plugins: {
      '@typescript-eslint': tsPlugin,
    },
    rules: {
      // ── Dimensioni file ──────────────────────────────────────────────────
      // Phase-3 budget: 550 righe (training-overlay.vue è a 531).
      // TODO: abbassare a 300 nella fase 4 dopo split template residuo
      'max-lines': ['error', { max: 550, skipBlankLines: true, skipComments: true }],

      // ── Qualità Vue ──────────────────────────────────────────────────────
      'vue/multi-word-component-names': 'warn',
      'vue/no-unused-vars': 'error',
      'vue/no-v-html': 'warn',
      'vue/require-v-for-key': 'error',
      'vue/no-use-v-if-with-v-for': 'error',
      'vue/component-api-style': ['warn', ['script-setup', 'composition']],

      // Keep TypeScript escape hatches visible inside <script setup> blocks.
      '@typescript-eslint/no-explicit-any': 'error',

      // ── Stile: spento (PIP-591/PIP-132, 23/10/2026) ───────────────────────
      // Le regole di sola formattazione del template producevano ~8.700 avvisi senza trovare bug;
      // il loro autofix riscriveva 13.000 righe, rompeva i test che cercano il markup nel sorgente e
      // inseriva spazi visibili nei contenuti inline. Il lint controlla la correttezza, non lo stile.
      'vue/html-indent': 'off',
      'vue/max-attributes-per-line': 'off',
      'vue/singleline-html-element-content-newline': 'off',
      'vue/multiline-html-element-content-newline': 'off',
      'vue/html-closing-bracket-newline': 'off',
      'vue/html-closing-bracket-spacing': 'off',
      'vue/first-attribute-linebreak': 'off',
      'vue/html-self-closing': 'off',
      'vue/attributes-order': 'off',
    },
  },

  // Pagine e layout Nuxt prendono il nome dalla route: niente nomi composti forzati.
  {
    files: ['app/pages/**/*.vue', 'app/layouts/**/*.vue', 'app/app.vue', 'app/error.vue'],
    rules: { 'vue/multi-word-component-names': 'off' },
  },

  // ── TypeScript (composables, stores, services, utils) ────────────────────────
  {
    files: ['app/**/*.ts'],
    languageOptions: {
      parser: tsParser,
      parserOptions: {
        sourceType: 'module',
        projectService: true,
        tsconfigRootDir: import.meta.dirname,
      },
    },
    plugins: {
      '@typescript-eslint': tsPlugin,
    },
    rules: {
      // ── Dimensioni file ──────────────────────────────────────────────────
      // Composables / services max 400 righe
      'max-lines': ['error', { max: 400, skipBlankLines: true, skipComments: true }],

      // ── TypeScript base (non type-aware) ──────────────────────────────────
      '@typescript-eslint/no-explicit-any': 'error',
      '@typescript-eslint/no-unused-vars': ['error', { argsIgnorePattern: '^_' }],
      '@typescript-eslint/consistent-type-imports': ['warn', { prefer: 'type-imports' }],
      '@typescript-eslint/no-non-null-assertion': 'warn',

      // ── TypeScript type-aware (richiedono project: tsconfig.json) ─────────
      '@typescript-eslint/no-floating-promises': 'warn',
      '@typescript-eslint/await-thenable': 'warn',
      '@typescript-eslint/no-misused-promises': 'warn',

      // ── Sicurezza base ───────────────────────────────────────────────────
      'no-console': ['warn', { allow: ['warn', 'error'] }],
      'no-debugger': 'error',
    },
  },

  // ── Test files — parser TS + regole rilassate ─────────────────────────────────
  // NB: senza questo languageOptions, i test .ts venivano parsati col parser JS
  // di default → "Parsing error: Unexpected token" su type annotations/as/generics.
  // Niente `project:` qui: i test non sono nell'include del tsconfig, quindi si
  // evita il parsing type-aware (che richiederebbe il progetto) e si fa solo
  // l'analisi sintattica — sufficiente a lintarli davvero.
  {
    files: ['tests/**/*.ts', 'tests/**/*.spec.ts', 'tests/**/*.test.ts'],
    languageOptions: {
      parser: tsParser,
      parserOptions: {
        sourceType: 'module',
      },
    },
    plugins: {
      '@typescript-eslint': tsPlugin,
    },
    rules: {
      'max-lines': 'off',
      '@typescript-eslint/no-explicit-any': 'off',
      // I test definiscono componenti finti nello stesso file.
      'vue/one-component-per-file': 'off',
    },
  },

  // ── PIP-794: simulators in watertight compartments ─────────────────────────────
  // A shared page never asks "is this iRacing / LMU?": each game declares what it has in its own module
  // (app/simulators/<game>/module.ts) and the pages ask the registry.
  {
    files: ['app/**/*.ts', 'app/**/*.vue'],
    ignores: ['app/simulators/**'],
    rules: {
      'no-restricted-syntax': ['error',
        { selector: "BinaryExpression[operator=/^[!=]==?$/] > Literal[value=/^(iracing|lmu)$/]",
          message: 'PIP-794: no game check in shared code; declare it in the game module (app/simulators/<game>/module.ts).' },
        { selector: "CallExpression[callee.property.name='startsWith'] > Literal[value=/^(iracing|lmu)_/]",
          message: 'PIP-794: local sessions are routed by the registry (localSimulatorForSession).' },
        { selector: "SwitchCase > Literal[value=/^(iracing|lmu)$/]",
          message: 'PIP-794: no game switch in shared code; declare it in the game module.' },
        { selector: "CallExpression[callee.property.name='includes'] Literal[value=/^(iracing|lmu)$/]",
          message: 'PIP-794: no game list in shared code; ask the registry.' },
      ],
    },
  },
  // The same in the templates of shared components (v-if="game === 'iracing'"), Sol 13/12.
  {
    files: ['app/**/*.vue'],
    ignores: ['app/simulators/**'],
    rules: {
      'vue/no-restricted-syntax': ['error',
        { selector: "BinaryExpression[operator=/^[!=]==?$/] > Literal[value=/^(iracing|lmu)$/]",
          message: 'PIP-794: no game check in shared templates; declare it in the game module.' },
      ],
    },
  },
]
