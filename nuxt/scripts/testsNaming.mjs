// Review 21/12 evening: a file read by its path (public/azione/azione.js, a rules file) has no import edge, so
// `vitest related` cannot find its tests - and a deleted file cannot be passed to it at all. Its tests name the path.
import { readdirSync, readFileSync } from 'node:fs'
import { join } from 'node:path'

/** Test files (from the nuxt root) whose text names one of these paths (from the nuxt root). */
export function testsNaming(root, paths) {
  if (!paths.length) return []
  return readdirSync(join(root, 'tests'), { recursive: true }).map(f => `tests/${String(f).replaceAll('\\', '/')}`)
    .filter(f => f.endsWith('.test.ts')).filter((f) => {
      const src = readFileSync(join(root, f), 'utf8')
      return paths.some(p => src.includes(p))
    })
}
