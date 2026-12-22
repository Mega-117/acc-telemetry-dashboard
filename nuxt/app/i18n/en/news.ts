import type { PartialDictionary } from '../types'

export default {
  news: {
    version: 'Version {version}',
    title: "What's new",
    intro: 'Meet Sara, the voice that follows you on track, and Box, which prepares your start and pit stops.',
    panelText: 'What changed with version {version}.',
    replay: "See what's new",
    sara: {
      title: 'Sara, on track with you',
      warnLead: 'She warns you by voice:',
      warn: 'stopped cars ahead, pit exit, weather, damage and penalties.',
      stopLead: 'Pit window and stops:',
      stop: 'she tells you when it opens, when to come in and whether the stop counts.',
      sideLead: 'Cars left and right:',
      side: 'turn it on from Ctrl+K, Spotter settings.',
      talkLead: 'Talk to Sara:',
      talk: 'hold the button and see the sentences she understands, such as “Remove the tyres” or “Add ten litres”.',
    },
    box: {
      title: 'Box, start and pit stops',
      gridLead: 'On the grid:',
      grid: 'it works out pressures, ducts and fuel and, if you confirm, writes them in the setup.',
      raceLead: 'In the race:',
      race: 'it suggests the stop. Answer yes or no, by voice or from the wheel, and the pit menu is ready.',
      nowLead: 'Pit now:',
      now: 'one button and the stop is prepared at once.',
    },
    tyres: {
      title: 'Pressures and fuel',
      pressureLead: 'More accurate pressures,',
      pressure: 'dry and wet: track, water, setup and ducts all count.',
      fuelLead: 'Fuel by voice when stopped:',
      fuel: 'for the minutes you want, for the whole session or a full tank.',
    },
    program: {
      title: 'Program',
      updateLead: 'Much faster updates',
      update: 'from the next version.',
      fastLead: 'Faster start and page changes.',
      evoLead: 'Assetto Corsa EVO:',
      evo: 'open the telemetry of the laps driven on this PC.',
      overlayLead: 'Info overlay:',
      overlay: 'stint time and delta stay visible after the stop too.',
    },
  },
} satisfies PartialDictionary
