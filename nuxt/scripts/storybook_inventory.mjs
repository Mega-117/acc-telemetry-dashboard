#!/usr/bin/env node
// PIP-805, list 18/12 point 7 (decision D1): the components the real pages show, found from the pages themselves -
// so Storybook covers the views the pilot sees, not only the base widgets.
//   node scripts/storybook_inventory.mjs [--json out.json] [--top 15]
// Pages: app/pages/**/*.vue (dev-*, admin*, test-* and overlay surfaces counted apart). A component is reached when a
// page (or a component it reaches) uses its tag - Nuxt auto-import names (folder prefix + file name) or an explicit
// import. Covered = imported by a stories/*.stories.ts file.
import { readFileSync, readdirSync, statSync, writeFileSync } from 'node:fs'
import { join, relative, basename, dirname, sep } from 'node:path'
import { fileURLToPath } from 'node:url'

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..')
const APP = join(ROOT, 'app')

function walk(dir, out = []) {
  for (const name of readdirSync(dir)) {
    const p = join(dir, name)
    if (statSync(p).isDirectory()) walk(p, out)
    else out.push(p)
  }
  return out
}

const pascal = (s) => s.split(/[-_.\s]/).filter(Boolean).map(w => w[0].toUpperCase() + w.slice(1)).join('')

/** Nuxt's auto-import name: folder segments then the file name, without repeating a prefix the file already has. */
export function autoName(file, componentsDir) {
  const rel = relative(componentsDir, file).replace(/\.vue$/, '').split(sep)
  const base = pascal(rel.pop())
  let prefix = rel.map(pascal).join('')
  if (prefix && base.startsWith(prefix)) prefix = ''
  // Nuxt drops a folder segment the file name already starts with (components/ui/UiCard -> UiCard)
  for (const seg of rel.map(pascal)) if (base.startsWith(seg)) prefix = prefix.replace(seg, '')
  return prefix + base
}

const kebab = (s) => s.replace(/([a-z0-9])([A-Z])/g, '$1-$2').toLowerCase()

export function inventory(appDir = APP, storiesDir = join(ROOT, 'stories')) {
  const componentsDir = join(appDir, 'components')
  const components = walk(componentsDir).filter(f => f.endsWith('.vue'))
  const byName = new Map()
  for (const f of components) {
    byName.set(autoName(f, componentsDir), f)
    byName.set(basename(f, '.vue'), byName.get(basename(f, '.vue')) || f)
  }
  const used = (file) => {
    const text = readFileSync(file, 'utf8')
    const out = new Set()
    // explicit imports of .vue files
    for (const m of text.matchAll(/import\s+(\w+)\s+from\s+['"]([^'"]+\.vue)['"]/g)) {
      const target = m[2].startsWith('~/') ? join(appDir, m[2].slice(2)) : m[2].startsWith('.') ? join(dirname(file), m[2]) : null
      if (target) out.add(target)
    }
    // tags in the template (PascalCase or kebab-case), resolved through the auto-import names
    const template = (text.match(/<template[\s\S]*<\/template>/) || [''])[0]
    for (const m of template.matchAll(/<([A-Z][A-Za-z0-9]+|[a-z][a-z0-9]*(?:-[a-z0-9]+)+)[\s/>]/g)) {
      const name = /^[A-Z]/.test(m[1]) ? m[1] : pascal(m[1])
      const hit = byName.get(name) || byName.get(name.replace(/^Lazy/, ''))
      if (hit) out.add(hit)
    }
    return [...out].filter(f => components.includes(f))
  }
  // (Opus 19/12) the layout and app.vue are shown on every page too (top bar, tabs, login, notifications)
  const pages = [...walk(join(appDir, 'pages')).filter(f => f.endsWith('.vue')),
    ...walk(join(appDir, 'layouts')).filter(f => f.endsWith('.vue')), join(appDir, 'app.vue')]
  // dev, admin and coach screens are not the pilot's (Opus 19/12: piloti/* is the coach's)
  const devPage = (f) => /[\\/](dev[-.]|admin|test-|.*overlay|hud\.vue|spotter-audio|runtime-bootstrap|piloti[\\/]|coach)/.test(relative(appDir, f))
  const reach = new Map()   // component -> set of pilot pages that show it
  for (const page of pages) {
    if (devPage(page)) continue
    const seen = new Set()
    const queue = used(page)
    while (queue.length) {
      const c = queue.shift()
      if (seen.has(c)) continue
      seen.add(c)
      if (!reach.has(c)) reach.set(c, new Set())
      reach.get(c).add(relative(appDir, page).replaceAll('\\', '/'))
      queue.push(...used(c))
    }
  }
  const storyText = walk(storiesDir).filter(f => /\.stories\.ts$/.test(f)).map(f => readFileSync(f, 'utf8')).join('\n')
  const rows = [...reach.entries()].map(([file, pagesSet]) => {
    const rel = relative(appDir, file).replaceAll('\\', '/')
    return { component: rel, name: autoName(file, componentsDir), pages: [...pagesSet].sort(), covered: storyText.includes(rel.replace(/^components\//, '')) }
  }).sort((a, b) => b.pages.length - a.pages.length || a.component.localeCompare(b.component))
  return { pilotPages: pages.filter(p => !devPage(p)).length, components: rows.length,
    covered: rows.filter(r => r.covered).length, rows }
}

if (process.argv[1] && fileURLToPath(import.meta.url) === process.argv[1]) {
  const args = process.argv.slice(2)
  const top = Number(args[args.indexOf('--top') + 1]) || 15
  const result = inventory()
  console.log(`pagine del pilota ${result.pilotPages}, componenti mostrati ${result.components}, con una storia ${result.covered}`)
  for (const r of result.rows.slice(0, top)) {
    console.log(`${r.covered ? 'storia' : '  -   '}  ${String(r.pages.length).padStart(2)} pagine  ${r.component}`)
  }
  const out = args.indexOf('--json')
  if (out >= 0) writeFileSync(args[out + 1], JSON.stringify(result, null, 2))
}
