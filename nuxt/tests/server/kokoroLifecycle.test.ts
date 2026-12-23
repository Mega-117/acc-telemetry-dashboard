import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { describe, expect, it, vi } from 'vitest'
import italian from '../../app/i18n/it/refsEditor'
import english from '../../app/i18n/en/refsEditor'
import { useVoiceLabRuntime } from '../../app/composables/useVoiceLabRuntime'

const refsEditor = italian.refsEditor, refsEditorEn = english.refsEditor
const stopRoute = readFileSync(resolve(process.cwd(), 'server/api/dev/kokoro-stop.post.ts'), 'utf8')
const voiceLab = readFileSync(resolve(process.cwd(), 'app/pages/dev-voice-lab.vue'), 'utf8')
const app = readFileSync(resolve(process.cwd(), 'app/app.vue'), 'utf8')
const lifecycle = readFileSync(resolve(process.cwd(), 'app/composables/useKokoroVoiceLabLifecycle.ts'), 'utf8')
const spotterRuntime = readFileSync(resolve(process.cwd(), 'app/pages/spotter-audio-runtime.vue'), 'utf8')
const spotterPage = readFileSync(resolve(process.cwd(), 'app/pages/spotter.vue'), 'utf8')

describe('kokoro VoiceLab lifecycle', () => {
  it('non spegne processi Kokoro non gestiti da ACC Suite', () => {
    // Ownership is enforced by the same controller used by Electron.
    expect(stopRoute).toContain('managedKokoro().stop()')
    expect(stopRoute).not.toMatch(/process\.kill|taskkill|spawn\(/)
  })

  it('usa una finestra idle di 10 secondi fuori dal VoiceLab', () => {
    expect(lifecycle).toContain("import { useVoiceLabRuntime } from './useVoiceLabRuntime'")
    expect(lifecycle).toContain('KOKORO_IDLE_SHUTDOWN_MS = 10_000')
    expect(lifecycle).toContain("VOICE_LAB_MARKER = 'kokoro-voice-lab-active'")
    expect(lifecycle).toContain("window.location.pathname.replace(/\\/+$/, '') === VOICE_LAB_PATH")
    expect(lifecycle).toContain('const voiceLabRuntime = useVoiceLabRuntime()')
    expect(lifecycle).toContain('voiceLabRuntime.kokoroStop()')
    expect(app).toContain('kokoroVoiceLabLifecycle.leaveVoiceLab()')
    expect(app).toContain('kokoroVoiceLabLifecycle.resumePendingLeaveIfNeeded()')
    expect(voiceLab).toContain('kokoroLifecycle.beginWork()')
    expect(voiceLab).toContain('kokoroLifecycle.endWork()')
  })

  it('importa esplicitamente il runtime vocale nelle route di produzione', () => {
    expect(spotterRuntime).toContain("import { useVoiceLabRuntime } from '~/composables/useVoiceLabRuntime'")
    expect(spotterPage).toContain("import { useVoiceLabRuntime } from '~/composables/useVoiceLabRuntime'")
    expect(voiceLab).toContain("import { useVoiceLabRuntime } from '~/composables/useVoiceLabRuntime'")
  })

  it('rende espliciti autosave, anteprima e azioni globali per il pilota', () => {
    const toggle = readFileSync(resolve(process.cwd(), 'app/components/ui/RacingSwitch.vue'), 'utf8')
    const timing = readFileSync(resolve(process.cwd(), 'app/components/voice/ReferenceTiming.vue'), 'utf8')
    expect(refsEditor.preview).toBe('Voce di anteprima')
    expect(voiceLab).toContain('scheduleReferenceAutoSave(pointScopedId(entry))')
    expect(voiceLab).toContain(`:aria-label="t('refsEditor.phrase')"`)
    expect(voiceLab).toContain('reference-listen')
    expect(refsEditor.speed).toBe('Velocità voce')
    expect(voiceLab).toContain('option v-for="speed in TRACK_VOICE_SPEED_OPTIONS"')
    expect(voiceLab).toContain('<ReferenceTiming')
    expect(timing).toContain("t('refsEditor.timing.title')")
    expect(voiceLab).toContain(`<RacingSwitch class="reference-availability" :label="t('refsEditor.use')" :model-value="shownReference.enabled !== false"`)
    expect(toggle).toContain('role="switch"')
    expect(toggle).toContain(':aria-checked="modelValue"')
    expect(refsEditor.update).toContain('Aggiorna audio (')
    expect(voiceLab).toContain("t('refsEditor.resetTiming')")
    expect(voiceLab).toContain('window.confirm(')
    expect(refsEditor.resetAsk).toContain('Vale per tutte le voci. I testi non cambiano.')
    expect(voiceLab).toContain('referencesWithStaleAudio')
    expect(voiceLab).toContain('referencesNeedingAudioUpdate')
    expect(voiceLab).toContain('flushReferenceAutoSaves()')
    expect(voiceLab).toContain("window.addEventListener('pagehide', handleVoiceLabPageHide)")
  })

  it('keeps outgoing draft writes alive and sends the audio pair as a normal request', async () => {
    const post = vi.spyOn(globalThis, 'fetch').mockImplementation(async () => Response.json({ ok: true }))
    try {
      const runtime = useVoiceLabRuntime()
      const draft = { points: [{ id: 'ref', text: 'Frena' }] }
      const pair = { ...draft, pair: { language: 'it', correlationId: 'qa', clips: { if_sara: 'a', im_nicola: 'b' } } }
      await runtime.writeVoicePoints(draft)
      await runtime.writeVoicePoints(pair)
      expect(post).toHaveBeenCalledTimes(2)
      expect(post).toHaveBeenNthCalledWith(1, expect.stringMatching(/voice-lab\/voice-points$/),
        expect.objectContaining({ method: 'POST', keepalive: true, body: JSON.stringify(draft) }))
      expect(post).toHaveBeenNthCalledWith(2, expect.stringMatching(/voice-lab\/voice-points$/),
        expect.objectContaining({ method: 'POST', keepalive: false, body: JSON.stringify(pair) }))
    } finally {
      post.mockRestore()
    }
  })

  it('ricarica i riferimenti senza azzerare il giro gia pronunciato', () => {
    expect(spotterRuntime).toContain('subscribeTrackVoiceReferencesChanged(async () =>')
    expect(spotterRuntime).toContain("phase !== 'active' || previousPhase === 'active'")
    expect(spotterRuntime).not.toMatch(/subscribeTrackVoiceReferencesChanged[\s\S]{0,180}resetTrackVoiceReferenceLapState/)
  })
})

describe('voice engine wording shown to the pilot (audit 09/11)', () => {
  // Messages only: code names, events and keys keep "kokoro".
  const shownKokoro = /(?:push\(|serverMessage\.value = |Error\(|message: |Error\.value = |\|\| )['`][^'`\n]*Kokoro/
  it('says "motore vocale" and "si spegnerà", never "Kokoro"', () => {
    expect(lifecycle).not.toMatch(shownKokoro)
    expect(voiceLab).not.toMatch(shownKokoro)
    expect(lifecycle).toContain("push(t('refsEditor.engine.closing')")
    expect(refsEditor.engine.closing).toBe('Il motore vocale si spegnerà tra 10 secondi.')
    for (const words of [refsEditor, refsEditorEn]) expect(JSON.stringify(words)).not.toMatch(/Kokoro|localhost|\.log/)
    expect(voiceLab).not.toContain('regola Kokoro)')
  })
})
