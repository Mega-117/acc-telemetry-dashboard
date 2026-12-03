// Owner 03/12 (performance): the Dati page re-read every local session every 10 s (35-66 files, a Python
// summary pass of 0.4-0.55 s each time, 0 files ever changed in 2,003 runs). It now asks first for the few
// newest own files (name, time, size, read by the file helper) and reloads only when that list changed:
// the logger rewrites the running session at every lap, so a new lap still changes it.

export interface LocalFileStamp { name?: unknown; mtime?: unknown; size?: unknown }

/** A stable text for a set of files; null when the list is not usable (then the page reloads as before). */
export function localFilesFingerprint(files: readonly LocalFileStamp[] | null | undefined): string | null {
  if (!Array.isArray(files)) return null
  const parts: string[] = []
  for (const file of files) {
    if (typeof file?.name !== 'string' || !Number.isFinite(file?.mtime) || !Number.isFinite(file?.size)) return null
    parts.push(`${file.name}|${file.mtime}|${file.size}`)
  }
  return parts.sort().join('\n')
}
