import { readFileSync } from 'node:fs'
import { expect, it } from 'vitest'
import { isDesktopExcludedRoute, removeDesktopExcludedPages, removeDevServerOnlyPages } from '../../shared/desktopBundleRoutes'

// PIP-817 (owner 23/12): every driver makes references in the Voice Lab - the 15/12 exclusion is superseded
it('excludes developer tools, keeps the Voice Lab and the product pages', () => {
  // PIP-786 (owner 06/12): the Box panel gallery (fake data) only in development, never in the installer
  for (const path of ['/dev', '/dev-firebase', '/dev-rebuild', '/dev-cleanup', '/dev-data-audit', '/dev-upload', '/dev-telemetry-compare', '/dev-box-panel']) {
    expect(isDesktopExcludedRoute(path)).toBe(true)
  }
  for (const path of ['/dev-voice-lab', '/spotter', '/panoramica', '/developer', '/hud', '/']) {
    expect(isDesktopExcludedRoute(path)).toBe(false)
  }
})

it('removes excluded pages in place from the Nuxt page list', () => {
  const pages = [{ path: '/' }, { path: '/dev' }, { path: '/dev-voice-lab' }, { path: '/dev-firebase' }, { path: '/hud' }]
  removeDesktopExcludedPages(pages)
  expect(pages.map(page => page.path)).toEqual(['/', '/dev-voice-lab', '/hud'])
})

it('applies the exclusion only to the desktop bundle build', () => {
  const config = readFileSync(new URL('../../nuxt.config.ts', import.meta.url), 'utf8')
  expect(config).toMatch(/desktopBundle \? \{ hooks: \{ 'pages:extend': removeDesktopExcludedPages \} \} : \{\}/)
})

it('owner 06/12 (PIP-786): the Box panel gallery exists only on the dev server - every build drops it, the online site too', () => {
  const left = (desktop: boolean) => {
    const pages = [{ path: '/' }, { path: '/dev-box-panel' }, { path: '/dev-voice-lab' }, { path: '/hud' }]
    removeDevServerOnlyPages(pages, desktop)
    return pages.map(page => page.path)
  }
  expect(left(false)).toEqual(['/', '/hud'])                       // online: no Voice Lab, nothing could be saved
  expect(left(true)).toEqual(['/', '/dev-voice-lab', '/hud'])
  const config = readFileSync(new URL('../../nuxt.config.ts', import.meta.url), 'utf8')
  // not tied to the desktop bundle: any build that is not the dev server
  expect(config).toMatch(/\.\.\.\(isDev \? \{\} : \{ hooks: \{ 'pages:extend': \(pages[^)]*\) => \{\s*removeDevServerOnlyPages\(pages, Boolean\(desktopBundle\)\)/)
})
