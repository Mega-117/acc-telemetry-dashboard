// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { createApp, nextTick, reactive, ref } from 'vue'
import { setLocale } from '~/i18n'
import { useGameContext } from '~/composables/useGameContext'
import VoiceLab from '~/pages/dev-voice-lab.vue'
import script from '~/config/voiceScript.json'
import { buildLapTimeVoiceEntry } from '~/services/overlay/lapTimeAnnouncer'
  it('focuses the editor and drops late batch writes after ACC to EVO and back', async () => {
    await mount('references')
    expect(document.activeElement).toBe(host.querySelector('.point-nav button'))
    await input('.reference-row textarea', 'Frena al nuovo riferimento')
    let release!: (b: Blob) => void
    mocks.runtime.synthesize.mockImplementationOnce(() => new Promise(resolve => { release = resolve }))
    await click('.reference-global-actions', 'Aggiorna audio (1)')
    useGameContext().selectGame('evo')
    useGameContext().selectGame('acc')
    release(new Blob(['late'])); await settle()
    expect(mocks.runtime.saveReferenceWav).not.toHaveBeenCalled()
  })
const mocks = vi.hoisted(() => ({
  auth: {} as any,
  runtime: {
    kokoroReady: vi.fn(), kokoroStart: vi.fn(), readVoicePoints: vi.fn(),
    writeVoicePoints: vi.fn(), saveReferenceWav: vi.fn(), synthesize: vi.fn(),
  },
  lifecycle: {
    enterVoiceLab: vi.fn(), leaveVoiceLab: vi.fn(), beginWork: vi.fn(),
    endWork: vi.fn(), scheduleShutdown: vi.fn(),
  },
  publish: vi.fn(), notify: vi.fn(),
}))
vi.mock('~/composables/useFirebaseAuth', () => ({ useFirebaseAuth: () => mocks.auth }))
vi.mock('~/composables/useAppNotifications', () => ({ useAppNotifications: () => ({ push: mocks.notify }) }))
vi.mock('~/composables/useKokoroVoiceLabLifecycle', () => ({ useKokoroVoiceLabLifecycle: () => mocks.lifecycle }))
vi.mock('~/composables/useVoiceLabRuntime', () => ({ useVoiceLabRuntime: () => mocks.runtime }))
vi.mock('~/services/spotter/trackVoiceReferenceChanges', () => ({ publishTrackVoiceReferencesChanged: mocks.publish }))

const online = { state: 'online', voices: [{ id: 'if_sara' }, { id: 'im_nicola' }] }
const point = {
  id: 'spa-1', track: 'Spa', type: 'braking_reference', normalized_car_position: 0.2,
  label: 'Les Combes', text: 'Frena prima del cartello', speed: 1.15, enabled: true,
  timing_offset_sec: -3, audio_paths: { if_sara: '/sara.wav', im_nicola: '/nicola.wav' },
}
const clone = <T,>(value: T): T => JSON.parse(JSON.stringify(value))
let host: HTMLDivElement
let app: ReturnType<typeof createApp> | undefined
let fetch: ReturnType<typeof vi.fn>
let play: ReturnType<typeof vi.spyOn>

// Drain Vue and mocked API promises without wall-clock delays or external I/O.
async function settle() {
  for (let i = 0; i < 30; i++) { await Promise.resolve(); await nextTick() }
}
function button(scope: string, label: string) {
  const result = [...host.querySelectorAll<HTMLButtonElement>(`${scope} button`)]
    .find(item => item.textContent?.replace(/\s+/g, ' ').trim() === label)
  expect(result, `${scope}: ${label}`).toBeDefined()
  return result!
}
async function click(scope: string, label: string) { button(scope, label).click(); await settle() }
async function input(selector: string, value: string, event = 'input') {
  const element = host.querySelector<HTMLInputElement | HTMLTextAreaElement | HTMLSelectElement>(selector)!
  expect(element, selector).not.toBeNull()
  element.value = value
  if (event === 'change' && element instanceof HTMLInputElement) element.dispatchEvent(new Event('input', { bubbles: true }))
  element.dispatchEvent(new Event(event, { bubbles: true }))
  await settle()
  if (selector.includes('riferimenti')) await openPoint()
}
async function openPoint() {
  host.querySelector<HTMLButtonElement>('.point-list button')?.click()
  await settle()
}
function mockPairWrite() {
  const paths = { if_sara:'acc-voice://references/spa/a.wav', im_nicola:'acc-voice://references/spa/b.wav' }
  mocks.runtime.writeVoicePoints.mockImplementation(async ({pair,points}) => {
    if (!pair) return {ok:true}
    mocks.runtime.readVoicePoints.mockResolvedValue({tracks:['Spa'],points:[{...point,...points[0],audio_paths:paths}]})
    return {ok:true,updated:1,appliedPaths:paths,appliedVoices:Object.keys(paths)}
  })
}

const states = new Map<string, unknown>()
async function mount(section = 'script', admin = true, query: Record<string, string> = {}) {
  mocks.auth.isAdmin = ref(admin)
  vi.stubGlobal('useRoute', () => ({ query: { section, ...query } }))
  app = createApp(VoiceLab)
  app.config.warnHandler = () => {}
  app.mount(host)
  await settle()
  if (section === 'references') await openPoint()
}
function writes(url: string) {
  return fetch.mock.calls.filter(([path, options]) => path === url && options?.method === 'POST')
}

beforeEach(() => {
  useGameContext().selectGame('acc')
  localStorage.removeItem('rc.voiceLab.stale.v1')
  localStorage.removeItem('rc.voiceLab.pending.v1')
  states.clear(); vi.stubGlobal('useState', (key: string, init: () => unknown) => { if (!states.has(key)) states.set(key, ref(init())); return states.get(key) })
  localStorage.setItem('rc:refs-guide-seen', '1')
  vi.resetAllMocks(); vi.useFakeTimers()
  host = document.createElement('div'); document.body.append(host)
  vi.stubGlobal('definePageMeta', () => {})
  mocks.runtime.kokoroReady.mockResolvedValue(online)
  mocks.runtime.kokoroStart.mockResolvedValue({ status: 'starting' })
  mocks.runtime.readVoicePoints.mockResolvedValue({ tracks: ['Spa', 'Monza'], points: [clone(point)] })
  mocks.runtime.writeVoicePoints.mockResolvedValue({ ok: true })
  mocks.runtime.saveReferenceWav.mockImplementation(async ({ filename }) => ({ path: `/references/${filename}` }))
  mocks.runtime.synthesize.mockImplementation(async () => ({ arrayBuffer: async () => new Uint8Array([87, 65, 86]).buffer }))
  vi.stubGlobal('URL', class extends URL {
    static createObjectURL = vi.fn(() => 'blob:voice-preview')
    static revokeObjectURL = vi.fn()
  })
  vi.spyOn(HTMLMediaElement.prototype, 'load').mockImplementation(() => {})
  vi.spyOn(HTMLMediaElement.prototype, 'pause').mockImplementation(() => {})
  play = vi.spyOn(HTMLMediaElement.prototype, 'play').mockResolvedValue(undefined)
  fetch = vi.fn(async (url: string, options?: any) => {
    if (options?.method === 'POST') return { ok: true }
    if (url === '/api/dev/voice-script') return clone(script)
    if (url === '/api/dev/coach-voice-script') return {
      defaultSpeed: 1.15, voices: ['if_sara', 'im_nicola'],
      phrases: [{ key: 'brake', text: 'Frena prima del punto', enabled: true }],
    }
    if (url.startsWith('/api/dev/lap-time-voice-catalog')) return { entries: [
      { ...buildLapTimeVoiceEntry(900, 'if_sara', 1.15), exists: true },
      { ...buildLapTimeVoiceEntry(901, 'if_sara', 1.15), exists: false },
    ] }
    throw new Error(`Unexpected request ${url}`)
  })
  vi.stubGlobal('$fetch', fetch)
})
afterEach(async () => {
  app?.unmount(); app = undefined
  await settle(); host.remove()
  vi.clearAllTimers(); vi.useRealTimers()
  vi.restoreAllMocks(); vi.unstubAllGlobals()
})

describe('Voice Lab user interactions', () => {
  // PIP-817 N10: the real page, a reference open and a text not saved yet
  it('the demonstration changes, saves and loses nothing of the driver', async () => {
    vi.stubGlobal('matchMedia', () => ({ matches: true }))          // three still pictures: no animation frames to wait for
    vi.stubGlobal('useRuntimeConfig', () => ({ app: { baseURL: '/' }, public: {} }))
    const wentTo: unknown[] = []
    vi.stubGlobal('navigateTo', async (to: unknown) => { wentTo.push(to) })
    const query = reactive<Record<string, string>>({ section: 'references' })
    mocks.auth.isAdmin = ref(false)
    vi.stubGlobal('useRoute', () => ({ path: '/dev-voice-lab', query }))
    app = createApp(VoiceLab); app.config.warnHandler = () => {}; app.mount(host)
    await settle(); await openPoint()
    mocks.runtime.writeVoicePoints.mockRejectedValue(new Error('disk'))
    await input('.reference-row textarea', 'La mia frase')
    await vi.advanceTimersByTimeAsync(5000); await settle()
    const writesBefore = mocks.runtime.writeVoicePoints.mock.calls.length
    const words = () => host.querySelector<HTMLTextAreaElement>('.reference-row textarea')?.value
    query.demo = '1'; await settle(); await vi.advanceTimersByTimeAsync(300); await settle()
    expect(wentTo).toEqual([{ path: '/dev-voice-lab', query: { section: 'references' } }])
    const layer = () => document.querySelector('[data-refs-demo]')
    expect(layer()).not.toBeNull()
    await vi.advanceTimersByTimeAsync(13_000); await settle()            // the third picture: the editor with the example's words
    expect(words()).toBe('Frena alla macchia a sinistra.')
    mocks.runtime.writeVoicePoints.mockResolvedValue({ ok: true })
    host.querySelector<HTMLButtonElement>('.point-save')!.click(); await settle(); host.querySelector<HTMLButtonElement>('.remove-point')!.click(); await settle()
    layer()!.querySelector<HTMLElement>('button')!.click(); await settle()
    expect(layer()).toBeNull()
    expect(words()).toBe('La mia frase')
    expect(document.activeElement).toBe(host.querySelector('.point-nav button'))
    expect(mocks.runtime.writeVoicePoints.mock.calls.slice(writesBefore).filter(([p]) => /macchia|refs-demo/.test(JSON.stringify(p)))).toEqual([])
    expect(mocks.runtime.synthesize.mock.calls.filter(([p]) => JSON.stringify(p).includes('macchia'))).toEqual([])
  })

  // PIP-817 R13 (owner 23/12): by itself at the first entry, once; "Rivedi la guida" whenever asked
  it('the guide starts by itself the first time only, and again when asked', async () => {
    vi.stubGlobal('matchMedia', () => ({ matches: true }))
    vi.stubGlobal('useRuntimeConfig', () => ({ app: { baseURL: '/' }, public: {} }))
    localStorage.removeItem('rc:refs-guide-seen')
    const layer = () => document.querySelector('[data-refs-demo]')
    const enter = async () => {
      mocks.auth.isAdmin = ref(false)
      vi.stubGlobal('useRoute', () => ({ path: '/dev-voice-lab', query: { section: 'references' } }))
      app = createApp(VoiceLab); app.config.warnHandler = () => {}; app.mount(host)
      await settle(); await vi.advanceTimersByTimeAsync(8500); await settle()
    }
    await enter()
    expect(layer()).not.toBeNull()
    expect(localStorage.getItem('rc:refs-guide-seen')).toBe('1')
    expect(localStorage.getItem('rc:voice-lab-opened')).toBe('1')
    layer()!.querySelector<HTMLElement>('button')!.click(); await settle()
    expect(layer()).toBeNull()
    app!.unmount(); await enter()
    expect(layer()).toBeNull()
    host.querySelector<HTMLButtonElement>('[data-refs-guide]')!.click(); await settle()
    expect(layer()).not.toBeNull()
  })

  it('in English the page of the references speaks English', async () => {
    setLocale('en')
    try {
      await mount('references', false)
      expect(host.textContent).toContain('All points')
      expect(host.textContent).not.toMatch(/Tutti i punti|Salva|Ascolta|Motore|Elimina|Pista|Altre azioni|Sul punto/)
    } finally { setLocale('it') }
  })

  it('locks ACC standard and cancels synthesis even before audio starts', async () => {
    await mount('references', false, { game: 'evo', variant: 'short' })
    expect(host.querySelector('.rc-switch--compact .rc-switch__indicator')).not.toBeNull()
    expect(host.querySelector('[aria-label="Gioco riferimenti"]')).toBeNull()
    expect(host.querySelector('[aria-label="Variante riferimenti"]')).toBeNull()
    let release!: (b: Blob) => void
    mocks.runtime.synthesize.mockImplementationOnce(() => new Promise(resolve => { release = resolve }))
    expect(button('.reference-row', 'Ascolta').querySelector('svg[aria-hidden=true]')).not.toBeNull()
    await click('.reference-row', 'Ascolta')
    await click('.reference-row', 'Preparazione…')
    release(new Blob(['late'])); await settle()
    expect(play).not.toHaveBeenCalled()
    expect(host.textContent).not.toContain('Ultima anteprima')
  })
  it('opens the game and variant selected by the Spotter link', async () => {
    mocks.runtime.readVoicePoints.mockResolvedValue({ tracks: ['Spa'], points: [clone(point),
      { ...clone(point), game_id: 'evo', track_variant: 'short', text: 'EVO short' }] })
    useGameContext().selectGame('evo')
    await mount('references', false, { game: 'evo', variant: 'short', track: 'Spa' })
    expect(host.querySelector<HTMLTextAreaElement>('.reference-row textarea')!.value).toBe('EVO short')
    expect(host.querySelector<HTMLSelectElement>('[aria-label="Gioco riferimenti"]')!.value).toBe('evo')
    expect(host.querySelector<HTMLSelectElement>('[aria-label="Variante riferimenti"]')!.value).toBe('short')
  })
  it('retains the original reference when autosave finishes after switching game and variant', async () => {
    mocks.runtime.readVoicePoints.mockResolvedValue({ tracks: ['Spa'], points: [clone(point),
      { ...clone(point), game_id: 'evo', text: 'EVO standard' },
      { ...clone(point), game_id: 'evo', track_variant: 'short', text: 'EVO short' }] })
    await mount('references')
    await input('.reference-row textarea', 'Edited ACC')
    useGameContext().selectGame('evo'); await settle(); await openPoint()
    expect(host.querySelector<HTMLTextAreaElement>('.reference-row textarea')!.value).toBe('EVO standard')
    await input('[aria-label="Variante riferimenti"]', 'short', 'change')
    expect(host.querySelector<HTMLTextAreaElement>('.reference-row textarea')!.value).toBe('EVO short')
    await vi.advanceTimersByTimeAsync(650); await settle()
    expect(mocks.runtime.writeVoicePoints).toHaveBeenLastCalledWith({ points: [expect.objectContaining({ text: 'Edited ACC' })] })
    expect(mocks.runtime.writeVoicePoints.mock.calls.at(-1)![0].points[0].game_id).toBeUndefined()
    await input('.reference-row textarea', 'Edited short')
    await vi.advanceTimersByTimeAsync(650); await settle()
    expect(mocks.runtime.writeVoicePoints).toHaveBeenLastCalledWith({ points: [expect.objectContaining({ game_id: 'evo', track_variant: 'short', text: 'Edited short' })] })
    useGameContext().selectGame('acc'); await settle(); await openPoint()
    expect(host.querySelector<HTMLTextAreaElement>('.reference-row textarea')!.value).toBe('Edited ACC')
  })
  it('regenerates edited steps in both voices and keeps failed edits retryable', async () => {
    await mount()
    await click('.mode-tabs', '60 min'); await click('.mode-tabs', '30 min')
    const original = host.querySelector<HTMLTextAreaElement>('.phrase-row textarea')!.value
    await input('.phrase-row textarea', 'Testo nuovo della prima fase')
    await input('.phrase-row input', '1.2')
    await click('.script-editor', 'Salva e rigenera modifiche (1)')
    expect(writes('/api/dev/voice-script')).toHaveLength(1)
    expect(mocks.runtime.synthesize.mock.calls).toEqual([
      ['Testo nuovo della prima fase', 'if_sara', 1.2], ['Testo nuovo della prima fase', 'im_nicola', 1.2],
    ])
    expect(writes('/api/dev/voice-wav').map(([, options]) => options.body.filename))
      .toEqual([expect.stringMatching(/^step-.*-if_sara.wav$/), expect.stringMatching(/^step-.*-im_nicola.wav$/)])
    expect(button('.script-editor', 'Tutto salvato').disabled).toBe(true)
    await input('.phrase-row textarea', original)
    mocks.runtime.synthesize.mockRejectedValueOnce(new Error('engine unavailable'))
    await click('.script-editor', 'Salva e rigenera modifiche (1)')
    expect(host.querySelector('.row-status--error')?.textContent).toContain('engine unavailable')
    expect(host.textContent).toContain('0/1 rigenerate')
    expect(button('.script-editor', 'Salva e rigenera modifiche (1)').disabled).toBe(false)
    await vi.advanceTimersByTimeAsync(3500); await settle()
    await vi.advanceTimersByTimeAsync(1000); await settle()
    expect(host.querySelectorAll('.toast')).toHaveLength(0)
  })

  it('plays edited text in the selected voice, handles player errors and releases URLs', async () => {
    await mount()
    await click('.script-editor .voice-toggle', 'Nicola')
    await input('.playground textarea', 'Una frase di prova')
    await input('.playground input', '1.3')
    await click('.playground', 'Play')
    expect(mocks.runtime.synthesize).toHaveBeenLastCalledWith('Una frase di prova', 'im_nicola', 1.3)
    const audio = host.querySelector('audio')!
    audio.dispatchEvent(new Event('play')); await settle()
    expect(host.textContent).toContain('Riproduzione in corso.')
    audio.dispatchEvent(new Event('ended')); await settle()
    expect(host.textContent).toContain('Audio completato.')
    audio.dispatchEvent(new Event('error')); await settle()
    expect(host.textContent).toContain('Audio non riproducibile.')
    await click('.phrase-row', 'Ascolta')
    expect(URL.revokeObjectURL).toHaveBeenCalledWith('blob:voice-preview')
    expect(HTMLMediaElement.prototype.pause).toHaveBeenCalled()
    play.mockRejectedValueOnce(Object.assign(new Error('blocked'), { name: 'NotAllowedError' }))
    await click('.playground', 'Play')
    expect(host.textContent).toContain('Premi Play')
    mocks.runtime.synthesize.mockRejectedValueOnce(new Error('synthesis down'))
    await click('.playground', 'Play')
    expect(host.textContent).toContain('Sintesi non riuscita: synthesis down')
    app!.unmount(); app = undefined
    expect(mocks.lifecycle.leaveVoiceLab).toHaveBeenCalledOnce()
    expect(URL.revokeObjectURL).toHaveBeenCalledWith('blob:voice-preview')
  })

  it('a closed lab never retries a failed save (Astra 14/12)', async () => {
    await mount('references', false)
    await input('.reference-row textarea', 'Ultimo testo')
    mocks.runtime.writeVoicePoints.mockRejectedValue(new Error('disk full'))
    app!.unmount(); app = undefined; await settle()
    const calls = mocks.runtime.writeVoicePoints.mock.calls.length
    await vi.advanceTimersByTimeAsync(20000); await settle()
    expect(mocks.runtime.writeVoicePoints.mock.calls.length).toBe(calls)
  })

  it('Ricarica stops when a waiting text could not be saved (Sol 14/12)', async () => {
    await mount('references', false)
    await input('.reference-row textarea', 'Da non perdere')
    mocks.runtime.writeVoicePoints.mockRejectedValueOnce(new Error('disk full'))
    const reads = mocks.runtime.readVoicePoints.mock.calls.length
    await click('.reference-global-actions', 'Ricarica')
    expect(mocks.runtime.readVoicePoints.mock.calls.length).toBe(reads)
    expect(host.textContent).toContain('ricarica annullata')
    expect(host.querySelector<HTMLTextAreaElement>('.reference-row textarea')!.value).toBe('Da non perdere')
    mocks.runtime.writeVoicePoints.mockRejectedValueOnce(new Error('disk full'))
    await click('.reference-global-actions', 'Ricarica')                // a second Ricarica: still protected
    expect(mocks.runtime.readVoicePoints.mock.calls.length).toBe(reads)
    expect(host.querySelector<HTMLTextAreaElement>('.reference-row textarea')!.value).toBe('Da non perdere')
    mocks.runtime.writeVoicePoints.mockRejectedValue(new Error('disk full'))
    await vi.advanceTimersByTimeAsync(12000); await settle()              // the automatic retries fail too (Sol 14/12)
    mocks.runtime.writeVoicePoints.mockReset(); mocks.runtime.writeVoicePoints.mockRejectedValue(new Error('disk full'))
    await click('.reference-global-actions', 'Ricarica')                // still protected after failed retries
    expect(mocks.runtime.readVoicePoints.mock.calls.length).toBe(reads)
    expect(host.querySelector<HTMLTextAreaElement>('.reference-row textarea')!.value).toBe('Da non perdere')
    mocks.runtime.writeVoicePoints.mockReset(); mocks.runtime.writeVoicePoints.mockResolvedValue({ ok: true })
    await click('.reference-global-actions', 'Ricarica')                // the disk is back: saved, then read
    expect(mocks.runtime.writeVoicePoints.mock.lastCall![0].points[0].text).toBe('Da non perdere')
  })

  it('a text typed while a save is in flight is kept, and saved next (Sol 14/12)', async () => {
    await mount('references', false)
    let release!: (v: unknown) => void
    mocks.runtime.writeVoicePoints.mockImplementationOnce(() => new Promise((r) => { release = r }))
    await input('.reference-row textarea', 'Prima versione')
    await vi.advanceTimersByTimeAsync(600); await settle()            // the save of "Prima versione" is in flight
    await input('.reference-row textarea', 'Seconda versione')
    release({ ok: true }); await settle()
    expect(host.querySelector<HTMLTextAreaElement>('.reference-row textarea')!.value).toBe('Seconda versione')
    expect(host.textContent).not.toContain('Salvato')
    await click('.reference-global-actions', 'Ricarica')               // (Astra 14/12: a reload saves it first)
    expect(mocks.runtime.writeVoicePoints.mock.lastCall![0].points[0].text).toBe('Seconda versione')
    await vi.advanceTimersByTimeAsync(600); await settle()
    expect(mocks.runtime.writeVoicePoints.mock.lastCall![0].points[0].text).toBe('Seconda versione')
  })

  it('autosaves references, preserves both WAV paths and flushes on pagehide', async () => {
    await mount('references', false)
    expect(host.querySelector('.lab-section-tabs')).toBeNull()
    expect(fetch).not.toHaveBeenCalledWith('/api/dev/voice-script')
    await input('.reference-row textarea', 'Frena al cartello nuovo')
    await input('.reference-row select', '1.25', 'change')
    await click('.when', 'Anticipo e ritardo 3 s prima')
    host.querySelector<HTMLButtonElement>('.pick')!.click(); await settle()
    expect(host.querySelectorAll('.options button')).toHaveLength(21)
    host.querySelector<HTMLButtonElement>('[aria-label="4 s dopo"]')!.click(); await settle()
    expect(mocks.runtime.writeVoicePoints).not.toHaveBeenCalled()
    await vi.advanceTimersByTimeAsync(600); await settle()
    expect(mocks.runtime.writeVoicePoints).toHaveBeenCalledOnce()
    // PIP-801 (Astra 14/12): a text save never carries the lap position (the map owns it)
    expect(mocks.runtime.writeVoicePoints.mock.calls[0]![0].points[0]).not.toHaveProperty('normalized_car_position')
    expect(mocks.runtime.writeVoicePoints.mock.calls[0]![0].points[0]).toMatchObject({
      text: 'Frena al cartello nuovo', speed: 1.25, timing_offset_sec: 4,
    })
    expect(mocks.runtime.writeVoicePoints.mock.calls[0]![0].points[0]).not.toHaveProperty('audio_paths')
    expect(mocks.publish).toHaveBeenCalledOnce()
    await click('.reference-track-select', 'Nicola')
    await click('.reference-row', 'Ascolta')
    expect(mocks.runtime.synthesize).toHaveBeenLastCalledWith('Frena al cartello nuovo', 'im_nicola', 1.25)
    host.querySelector<HTMLButtonElement>('.reference-availability')!.click(); await settle()
    window.dispatchEvent(new Event('pagehide')); await settle()
    expect(mocks.runtime.writeVoicePoints.mock.lastCall![0].points[0].enabled).toBe(false)
    expect(button('.reference-row', 'Ascolta').disabled).toBe(true)
    vi.stubGlobal('electronAPI', { hudOverlayGetTrackMap: async () => ({status:'available',points:[{x:0,z:0},{x:1,z:1},{x:0,z:1}]}) })
    await input('[aria-label="Pista riferimenti"]', 'Monza', 'change')
    expect(host.querySelector('.reference-invite h2')?.textContent).toBe('Aggiungi il primo riferimento')
    expect(host.querySelector('.reference-invite p')?.textContent).toBe('Clicca sul tracciato nel punto in cui vuoi sentire la frase. Poi scrivi il messaggio e premi Salva.')
    expect(host.querySelector('.reference-invite button')).toBeNull()
  })

  it('generates both reference voices and resets timing only after confirmation', async () => {
    await mount('references')
    await input('.reference-row textarea', 'Frena al nuovo riferimento')
    mockPairWrite()
    await click('.reference-global-actions', 'Aggiorna audio (1)')
    expect(Object.keys(mocks.runtime.writeVoicePoints.mock.lastCall![0].pair.clips)).toEqual(['if_sara','im_nicola'])
    expect(mocks.runtime.saveReferenceWav).not.toHaveBeenCalled()
    expect(button('.reference-global-actions', 'Audio aggiornato').disabled).toBe(true)
    const confirm = vi.spyOn(window, 'confirm').mockReturnValue(false)
    const count = mocks.runtime.writeVoicePoints.mock.calls.length
    await click('.reference-global-actions', 'Azzera anticipi/ritardi')
    expect(mocks.runtime.writeVoicePoints).toHaveBeenCalledTimes(count)
    confirm.mockReturnValue(true)
    await click('.reference-global-actions', 'Azzera anticipi/ritardi')
    expect(mocks.runtime.writeVoicePoints.mock.lastCall![0].points[0]).toMatchObject({ timing_offset_sec: 0 })
    expect(mocks.runtime.writeVoicePoints.mock.lastCall![0].points[0]).not.toHaveProperty('text')
    expect(host.textContent).toContain('Timing ripristinato su 1/1 riferimenti')
    await click('.reference-global-actions', 'Ricarica')
    expect(mocks.runtime.readVoicePoints).toHaveBeenCalledTimes(3) // mount, pair verification, reload
  })

  it.each([-10, -8, 7.5, 10])('preserves %s seconds while editing text', async timing_offset_sec => {
    mocks.runtime.readVoicePoints.mockResolvedValue({tracks:['Spa'], points:[{...point, timing_offset_sec}]})
    await mount('references')
    expect(mocks.runtime.writeVoicePoints).not.toHaveBeenCalled()
    await input('.reference-row textarea', 'Cambio testo')
    await vi.advanceTimersByTimeAsync(650); await settle()
    const patch = mocks.runtime.writeVoicePoints.mock.lastCall![0].points[0]
    expect(patch).not.toHaveProperty('timing_offset_sec')
    expect({...point,timing_offset_sec,...patch}.timing_offset_sec).toBe(timing_offset_sec)
  })
  it('suspends autosave during deletion and retries the edit if deletion fails', async () => {
    await mount('references')
    await input('.reference-row textarea', 'In attesa')
    let fail!: (e: Error) => void
    mocks.runtime.writeVoicePoints.mockImplementationOnce(() => new Promise((_res, reject) => { fail = reject }))
    await click('.point-name', 'Elimina')
    await click('dialog', 'Elimina')
    await vi.advanceTimersByTimeAsync(800); await settle()
    expect(mocks.runtime.writeVoicePoints).toHaveBeenCalledTimes(1)
    fail(new Error('busy')); await settle()
    await vi.advanceTimersByTimeAsync(610); await settle()
    expect(mocks.runtime.writeVoicePoints.mock.lastCall![0].points[0].text).toBe('In attesa')
  })
  it('invalidates both languages after a speed change, and saves without generating', async () => {
    await mount('references')
    await input('.reference-row select', '1.25', 'change')
    await vi.advanceTimersByTimeAsync(650); await settle()
    expect(mocks.runtime.synthesize).not.toHaveBeenCalled()
    const keys = JSON.parse(localStorage.getItem('rc.voiceLab.stale.v1')!)
    mockPairWrite()
    expect(keys.map((k: string) => k.split(':')[0]).sort()).toEqual(['en', 'it'])
    await click('.reference-global-actions', 'Aggiorna audio (1)')
    expect(JSON.parse(localStorage.getItem('rc.voiceLab.stale.v1')!)).toHaveLength(1)
  })
  it.each(['', 'Frena'])('does not claim generation when the catalog write fails for "%s"', async text => {
    mocks.runtime.readVoicePoints.mockResolvedValue({tracks:['Spa'], points:[{...point, text, audio_paths:{}}]})
    await mount('references')
    mocks.runtime.writeVoicePoints.mockRejectedValue(new Error('disk full'))
    await click('.reference-global-actions', 'Aggiorna audio (1)')
    expect(host.textContent).toContain('Generate 0/2')
    expect(button('.reference-global-actions', 'Aggiorna audio (1)').disabled).toBe(false)
  })

  it('keeps reference generation retryable after synthesis or persistence failures', async () => {
    await mount('references')
    await input('.reference-row textarea', 'Frase da rigenerare')
    mocks.runtime.writeVoicePoints.mockRejectedValueOnce(new Error('disk full'))
    await vi.advanceTimersByTimeAsync(600); await settle()
    expect(host.textContent).toContain('disk full')
    mocks.runtime.synthesize.mockRejectedValue(new Error('engine busy'))
    await click('.reference-global-actions', 'Aggiorna audio (1)')
    expect(host.textContent).toContain('Generate 0/2')
    expect(button('.reference-global-actions', 'Aggiorna audio (1)').disabled).toBe(false)
    mocks.runtime.readVoicePoints.mockRejectedValueOnce(new Error('read failed'))
    await click('.reference-global-actions', 'Ricarica')
    expect(host.textContent).toContain('Riferimenti non caricati: read failed')
  })

  it('edits coach phrases, persists availability, regenerates voices and handles missing WAVs', async () => {
    await mount(); await click('.lab-section-tabs', 'Coach')
    await input('.coach-editor textarea', 'Frena')
    expect(button('.coach-editor', 'Salva + Rigenera').disabled).toBe(true)
    await input('.coach-editor textarea', 'Frena prima del cartello')
    await input('.coach-editor select', '1.25', 'change')
    await click('.coach-editor', 'Salva + Rigenera')
    expect(writes('/api/dev/coach-voice-wav').map(([, options]) => options.body.filename))
      .toEqual(['brake-if_sara.wav', 'brake-im_nicola.wav'])
    expect(mocks.runtime.synthesize).toHaveBeenLastCalledWith('Frena prima del cartello', 'im_nicola', 1.25)
    host.querySelector<HTMLButtonElement>('.coach-editor .reference-availability')!.click(); await settle()
    expect(writes('/api/dev/coach-voice-script').at(-1)![1].body.phrases[0].enabled).toBe(false)
    expect(button('.coach-editor', '▶ Ascolta').disabled).toBe(true)
    host.querySelector<HTMLButtonElement>('.coach-editor .reference-availability')!.click(); await settle()
    await click('.coach-editor .play-actions', 'Nicola')
    play.mockRejectedValueOnce(new Error('missing'))
    await click('.coach-editor', '▶ Ascolta')
    expect(host.textContent).toContain('WAV non trovato per brake (im_nicola)')
    await click('.coach-editor .play-actions', 'Sara'); await click('.coach-editor', '▶ Ascolta')
    await click('.coach-editor', 'Rigenera tutte (Sara e Nicola)')
    expect(host.textContent).toContain('1/1 frasi rigenerate')
    mocks.runtime.synthesize.mockRejectedValueOnce(new Error('coach synthesis failed'))
    await click('.coach-editor', 'Rigenera tutte (Sara e Nicola)')
    expect(host.textContent).toContain('0/1 frasi rigenerate')
    expect(host.textContent).toContain('coach synthesis failed')
    fetch.mockRejectedValueOnce(new Error('load failed'))
    await click('.coach-editor', 'Ricarica')
    expect(host.textContent).toContain('Copione coach non disponibile')
  })

  it('plays cached lap WAVs, synthesizes missing ones and bounds generation requests', async () => {
    await mount()
    await click('.lap-time-row', 'Ascolta')
    expect(mocks.runtime.synthesize).not.toHaveBeenCalled()
    expect(host.querySelector('audio')?.getAttribute('src')).toContain('.wav?t=')
    await click('.lap-time-row.is-missing', 'Ascolta')
    expect(mocks.runtime.synthesize).toHaveBeenCalledOnce()
    await click('.lap-time-preview', 'Ascolta esempio')
    await click('.lap-time-row', 'Rigenera')
    expect(writes('/api/dev/lap-time-voice-generate').at(-1)![1].body).toMatchObject({ fromTenths: 900, toTenths: 900, voice: 'if_sara', force: true })
    await click('.lap-time-controls', 'Nicola')
    await input('.lap-time-controls input[type=range]', '1.2')
    await click('.lap-time-library', 'Rigenera vista')
    expect(writes('/api/dev/lap-time-voice-generate').at(-1)![1].body).toMatchObject({ fromTenths: 900, toTenths: 909, voice: 'im_nicola', speed: 1.2 })
    await input('.lap-time-controls label:nth-of-type(2) input', '1000', 'change')
    expect(button('.lap-time-library', 'Rigenera vista').disabled).toBe(true)
    await input('.lap-time-controls label:nth-of-type(1) input', '1001', 'change')
    expect(button('.lap-time-library', 'Rigenera vista').disabled).toBe(false)
    fetch.mockRejectedValueOnce(new Error('generation failed'))
    await click('.lap-time-library', 'Rigenera vista')
    expect(host.textContent).toContain('Generazione tempi fallita: generation failed')
    fetch.mockRejectedValueOnce(new Error('catalog failed'))
    await click('.lap-time-library', 'Aggiorna')
    expect(host.textContent).toContain('Libreria tempi non caricata: catalog failed')
  })

  it('waits for warmup, enables playback and clears polling on unmount', async () => {
    mocks.runtime.kokoroReady.mockResolvedValueOnce({ state: 'starting' }).mockResolvedValueOnce({ state: 'starting' })
    await mount('references', false)
    expect(mocks.runtime.kokoroStart).not.toHaveBeenCalled()
    await vi.advanceTimersByTimeAsync(3000); await settle()
    expect(host.querySelector('.lab-engine strong')?.textContent).toContain('Avvio')
    await vi.advanceTimersByTimeAsync(3000); await settle()
    expect(host.querySelector('.lab-engine strong')?.textContent).toBe('Motore vocale pronto')
    expect(mocks.notify).not.toHaveBeenCalledWith('Motore vocale online.', 'success')
    // Audit 09/11: the pilot sees "motore vocale", never the engine's code name.
    expect(host.textContent).not.toContain('Kokoro')
    app!.unmount(); app = undefined
    expect(vi.getTimerCount()).toBe(0)
  })

  it('reports startup failure, permits retry and times out persistent warmup', async () => {
    mocks.runtime.kokoroReady.mockRejectedValueOnce(new Error('offline'))
    mocks.runtime.kokoroStart.mockRejectedValueOnce(new Error('startup failed'))
    await mount('references', false)
    expect(host.textContent).toContain('Avvio automatico fallito: startup failed')
    mocks.runtime.kokoroReady.mockResolvedValue({ state: 'starting' })
    await click('.lab-engine', 'Riprova avvio')
    await vi.advanceTimersByTimeAsync(123000); await settle()
    expect(host.querySelector('.lab-engine strong')?.textContent).toBe('Motore vocale spento')
    expect(host.textContent).toContain('non si è avviato in tempo')
  })
})

it('deletes only after confirmation and preserves the row on disk failure', async () => {
  await mount('references')
  const click = async () => { host.querySelector<HTMLButtonElement>('dialog[open] .danger, .point:not(:has(dialog[open])) .remove-point')!.click(); await settle() }
  await click()
  expect(mocks.runtime.writeVoicePoints).not.toHaveBeenCalled()
  mocks.runtime.writeVoicePoints.mockRejectedValueOnce(new Error('disk full'))
  await click()
  expect(host.querySelector('.reference-row')).toBeTruthy()
  await click()
  await click()
  expect(mocks.runtime.writeVoicePoints).toHaveBeenLastCalledWith({ points: [], remove: expect.objectContaining({ id: point.id, track: point.track }) })
  expect(host.querySelector('.reference-row')).toBeNull()
})

it('accepts only a read-back pair, leaves muted points off, and protects dirty edits on exit', async () => {
  await mount('references')
  const leave = () => window.dispatchEvent(new Event('beforeunload',{cancelable:true}))
  expect(leave()).toBe(true)
  await clickToggle(); await clickToggle()
  async function clickToggle() { host.querySelector<HTMLButtonElement>('.point-nav .racing-switch')!.click(); await settle() }
  await vi.advanceTimersByTimeAsync(650); await settle()
  expect(leave()).toBe(true)
  await input('.point textarea','Frena qui')
  host.querySelector<HTMLButtonElement>('.point-nav .racing-switch')!.click()
  await settle()
  expect(leave()).toBe(false)
  mockPairWrite()
  await click('.point','Salva')
  expect(host.querySelector('.point-save')?.textContent?.trim()).toBe('Salvato')
  expect(leave()).toBe(true)
  expect(mocks.runtime.writeVoicePoints.mock.lastCall![0].points[0]).toMatchObject({text:'Frena qui',enabled:false})
  await input('.point textarea','Nuova bozza')
  expect(host.querySelector('.point-save')?.textContent?.trim()).toBe('Salva')
  expect(leave()).toBe(false)
})
it('refuses partial synthesis, missing acknowledgements and edits during generation', async () => {
  await mount('references')
  mocks.runtime.synthesize.mockResolvedValueOnce(new Blob(['first'])).mockRejectedValueOnce(new Error('second'))
  await click('.point','Salva')
  expect(mocks.runtime.writeVoicePoints.mock.calls.some(([p])=>p.pair)).toBe(false)
  expect(host.querySelector('.point-save')?.textContent?.trim()).toBe('Riprova')
  await click('.point','Riprova')
  expect(host.querySelector('.point-save')?.textContent?.trim()).toBe('Riprova')
  let resolve!: (blob: Blob)=>void
  mocks.runtime.synthesize.mockImplementationOnce(()=>new Promise(r=>{resolve=r}))
  await click('.point','Riprova')
  await input('.point textarea','Cambio durante generazione')
  resolve(new Blob(['late'])); await settle()
  expect(mocks.runtime.writeVoicePoints.mock.calls.filter(([p])=>p.pair)).toHaveLength(1)
  expect(host.querySelector('.point-save')?.textContent?.trim()).toBe('Salva')
})

it('serializes draft writes and flushes before apply, without reintroducing older paths', async () => {
  await mount('references')
  let release!: (v: unknown) => void
  mocks.runtime.writeVoicePoints.mockImplementationOnce(()=>new Promise(r=>{release=r}))
  await input('.point textarea','Bozza A')
  await vi.advanceTimersByTimeAsync(650)
  await input('.point textarea','Bozza B')
  await vi.advanceTimersByTimeAsync(650)
  expect(mocks.runtime.writeVoicePoints).toHaveBeenCalledTimes(1)
  mockPairWrite()
  await click('.point','Salva')
  expect(mocks.runtime.synthesize).not.toHaveBeenCalled()
  release({ok:true}); await settle(); await settle()
  expect(mocks.runtime.writeVoicePoints.mock.calls.map(([p])=>p.points[0].text)).toEqual(['Bozza A','Bozza B','Bozza B'])
  expect(host.querySelector('.point-save')?.textContent?.trim()).toBe('Salvato')
  await click('.reference-global-actions','Ricarica')
  expect(host.querySelector('.point-save')?.textContent?.trim()).toBe('Salva')
})

it('retains the last A timer when A resolves with B queued', async () => {
  await mount('references')
  let release!: (v: unknown) => void
  mocks.runtime.writeVoicePoints.mockImplementationOnce(()=>new Promise(r=>{release=r}))
  await input('.point textarea','A')
  await vi.advanceTimersByTimeAsync(650)
  await input('.point textarea','B')
  await vi.advanceTimersByTimeAsync(650)
  await input('.point textarea','A')
  release({ok:true}); await settle()
  await vi.advanceTimersByTimeAsync(650)
  expect(mocks.runtime.writeVoicePoints.mock.calls.map(([p])=>p.points[0].text)).toEqual(['A','B','A'])
})

it('writes just the edited language and keeps a revert pending while verifying the new pair', async () => {
  mocks.runtime.readVoicePoints.mockResolvedValue({tracks:['Spa'], points:[{...point,text_en:'Old English'}]})
  await mount('references')
  await input('.point textarea','Nuovo testo')
  await vi.advanceTimersByTimeAsync(650)
  const draft=mocks.runtime.writeVoicePoints.mock.lastCall![0].points[0]
  expect(draft.text).toBe('Nuovo testo')
  for (const key of ['text_en','enabled','timing_offset_sec','speed','audio_paths']) expect(draft).not.toHaveProperty(key)
  mockPairWrite()
  let release!: (v: unknown)=>void
  mocks.runtime.readVoicePoints.mockImplementationOnce(()=>new Promise(r=>{release=r}))
  await click('.point','Salva')
  await input('.point textarea',point.text)
  await vi.advanceTimersByTimeAsync(650)
  release({tracks:['Spa'],points:[point]}); await settle()
  expect(window.dispatchEvent(new Event('beforeunload',{cancelable:true}))).toBe(false)
  expect(host.querySelector('.point-save')?.textContent?.trim()).toBe('Salva')
})

it('does not invent an edit if an unchanged pair is acknowledged while returning to the list', async () => {
  await mount('references')
  mockPairWrite()
  let release!: (v: unknown)=>void
  mocks.runtime.readVoicePoints.mockImplementationOnce(()=>new Promise(r=>{release=r}))
  await click('.point','Salva')
  await click('.point-nav','Tutti i punti')
  release({tracks:['Spa'],points:[point]}); await settle()
  expect(window.dispatchEvent(new Event('beforeunload',{cancelable:true}))).toBe(true)
  expect(JSON.parse(localStorage.getItem('rc.voiceLab.pending.v1')!)).toEqual([])
})

it('keeps the submitted locale through an IT to EN switch during the pair acknowledgement',async()=>{
  mocks.runtime.readVoicePoints.mockResolvedValue({tracks:['Spa'],points:[{...point,text_en:'Brake now'}]})
  await mount('references')
  let release!: (v: unknown)=>void
  mocks.runtime.writeVoicePoints.mockImplementationOnce(()=>new Promise(r=>{release=r}))
  await click('.point','Salva')
  try {
    setLocale('en'); await settle()
    release({updated:1,appliedVoices:['if_sara','im_nicola'],appliedPaths:{if_sara:'s.wav',im_nicola:'n.wav'}})
    await settle()
    expect(host.querySelector<HTMLTextAreaElement>('.point textarea')?.value).toBe('Brake now')
    expect(host.querySelector('.point-save')?.textContent?.trim()).toBe('Save')
    expect(window.dispatchEvent(new Event('beforeunload',{cancelable:true}))).toBe(true)
  } finally { setLocale('it'); await settle() }
})

it('restores the local list offset and focus through rapid round trips', async () => {
  await mount('references')
  for (const top of [93, 171]) {
    await click('.point-nav', 'Tutti i punti')
    const list = host.querySelector<HTMLElement>('.point-list')!
    expect(document.activeElement).toBe(list.querySelector('button'))
    list.scrollTop = top
    await openPoint()
    expect(document.activeElement).toBe(host.querySelector('.point-nav button'))
    await click('.point-nav', 'Tutti i punti')
    const restored = host.querySelector<HTMLElement>('.point-list')!
    expect(restored.scrollTop).toBe(top)
    expect(restored.matches('.scroll-area[data-page-scroll]')).toBe(true)
    await openPoint()
  }
})

it('distinguishes loading and failed reads from an empty track', async () => {
  let fail!: (error: Error) => void
  mocks.runtime.readVoicePoints.mockImplementationOnce(() => new Promise((_, reject) => { fail = reject }))
  await mount('references')
  expect(host.querySelector('.reference-invite [aria-busy]')).toBeTruthy()
  expect(host.querySelector('.reference-invite h2')).toBeNull()
  fail(new Error('read failed'))
  await settle()
  expect(host.querySelector('.reference-invite [role=alert]')?.textContent).toContain('read failed')
  expect(host.querySelector('.reference-invite h2')).toBeNull()
})

it('does not invite a track click before geometry is available', async () => {
  let finish!: (value: unknown) => void
  vi.stubGlobal('electronAPI', { hudOverlayGetTrackMap: () => new Promise(resolve => { finish = resolve }) })
  await mount('references')
  await input('[aria-label="Pista riferimenti"]', 'Monza', 'change')
  expect(host.querySelector('.reference-invite [aria-busy]')?.textContent).toContain('mappa')
  finish({status:'unavailable'})
  await settle()
  expect(host.querySelector('.reference-invite h2')).toBeNull()
  expect(host.querySelector('.reference-invite')?.textContent).toContain('Nessun riferimento')
})

it('keeps a late failure on Spa out of the empty Monza panel', async () => {
  await mount('references')
  let fail!: (e: Error) => void
  mocks.runtime.writeVoicePoints.mockImplementationOnce(() => new Promise((_res, reject) => { fail = reject }))
  await click('.point-name', 'Elimina')
  await click('dialog', 'Elimina')
  await input('[aria-label="Pista riferimenti"]', 'Monza', 'change')
  fail(new Error('Spa busy'))
  await settle()
  expect(host.querySelector('.reference-invite [role=alert]')).toBeNull()
  await input('[aria-label="Pista riferimenti"]', 'Spa', 'change')
  expect(host.querySelector('.point textarea')).toBeTruthy()
})
