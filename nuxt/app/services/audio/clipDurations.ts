const FALLBACK_SEC = 1.8
const READ_MS = 300

/** How long a clip lasts, read once from its file; an estimate when it cannot be read in time. */
export function createClipDurations(open: (path: string) => HTMLAudioElement) {
  const known = new Map<string, number>()
  return (path: string): Promise<number> => {
    const seconds = known.get(path)
    if (seconds !== undefined) return Promise.resolve(seconds)
    return new Promise<number>(resolve => {
      const timer = setTimeout(() => resolve(FALLBACK_SEC), READ_MS)
      const estimate = () => { clearTimeout(timer); resolve(FALLBACK_SEC) }
      try {
        const audio = open(path)
        audio.preload = 'metadata'
        audio.addEventListener('loadedmetadata', () => {
          const d = Number.isFinite(audio.duration) && audio.duration > 0 ? audio.duration : FALLBACK_SEC
          known.set(path, d); clearTimeout(timer); resolve(d)
        }, { once: true })
        audio.addEventListener('error', estimate, { once: true })
      } catch { estimate() }
    })
  }
}
