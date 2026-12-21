// PIP-809 (21/12): every story on Racer Core's dark page, in the catalog's order (Introduzione, Basi, Componenti,
// Pattern, Grafici, Racing, Overlay e HUD, Pagine), with an automatic documentation page per component.
import { themes } from 'storybook/theming'

export default {
  tags: ['autodocs'],
  parameters: {
    backgrounds: { options: { pagina: { name: 'Pagina', value: '#0a0a0f' } } },
    docs: { theme: themes.dark },
    options: {
      storySort: { order: ['Introduzione', 'Basi', 'Componenti', 'Pattern', 'Grafici', 'Racing', 'Overlay e HUD', 'Pagine', 'Storico'] },
    },
  },
  initialGlobals: { backgrounds: { value: 'pagina' } },
}
