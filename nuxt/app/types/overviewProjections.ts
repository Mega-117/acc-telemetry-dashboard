export interface OverviewTrackProjection {
  id: string
  name: string
  image: string
  lastSession: string | null
  bestQualy: string
  bestQualyGrip: string | null
  bestRace: string
  bestRaceGrip: string | null
  bestAvgRace: string
  bestAvgRaceGrip: string | null
}

export interface OverviewCarProjection {
  rawName: string | null
  displayName: string
  lastUsedDate: string
}

export interface OverviewActivityDataPoint {
  date?: string
  dateLabel?: string
  day: string
  practice: number
  qualify: number
  race: number
  other?: number
}

import type { OverviewSessionPerformance } from '~/services/projections/overviewLastSession'

export interface OverviewProjection {
  performanceColumns?: { label: string; best: string; session: string; grip?: string | null }[]
  otherActivity?: { minutes: number; sessions: number }
  lastSession?: OverviewSessionPerformance | null
  lastCar: OverviewCarProjection
  lastTrack: OverviewTrackProjection | null
  previousTrack: OverviewTrackProjection | null
  activity7d: OverviewActivityDataPoint[]
  /** PIP-797 (owner 13/12): games other than ACC count sessions per day, not hours. */
  activitySessions7d?: OverviewActivityDataPoint[]
  activityTotals: {
    practice: { minutes: number; sessions: number }
    qualify: { minutes: number; sessions: number }
    race: { minutes: number; sessions: number }
  }
}
