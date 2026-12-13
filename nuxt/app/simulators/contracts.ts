// PIP-794 (owner 13/12): simulators in watertight compartments. Each game declares here what it has and how its
// data is read and shown; shared pages ask the registry, never `=== 'game'`. A game the registry does not know is
// never taken for ACC. Plan: docs/wiki/research/2026-12-13-lmu-e-compartimenti-stagni.md (root repo).

import type { LocalGameAccess } from '~/services/telemetry/lapSources'

/** The sections (top tabs) of the app. */
export type SectionId = 'panoramica' | 'sessioni' | 'piste' | 'pitwall' | 'spotter' | 'hud' | 'dati'
export const ALL_SECTIONS: readonly SectionId[] = ['panoramica', 'sessioni', 'piste', 'pitwall', 'spotter', 'hud', 'dati']

/** A session's meta as the list shows it (only the fields the presentation reads). */
export interface SessionMetaView { track?: string | null, trackVariant?: string | null, car?: string | null }
export interface SummaryView { lapsValid?: number | null, bestLap?: number | null, best_qualy_ms?: number | null, best_race_ms?: number | null }

export interface SimulatorModule {
  id: string
  /** Short name (selector, labels) and full name. */
  label: string
  name: string
  experimental: boolean
  logo: string | null
  /** always: offered to everybody; withLocalData: only on a PC that holds this game's sessions. */
  visibility: 'always' | 'withLocalData'
  /** The tabs this game has. */
  sections: readonly SectionId[]
  /** cloud: the app's session store (ACC, EVO); local: read from this PC through Electron (private games). */
  sessionSource: 'cloud' | 'local'
  /** Local games: the prefix of their session ids (e.g. `iracing_`), which routes a detail to their own page. */
  localSessionPrefix?: string
  /** Local games: how their sessions and laps are read from this PC (PIP-796). */
  local?: LocalGameAccess
  presentation: {
    track(meta: SessionMetaView): string
    car(meta: SessionMetaView): string
    /** Show the best lap in the list also without laps known valid (games whose files carry no validity). */
    bestWithoutValidLaps: boolean
  }
  /** Qualifying and race bests of the list from the session's summary; null: the game has no own rule. */
  timing?(summary: SummaryView): { qualyMs: number | null, raceMs: number | null }
  /** PIP-795: where a local game's detail page finds its own words (desktopOnly, missing, validityNote, edgesNote). */
  detailTexts?: string
}
