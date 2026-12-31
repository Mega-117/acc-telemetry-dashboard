import { afterEach, expect, it, vi } from 'vitest'

afterEach(() => {
  vi.unstubAllEnvs()
  vi.unstubAllGlobals()
  vi.resetModules()
})

it.each(['development','production','desktop'])('keeps Spark reads and writes in %s without local flags', async target => {
  vi.stubGlobal('defineNuxtConfig', (config: unknown) => config)
  vi.stubEnv('NODE_ENV', target === 'development' ? target : 'production')
  vi.stubEnv('ACC_DESKTOP_BUNDLE', target === 'desktop' ? '1' : '0')
  vi.stubEnv('VITE_ACC_RANKING_SPARK', undefined)
  vi.stubEnv('VITE_ACC_RANKING_PROJECTION', undefined)
  const { default: config } = await import('../../nuxt.config')
  expect(config.vite?.define).toMatchObject({
    'import.meta.env.VITE_ACC_RANKING_SPARK': JSON.stringify('1'),
    'import.meta.env.VITE_ACC_RANKING_PROJECTION': JSON.stringify('0')
  })
})