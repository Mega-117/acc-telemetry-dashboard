import type { PartialDictionary } from '../types'

export default {
  overlays: {
    waiting: 'waiting',
    tyres: 'Tyres',
    tabTyres: 'TYRES',
    tabDamage: 'DAMAGE',
    staleData: 'Data not updated',
    standingsWaiting: 'Waiting for session data',
    trackmapCircleUnsupported: 'Track outline not available: circle view',
      infoHud: { rows: { stint: 'Stint', fuelLeft: 'Fuel Left', grip: 'Grip', optimal: 'Optimal', best: 'Best', damage: 'Damage' } },
    dashboardHud: {
      aria: 'Dashboard',
      spectatorAria: 'Dashboard of the observed driver',
      unavailableAria: 'Data not available for the observed driver',
      // PIP-671: state tag at the bottom of the TC/ABS box (intervention) or of the box being changed.
      aidActive: 'ACTIVE',
      aidAdjust: 'ADJUST',
    },
    tyreRace: {
      set: 'SET',
      damage: 'DMG',
    },
    weather: {
      unavailable: 'Weather forecast not available',
      noData: 'Weather data not available',
      now: 'Now',
      forecast: 'ACC forecast in {minutes} game minutes',
      rain0: 'No rain',
      rain1: 'Drizzle',
      rain2: 'Light rain',
      rain3: 'Medium rain',
      rain4: 'Heavy rain',
      rain5: 'Thunderstorm',
    },
    slip: {
      limit: 'LIMIT',
      sliding: 'SLIDE',
      wheelspin: 'SPIN',
      lockup: 'LOCK',
    },
    sectors: {
      unavailable: 'Sectors not available',
      title: 'SECTORS',
      titleLastLap: 'SECTORS · LAST LAP',
      previous: 'prev',
      best: 'best',
      lastLap: 'LAST LAP',
      // Lowercase link word between the title and the bold reference word.
      versus: 'vs',
    },
    trainingHud: {
      muted: 'MUTED',
      saving: 'saving…',
      readyNext: 'Ready for the next step',
      autoAdvance: 'Next in {seconds}s — click to stay',
      confirmStop: 'Confirm stop',
      confirmStopHint: 'Ctrl+Alt+S or Ctrl+N confirms · cancels itself after 5s',
    },
  },
} satisfies PartialDictionary
