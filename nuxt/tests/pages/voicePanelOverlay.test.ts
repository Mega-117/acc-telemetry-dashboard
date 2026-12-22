// @vitest-environment jsdom
// PIP-813: the panel shown while the talk key is held - the approved draft's sentences, Ctrl+K hidden meanwhile.
import { mount } from '@vue/test-utils'
import { nextTick, ref } from 'vue'
import { afterEach, describe, expect, it, vi } from 'vitest'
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

  it('English rows keep their spaces around the bold words', () => {
    expect(voicePanelRows('driving', 'en')[3]!.parts).toEqual([{ text: 'Fit the ', bold: false }, { text: 'wet', bold: true }, { text: ' tyres', bold: false }])
  })
})
