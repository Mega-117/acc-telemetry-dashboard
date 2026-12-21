// Owner 21/12 (harness, PIP-805/809): a change is checked on the stories it can change, not on all 48 x 4 sizes.
// A story file is affected when it changed or when it imports - directly or through other app files (relative and `~/`
// imports) - a changed file. Changes that reach every story (tokens and global styles, the Storybook setup, the check
// itself, the common components that pages place by tag) select everything: never too little.
import { existsSync, readdirSync, readFileSync, statSync } from 'node:fs'
import { dirname, join, relative, resolve, sep } from 'node:path'

const EVERYTHING = [/^app\/assets\//, /^\.storybook\//, /^visual\//, /^playwright\.visual\.config\.ts$/, /^app\/components\/ui\//,
  /^stories\/basi\//, /^app\/app\.vue$/, /^nuxt\.config\.ts$/, /^package(-lock)?\.json$/]
const EXT = ['', '.ts', '.vue', '.mjs', '.js', '/index.ts']

const posix = (p: string) => p.split(sep).join('/')

/** Files a source file imports (relative or `~/` = app/), resolved to paths from the nuxt root. */
export function importsOf(root: string, file: string): string[] {
  const src = readFileSync(join(root, file), 'utf8')
  const out: string[] = []
  // (Fable 21/12) also a bare import, `<style src="./x.css">` and a stylesheet's own @use / @import
  for (const m of src.matchAll(/(?:import|export)\s[^'"]*?from\s*['"]([^'"]+)['"]|import\(\s*['"]([^'"]+)['"]\s*\)|@?\b(?:import|use|forward)\s+['"]([^'"]+)['"]|<style\b[^>]*\ssrc=['"]([^'"]+)['"]/g)) {
    const spec = m[1] ?? m[2] ?? m[3] ?? m[4]!
    const base = /^[~@]\//.test(spec) ? join(root, 'app', spec.slice(2)) : spec.startsWith('.') ? resolve(join(root, dirname(file)), spec) : null
    if (!base) continue
    const hit = EXT.map(e => base + e).find(p => existsSync(p) && statSync(p).isFile())
    if (hit) out.push(posix(relative(root, hit)))
  }
  return out
}

/** Pictures and other files of public/ are named by address, not imported: `/images/a.png`, or `/images/${name}.png`. */
const namesAddress = (src: string, url: string) => src.includes(url) || src.includes(`${url.slice(0, url.lastIndexOf('/') + 1)}\${`)

function storyFiles(root: string, dir = 'stories'): string[] {
  return readdirSync(join(root, dir)).flatMap((n) => {
    const p = `${dir}/${n}`
    return statSync(join(root, p)).isDirectory() ? storyFiles(root, p) : n.endsWith('.stories.ts') ? [p] : []
  })
}

/** The story files to check for these changed files (paths from the nuxt root); null = every story. */
export function affectedStoryFiles(root: string, changed: string[]): string[] | null {
  const files = changed.map(posix).map(f => f.replace(/^nuxt\//, ''))
  if (files.some(f => EVERYTHING.some(re => re.test(f)))) return null
  const wanted = new Set(files)
  const addresses = files.filter(f => f.startsWith('public/')).map(f => f.slice('public'.length))
  const named = (file: string) => {
    if (!addresses.length) return false
    const src = readFileSync(join(root, file), 'utf8')
    return addresses.some(url => namesAddress(src, url))
  }
  const reaches = new Map<string, boolean>()
  const visit = (file: string, path: Set<string>): boolean => {
    if (wanted.has(file)) return true
    if (reaches.has(file)) return reaches.get(file)!
    if (path.has(file)) return false
    path.add(file)
    const hit = named(file) || importsOf(root, file).some(dep => visit(dep, path))
    path.delete(file)
    reaches.set(file, hit)
    return hit
  }
  return storyFiles(root).filter(f => visit(f, new Set()))
}
