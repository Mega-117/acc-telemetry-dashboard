// User 28/11: the tutorial window (user menu > Tutorial), ACC only. One source for the six videos.
// Until the user sends the six links, every entry plays the Racer Core trailer (landing, pgC4Z8FYOr8).
export const TRAILER_ID = 'pgC4Z8FYOr8'

export interface TutorialVideo {
  /** i18n key under tutorial.videos */
  key: 'overview' | 'controlK' | 'pressureEstimate' | 'pressureCorrect' | 'fuel' | 'engineer'
  /** YouTube video id (11 characters) */
  youtubeId: string
}

export const TUTORIAL_VIDEOS: readonly TutorialVideo[] = Object.freeze([
  { key: 'overview', youtubeId: TRAILER_ID },
  { key: 'controlK', youtubeId: TRAILER_ID },
  { key: 'pressureEstimate', youtubeId: TRAILER_ID },
  { key: 'pressureCorrect', youtubeId: TRAILER_ID },
  { key: 'fuel', youtubeId: TRAILER_ID },
  { key: 'engineer', youtubeId: TRAILER_ID },
])

const ID = /^[A-Za-z0-9_-]{11}$/

/** The privacy-enhanced player (no cookies until play), as on the landing; autoplay after the click. */
export function tutorialEmbedUrl(id: string): string | null {
  return ID.test(id) ? `https://www.youtube-nocookie.com/embed/${id}?autoplay=1&rel=0&modestbranding=1&playsinline=1` : null
}

export function tutorialThumbnailUrl(id: string): string | null {
  return ID.test(id) ? `https://i.ytimg.com/vi/${id}/hqdefault.jpg` : null
}

export function tutorialWatchUrl(id: string): string | null {
  return ID.test(id) ? `https://www.youtube.com/watch?v=${id}` : null
}
