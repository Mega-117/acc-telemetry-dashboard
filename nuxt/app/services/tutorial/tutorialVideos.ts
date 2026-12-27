// User 28/11: the tutorial window (user menu > Tutorial), ACC only. One source for the seven videos of the
// Racer Core YouTube channel (@Racer_Core, public feed read 28/11), in the order a new driver needs them.
export const TRAILER_ID = 'pgC4Z8FYOr8'

export interface TutorialVideo {
  /** i18n key under tutorial.videos */
  key: 'trailer' | 'pressureEstimate' | 'pressureCorrect' | 'fuelMinutes' | 'fuelRace' | 'pitwall' | 'pitwallStrategy'
  /** YouTube video id (11 characters) */
  youtubeId: string
}

export const TUTORIAL_VIDEOS: readonly TutorialVideo[] = Object.freeze([
  { key: 'trailer', youtubeId: TRAILER_ID },
  { key: 'pressureEstimate', youtubeId: '-Eo0fR5qLX4' },
  { key: 'pressureCorrect', youtubeId: 'u4qdW_ohO2U' },
  { key: 'fuelMinutes', youtubeId: 'ZjH-vIw0o7w' },
  { key: 'fuelRace', youtubeId: '_SYVy6mHl_4' },
  { key: 'pitwall', youtubeId: 'TreVrN-LSRA' },
  { key: 'pitwallStrategy', youtubeId: '4RA62eS3rTY' },
])

const ID = /^[A-Za-z0-9_-]{11}$/

/** The privacy-enhanced player (no cookies until play), as on the landing; autoplay after the click. */
export function tutorialEmbedUrl(id: string): string | null {
  return ID.test(id) ? `https://www.youtube-nocookie.com/embed/${id}?autoplay=1&rel=0&enablejsapi=1&playsinline=1` : null
}

export function tutorialThumbnailUrl(id: string): string | null {
  return ID.test(id) ? `https://i.ytimg.com/vi/${id}/hqdefault.jpg` : null
}

export function tutorialWatchUrl(id: string): string | null {
  return ID.test(id) ? `https://www.youtube.com/watch?v=${id}` : null
}
