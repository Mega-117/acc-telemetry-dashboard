import type { PartialDictionary } from '../types'

export default {
  nav: {
    overview: 'OVERVIEW',
    sessions: 'SESSIONS',
    tracks: 'TRACKS',
    pitwall: 'PITWALL',
    spotter: 'SPOTTER',
    hud: 'HUD',
    data: 'DATA',
    back: 'Back',
  },
  userMenu: {
    profile: 'Profile',
    settings: 'Settings',
    report: 'Report a problem',
    discord: 'Discord',
    tutorial: 'Tutorial',
    logout: 'Log out',
  },
  tutorial: {
    eyebrow: 'Assetto Corsa Competizione',
    title: 'Tutorial',
    close: 'Close',
    play: 'Watch the video',
    openYoutube: 'Open on YouTube',
    videos: {
      overview: { title: 'Racer Core at a glance', text: 'What the app does: on-track HUDs, sessions and telemetry, Pitwall and setup automations.' },
      controlK: { title: 'The Ctrl+K panel', text: 'Opens with Ctrl+K or from the wheel. In the pits and the pause menu it shows every command; in the car it stays compact.' },
      pressureEstimate: { title: 'Pressure estimate', text: 'From the pause menu in the pits or on the grid: reads the setup, estimates the cold pressures that reach the hot target and sets them.' },
      pressureCorrect: { title: 'Pressure correction', text: 'After three full laps in the stint it compares the hot pressures with the target and corrects the setup.' },
      fuel: { title: 'Fuel', text: 'Sets the fuel for the minutes you want to drive or for the whole session, with one reserve lap.' },
      engineer: { title: 'Proposal and Pitwall', text: 'On the grid it proposes compound, pressures, ducts and fuel and sets them; in the race it prepares the stop in the MFD.' },
    },
  },
  language: {
    title: 'Language',
    hint: 'Language of the app and the website.',
    label: 'Language',
  },
  settings: {
    title: 'Settings',
    subtitle: 'Customise the app and the controls of your rig.',
    sections: 'Settings sections',
    commands: 'Controls',
    startup: 'Startup',
    intro: 'Introduction',
    language: 'Language',
  },
  topBar: {
    user: 'User',
    roleTools: 'Restricted tools',
    devTools: 'Developer tools (admin only, local)',
    adminCockpit: 'Admin cockpit',
    myDrivers: 'My drivers',
  },
} satisfies PartialDictionary
