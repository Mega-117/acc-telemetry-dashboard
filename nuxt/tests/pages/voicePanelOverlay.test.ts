// @vitest-environment jsdom
// PIP-813: the panel shown while the talk key is held - the approved draft's sentences, Ctrl+K hidden meanwhile.
import { mount } from '@vue/test-utils'
import { nextTick, ref } from 'vue'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { actionButtons } from '~/composables/useOverlayActionSelection'
import { stopHandOver } from '~/composables/usePanelHandOver'
import { OVERLAY_REGION_API } from '~/composables/useOverlayRegionApi'
import { PRESENTATION_VISIBLE } from '~/composables/usePresentationVisibility'
import { voiceDemo, resetDemo } from '~/services/spotter/voiceDemo'
import { voicePanel, voicePanelRows } from '~/services/spotter/voicePanel'

vi.stubGlobal('definePageMeta', () => {})
vi.stubGlobal('useRuntimeConfig', () => ({ app: { baseURL: '/' }, public: {} }))

async function panel() {
  const Page = (await import('~/pages/voice-panel-overlay.vue')).default
  let emit!: (state: unknown) => void
  const visible = ref(false)
  const page = mount(Page, { global: { provide: {
    [OVERLAY_REGION_API as symbol]: () => ({ onVoicePanel: (cb: typeof emit) => { emit = cb; return () => {} } }),
    [PRESENTATION_VISIBLE as symbol]: visible,
  } } })
  await nextTick()
  return { page, visible, emit: (state: unknown) => emit(state), lines: () => page.findAll('li').map(li => li.text()) }
}
afterEach(() => resetDemo())

describe('voice panel', () => {
  it('driving: the orders of the draft and "Sosta ora" (22/12), the telling words in bold', async () => {
    const p = await panel()
    expect(p.lines()).toEqual([])
    p.emit({ list: 'driving', corner: 'bottom-right' })
    p.visible.value = true
    await nextTick()
    expect(p.lines()).toEqual(['Sosta ora', 'Togli le gomme', 'Metti le gomme', 'Metti le gomme da bagnato', 'Metti le gomme da asciutto', 'Metti dieci litri', 'Togli la benzina',
      'Metti le riparazioni', 'Togli le riparazioni', 'Apri il Pit Wall', 'Chiudi il Pit Wall'])
    expect(p.page.findAll('li b').map(b => b.text())).toEqual(['ora', 'le gomme', 'le gomme', 'da bagnato', 'da asciutto', 'dieci litri', 'la benzina', 'le riparazioni', 'le riparazioni', 'Apri', 'Chiudi'])
    expect(p.page.classes()).toEqual(expect.arrayContaining(['right', 'bottom']))
    expect(voicePanel.shown).toBe(true)
    p.visible.value = false
    await nextTick()
    expect(p.lines()).toEqual([])
    expect(voicePanel.shown).toBe(false)
    p.page.unmount()
  })

  it('stopped: the Ctrl+K orders; never over the guide\'s own test', async () => {
    const p = await panel()
    p.emit({ list: 'stopped', corner: 'top-left' })
    p.visible.value = true
    await nextTick()
    expect(p.lines()).toEqual(['Applica la stima pressioni', 'Correggimi le pressioni', 'Metti la benzina per venti minuti',
      'Metti la benzina per tutta la sessione', 'Fammi il pieno', 'Apri il Pit Wall', 'Chiudi il Pit Wall'])
    resetDemo(true)
    await nextTick()
    expect(voiceDemo.active).toBe(true)
    expect(p.lines()).toEqual([])
    expect(voicePanel.shown).toBe(false)
    p.page.unmount()
    expect(voicePanel.shown).toBe(false)
  })

  it('her stop question open: only yes and no (PIP-816, rule S4)', async () => {
    const p = await panel()
    p.emit({ list: 'answer', corner: 'top-left' })
    p.visible.value = true
    await nextTick()
    expect(p.lines()).toEqual(['Sì / Accetto', 'No / Rifiuto'])
    p.emit({ list: 'driving', corner: 'top-left' })
    await nextTick()
    expect(p.lines()).toHaveLength(11)
    p.page.unmount()
  })

  it('the pressure question open: yes and no on top, the stopped orders below (rule N2)', async () => {
    const p = await panel()
    p.emit({ list: 'pressure', corner: 'top-left' })
    p.visible.value = true
    await nextTick()
    expect(p.lines()).toEqual(['Sì / Accetto', 'No / Rifiuto', ...voicePanelRows('stopped', 'it').map(row => row.parts.map(part => part.text).join(''))])
    expect(voicePanelRows('pressure', 'en')[0]!.parts).toEqual([{ text: 'Yes', bold: true }, { text: ' / Accept', bold: false }])
    p.page.unmount()
  })

  // owner 23/12: the same mark and the same change of size and content as inside Ctrl+K, both ways
  describe('one panel with Ctrl+K', () => {
    type Run = { el: Element, frames: Record<string, string | number>[], cancelled: boolean, onfinish: null | (() => void) }
    let runs: Run[] = []
    const box = (el: Element, width: number, height: number, left = 0) => { el.getBoundingClientRect = () => ({ left, top: 0, width, height, right: left + width, bottom: height, x: left, y: 0, toJSON: () => '' }); el.getClientRects = () => [{}] as never }
    const live = (el: Element) => runs.filter(r => r.el === el && !r.cancelled)
    let region: HTMLElement
    beforeEach(() => {
      runs = []
      HTMLElement.prototype.animate = function (this: Element, frames: never) { const run: Run = { el: this, frames, cancelled: false, onfinish: null }; runs.push(run); return Object.assign(run, { cancel: () => { run.cancelled = true } }) as never } as never
      window.matchMedia = (() => ({ matches: false })) as never
      region = document.createElement('div')
      region.innerHTML = '<div class="training-overlay"><section class="overlay-card"><img class="ck-logo-anchor"><div class="overlay-content"><button id="a" data-overlay-wheel-action="box">Box</button></div></section></div>'
      Object.assign(region.dataset, { surfaceRegion: 'training', presentationHidden: 'false' })
      document.body.append(region)
      box(region.querySelector('.overlay-card')!, 378, 86)
      Object.defineProperty(region.querySelector('.ck-logo-anchor')!, 'offsetWidth', { value: 40 })
    })
    afterEach(() => { region.remove(); stopHandOver(); delete (HTMLElement.prototype as Partial<HTMLElement>).animate })

    it('pressed: the list starts with the size of Ctrl+K and its mark, a picture of it fades; released: the way back', async () => {
      const p = await panel(), ck = region.querySelector('.overlay-card')!
      p.emit({ list: 'driving', corner: 'top-left' }); p.visible.value = true
      await nextTick(); await nextTick()
      const card = p.page.find('.card').element
      expect(live(card)[0]!.frames[0]).toMatchObject({ width: '378px', height: '86px', maxWidth: 'none' })
      expect(p.page.find('img').attributes('style')).toContain('width: 40px')
      const picture = card.querySelector('.panel-picture')!
      expect(picture.textContent).toBe('Box')
      expect(picture.querySelector('[id]')).toBeNull()
      expect(actionButtons(card)).toEqual([])
      live(picture)[0]!.onfinish!()
      expect(card.querySelector('.panel-picture')).toBeNull()
      box(card, 346, 372)
      p.page.find<HTMLElement>('.list').element.style.opacity = '0.3'      // released while it was still appearing
      p.emit({ closing: true }); await nextTick(); await nextTick()
      expect(voicePanel.shown).toBe(false)
      expect(p.lines()).toEqual([])
      expect(live(ck)[0]!.frames).toMatchObject([{ width: '346px', height: '372px' }, { width: '378px', height: '86px' }])
      expect(ck.querySelector('.panel-picture')!.textContent).toContain('Sosta')
      expect(live(ck.querySelector('.panel-picture')!)[0]!.frames[0]).toEqual({ opacity: 0.3 })
      // pressed again at once: nothing of the way back is left
      p.emit({ list: 'driving', corner: 'top-left' }); await nextTick(); await nextTick()
      expect(live(ck)).toEqual([])
      expect(ck.querySelector('.panel-picture')).toBeNull()
      expect(p.lines()).toHaveLength(11)
      p.page.unmount()
    })
    it('without Ctrl+K it appears, and fades before it goes', async () => {
      region.dataset.presentationHidden = 'true'
      const p = await panel()
      p.emit({ list: 'driving', corner: 'top-left' }); p.visible.value = true
      await nextTick(); await nextTick()
      const card = p.page.find<HTMLElement>('.card').element
      expect(live(card)[0]!.frames).toEqual([{ opacity: 0 }, { opacity: 1 }])
      card.style.opacity = '0.5'
      p.emit({ closing: true }); await nextTick(); await nextTick()
      expect(voicePanel.shown).toBe(false)
      expect(p.lines()).toHaveLength(11)
      expect(live(card).at(-1)!.frames).toEqual([{ opacity: 0.5 }, { opacity: 0 }])
      live(card).at(-1)!.onfinish!(); await nextTick()
      expect(p.lines()).toEqual([])
      p.page.unmount()
    })
    it('less motion: no animation, no picture', async () => {
      window.matchMedia = (() => ({ matches: true })) as never
      const p = await panel()
      p.emit({ list: 'driving', corner: 'top-left' }); p.visible.value = true
      await nextTick(); await nextTick()
      expect(runs).toEqual([])
      expect(document.querySelector('.panel-picture')).toBeNull()
      expect(p.lines()).toHaveLength(11)
      p.page.unmount()
    })
  })

  it('English rows keep their spaces around the bold words', () => {
    expect(voicePanelRows('driving', 'en')[3]!.parts).toEqual([{ text: 'Fit the ', bold: false }, { text: 'wet', bold: true }, { text: ' tyres', bold: false }])
  })
})
