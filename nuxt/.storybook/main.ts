// PIP-805 (17/12): Storybook runs inside `npm run storybook` (nuxt dev with RACERCORE_STORYBOOK=1, port 3600),
// at http://localhost:3600/_storybook/ ; its MCP for the AI at http://localhost:3600/_storybook/mcp
import type { StorybookConfig } from '@storybook-vue/nuxt'

const config: StorybookConfig = {
  stories: ['../stories/**/*.stories.ts'],
  addons: ['@storybook/addon-mcp'],
  framework: { name: '@storybook-vue/nuxt', options: {} },
}
export default config
