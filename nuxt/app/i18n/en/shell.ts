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
      trailer: { title: 'Racer Core at a glance', text: 'The trailer: pressures and fuel from the wheel, with the Ctrl+K panel, without leaving the game.' },
      pressureEstimate: { title: 'Pressures before going out', text: 'Pressure estimate from the pit menu or on the grid: reads the setup and sets the cold pressures that reach the hot target, no laps needed.' },
      pressureCorrect: { title: 'Pressures after three laps', text: 'Pressure correction: after three full laps it compares the hot pressures with the target and corrects the setup in one click.' },
      fuelMinutes: { title: 'Fuel by minutes', text: 'Say how many minutes you want to drive and the app works out and sets the litres, with one reserve lap.' },
      fuelRace: { title: 'Fuel for the race', text: 'From the grid, in one click, the fuel for the whole race.' },
      pitwall: { title: 'Pitwall', text: 'Your pit crew follows you live: a teammate watches the race and prepares your stop.' },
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
