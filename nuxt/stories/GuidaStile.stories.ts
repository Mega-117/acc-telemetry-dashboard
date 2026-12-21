import scss from '../app/assets/scss/_variables.scss?raw'
import { missingGroups, parseTokens, REQUIRED_GROUPS, unresolvedTokens } from './styleTokens'

// The style guide of Racer Core: every value comes from _variables.scss, nothing is copied here.
export default { title: 'Storico/Variabili Sass del tema precedente', tags: ['!autodocs'] }

const tokens = parseTokens(scss)
const missing = [...missingGroups(tokens), ...unresolvedTokens(tokens).map(name => `${name} (valore non disegnabile)`)]

export const Tutti = {
  render: () => ({
    setup: () => ({ groups: REQUIRED_GROUPS, tokens, missing }),
    template: `
      <div style="font-family: var(--font-primary, sans-serif); color: var(--text-primary, #fff); padding: 16px">
        <p v-if="missing.length" data-test="missing" style="color: var(--accent-danger)">Mancano: {{ missing.join(', ') }}</p>
        <section v-for="g in groups" :key="g" style="margin-bottom: 24px">
          <h3 style="text-transform: capitalize">{{ g }}</h3>
          <div style="display: grid; grid-template-columns: repeat(auto-fill, minmax(220px, 1fr)); gap: 12px">
            <div v-for="t in tokens.filter(x => x.group === g)" :key="t.name" data-test="token">
              <div v-if="g === 'colori'" :style="{ height: '40px', borderRadius: '6px', background: t.value }" />
              <div v-else-if="g === 'spaziature'" :style="{ height: '12px', width: t.value, background: 'var(--theme-accent)' }" />
              <div v-else-if="g === 'dimensioni del testo'" :style="{ fontSize: t.value }">Aa 1:29.432</div>
              <div v-else-if="g === 'pesi'" :style="{ fontWeight: t.value }">Aa 1:29.432</div>
              <div v-else-if="g === 'font'" :style="{ fontFamily: t.value }">Racer Core 1:29.432</div>
              <div v-else-if="g === 'raggi'" :style="{ height: '40px', borderRadius: t.value, border: '2px solid var(--theme-accent)' }" />
              <div v-else-if="g === 'ombre'" :style="{ height: '40px', borderRadius: '6px', boxShadow: t.value, background: 'var(--bg-card)' }" />
              <code style="font-size: 12px">\${{ t.name }}: {{ t.value }}</code>
            </div>
          </div>
        </section>
      </div>`,
  }),
}
