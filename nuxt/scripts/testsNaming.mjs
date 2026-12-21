// Review 21/12 evening: a file read by its path (public/azione/azione.js, a component read as text) has no import edge,
// so `vitest related` cannot find its tests - and a deleted file cannot be passed to it at all. Its tests name it.
import { readdirSync, readFileSync } from 'node:fs'
import { basename, join } from 'node:path'

const READS_FOLDERS = /\breaddirSync\(|\bglobSync\(|import\.meta\.glob/
const READS_TEXT = /\breadFileSync\(|\breadFile\(|\?raw\b/

/**
 * Test files (from the nuxt root) that may read one of these paths (from the nuxt root): those that name the path;
 * those that read files as text and name the file (each spells the folder its own way); and, always, those that read
 * whole folders (four today).
 */
export function testsNaming(root, paths) {
  if (!paths.length) return []
  const files = paths.map(p => basename(p))
  return readdirSync(join(root, 'tests'), { recursive: true }).map(f => `tests/${String(f).replaceAll('\\', '/')}`)
    .filter(f => f.endsWith('.test.ts')).filter((f) => {
      const src = readFileSync(join(root, f), 'utf8')
      return READS_FOLDERS.test(src) || paths.some(p => src.includes(p)) || (READS_TEXT.test(src) && files.some(n => src.includes(n)))
    })
}
