// @vitest-environment jsdom
// User 28/11: Tutorial window, seven ACC videos; the player loads only on play (privacy-enhanced YouTube).
import { mount } from '@vue/test-utils'
import { describe, expect, it, vi } from 'vitest'
import { setLocale } from '~/i18n'
import TutorialTrigger from '~/components/TutorialTrigger.vue'
import Dialog from '~/components/TutorialDialog.vue'
import { TUTORIAL_VIDEOS, tutorialEmbedUrl } from '~/services/tutorial/tutorialVideos'

setLocale('it')

describe('TutorialDialog', () => {
  it('opens the requested lesson and restores focus on close', async () => {
    const w = mount(TutorialTrigger, {
      attachTo: document.body,
      props: { initialVideo: 'pitwall' },
      global: { components: { TutorialDialog: Dialog }, stubs: { teleport: true } },
    })
    try {
      const trigger = w.get('button[aria-haspopup="dialog"]')
      expect(w.findComponent(Dialog).exists()).toBe(false)
      await trigger.trigger('click')
      expect(w.get('.tu-link').attributes('href')).toBe('https://www.youtube.com/watch?v=TreVrN-LSRA')
      w.getComponent(Dialog).vm.$emit('close')
      await w.vm.$nextTick()
      await w.vm.$nextTick()
      expect(w.findComponent(Dialog).exists()).toBe(false)
      expect(document.activeElement).toBe(trigger.element)
    } finally {
      w.unmount()
    }
  })

  it('lists the seven videos and loads no player until play', async () => {
    const wrapper = mount(Dialog, { attachTo: document.body })
    const items = document.querySelectorAll('.tu-list button')
    expect(items).toHaveLength(7)
    expect(document.querySelector('iframe')).toBeNull()
    ;(items[2] as HTMLButtonElement).click()
    await wrapper.vm.$nextTick()
    expect(document.querySelector('.tu-view h3')?.textContent).toBe('Pressioni dopo tre giri')
    ;(document.querySelector('.tu-poster') as HTMLButtonElement).click()
    await wrapper.vm.$nextTick()
    expect(document.querySelector('iframe')?.getAttribute('src')).toMatch(/^https:\/\/www\.youtube-nocookie\.com\/embed\/u4qdW_ohO2U\?autoplay=1/)
    const frame = document.querySelector('iframe')!
    expect(new URL(frame.src).searchParams.get('enablejsapi')).toBe('1')
    const send = vi.spyOn(frame.contentWindow!, 'postMessage')
    frame.dispatchEvent(new Event('load'))
    expect(send).toHaveBeenCalledWith(JSON.stringify({ event: 'command', func: 'playVideo', args: [] }), 'https://www.youtube-nocookie.com')
    ;(items[1] as HTMLButtonElement).click()
    await wrapper.vm.$nextTick()
    expect(document.querySelector('iframe')).toBeNull()
    wrapper.unmount()
  })

  it('retains the play control and retries the thumbnail on a different video', async () => {
    const w = mount(Dialog, { global: { stubs: { teleport: true } } })
    await w.get('.tu-poster img').trigger('error')
    expect(w.find('.tu-poster img').exists()).toBe(false)
    expect(w.find('.tu-play').exists()).toBe(true)
    await w.findAll('.tu-list button')[1]!.trigger('click')
    expect(w.find('.tu-poster img').exists()).toBe(true)
    w.unmount()
  })

  it('opens both Pitwall lessons directly and loads the remote strategy only on play', async () => {
    const w = mount(Dialog, { props: { initialVideo: 'pitwall' }, global: { stubs: { teleport: true } } })
    expect(w.get('.tu-link').attributes('href')).toBe('https://www.youtube.com/watch?v=TreVrN-LSRA')
    const buttons = w.findAll('.tu-list button')
    expect(buttons[5]!.attributes('aria-current')).toBe('true')
    await buttons[6]!.trigger('click')
    expect(w.get('.tu-link').attributes('href')).toBe('https://www.youtube.com/watch?v=4RA62eS3rTY')
    expect(w.find('iframe').exists()).toBe(false)
    await w.get('.tu-poster').trigger('click')
    expect(w.get('iframe').attributes('src')).toContain('/embed/4RA62eS3rTY?autoplay=1')
    w.unmount()
  })

  it('every video has a valid id, and a bad id gives no player', () => {
    expect(TUTORIAL_VIDEOS).toHaveLength(7)
    for (const v of TUTORIAL_VIDEOS) expect(tutorialEmbedUrl(v.youtubeId)).not.toBeNull()
    // the seven videos of the channel, each once (28/11)
    expect(new Set(TUTORIAL_VIDEOS.map(v => v.youtubeId)).size).toBe(7)
    expect(tutorialEmbedUrl('x"><script>')).toBeNull()
  })
})
