// Vitest matches each input against the coverage list and its exclusions.
// Combine only literal relative paths into bounded brace globs. Wildcards and
// exclusions keep their original meaning. Keep the source list readable.
export function batchIncludes(paths) {
  if (!paths || paths.some(p => p.includes('!'))) return paths
  const globs = []
  const literals = []
  const flush = () => {
    if (literals.length > 1) globs.push('{' + literals.join(',') + '}')
    else if (literals.length) globs.push(literals[0])
    literals.length = 0
  }
  for (const name of paths) {
    if (!/^[\w-]+\/[\w./-]+$/.test(name)) {
      flush()
      globs.push(name)
      continue
    }
    literals.push(name)
    if (literals.length === 64) flush()
  }
  flush()
  return globs
}
