// @vitest-environment jsdom
// User 28/11: Tutorial window, six ACC videos; the player loads only on play (privacy-enhanced YouTube).
import { mount } from '@vue/test-utils'
import { describe, expect, it } from 'vitest'
import { setLocale } from '~/i18n'
import Dialog from '~/components/TutorialDialog.vue'
import { TUTORIAL_VIDEOS, tutorialEmbedUrl } from '~/services/tutorial/tutorialVideos'

setLocale('it')

describe('TutorialDialog', () => {
  it('lists the six videos and loads no player until play', async () => {
    const wrapper = mount(Dialog, { attachTo: document.body })
    const items = document.querySelectorAll('.tu-list button')
    expect(items).toHaveLength(6)
    expect(document.querySelector('iframe')).toBeNull()
    ;(items[2] as HTMLButtonElement).click()
    await wrapper.vm.$nextTick()
    expect(document.querySelector('.tu-view h3')?.textContent).toBe('Stima pressioni')
    ;(document.querySelector('.tu-poster') as HTMLButtonElement).click()
    await wrapper.vm.$nextTick()
    expect(document.querySelector('iframe')?.getAttribute('src')).toMatch(/^https:\/\/www\.youtube-nocookie\.com\/embed\/[A-Za-z0-9_-]{11}\?autoplay=1/)
    wrapper.unmount()
  })

  it('every video has a valid id, and a bad id gives no player', () => {
    expect(TUTORIAL_VIDEOS).toHaveLength(6)
    for (const v of TUTORIAL_VIDEOS) expect(tutorialEmbedUrl(v.youtubeId)).not.toBeNull()
    expect(tutorialEmbedUrl('x"><script>')).toBeNull()
  })
})
