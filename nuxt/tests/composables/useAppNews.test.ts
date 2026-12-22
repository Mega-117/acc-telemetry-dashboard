// @vitest-environment jsdom
import { flushPromises, mount } from '@vue/test-utils'
import { nextTick, ref } from 'vue'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import AppNews from '~/components/news/AppNews.vue'
import { useAppNews } from '~/composables/useAppNews'
import { setLocale } from '~/i18n'
import { APP_NEWS_SEEN_KEY, APP_NEWS_VERSION, baseVersion, newsToShow } from '~/services/news/appNews'

const intro = vi.hoisted(() => ({ decided: null as any, visible: null as any, firstTime: null as any }))
vi.mock('~/composables/useOnboardingIntro', () => ({ useOnboardingIntro: () => intro }))
const notes = vi.hoisted(() => [] as unknown[])
vi.mock('~/services/usage/featureUseNote', () => ({ noteFeatureUse: (note: unknown) => notes.push(note) }))

const states = new Map<string, ReturnType<typeof ref>>()
let version: () => Promise<unknown>
const shown = () => document.querySelector('[data-app-news]')
/** A new start of the program: the session's memory is empty, localStorage stays. */
async function start() {
  states.clear()
  const wrapper = mount(AppNews, { global: { stubs: { NuxtLink: true } } })
  mounted.push(wrapper)
  await flushPromises()
  return wrapper
}
const mounted: ReturnType<typeof mount>[] = []
beforeEach(() => {
  localStorage.clear(); states.clear(); notes.length = 0; setLocale('it')
  intro.decided = ref(true); intro.visible = ref(false); intro.firstTime = ref(false)
  version = async () => ({ suite: `${APP_NEWS_VERSION}-dev.9`, baseVersion: APP_NEWS_VERSION })
  vi.stubGlobal('useRuntimeConfig', () => ({ app: { baseURL: '/' } }))
  vi.stubGlobal('useState', (key: string, init: () => unknown) => { if (!states.has(key)) states.set(key, ref(init())); return states.get(key) })
  Object.assign(window, { electronAPI: { localIdentityRole: 'primary', getSuiteVersion: () => version() } })
})
afterEach(() => { mounted.splice(0).forEach(w => w.unmount()); vi.restoreAllMocks(); vi.unstubAllGlobals(); delete (window as any).electronAPI; document.body.innerHTML = '' })

describe('Novità', () => {
  it('opens once per PC: closing it is what marks it seen, a program closed before shows it again', async () => {
    const first = await start()
    expect(shown()?.textContent).toContain('Nuova automazione Box')
    expect(document.body.textContent).toContain(`Versione ${APP_NEWS_VERSION}`)
    first.unmount(); await nextTick()
    const second = await start()
    expect(shown()).not.toBeNull()
    document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape' })); await flushPromises()
    expect(localStorage.getItem(APP_NEWS_SEEN_KEY)).toBe('1')
    second.unmount(); await nextTick()
    await start()
    expect(shown()).toBeNull()
    expect(notes).toEqual([{ event: 'news.opened', reason: 1 }, { event: 'news.opened', reason: 1 }])
  })

  it('never opens by itself in a browser, in a second window, for another version or for one it cannot read', async () => {
    for (const api of [undefined, { localIdentityRole: 'secondary', getSuiteVersion: () => version() }]) {
      Object.assign(window, { electronAPI: api }); (await start()).unmount()
      expect(shown()).toBeNull()
    }
    Object.assign(window, { electronAPI: { localIdentityRole: 'primary', getSuiteVersion: () => version() } })
    for (const answer of [{ suite: '0.5.6' }, { suite: null }, { suite: '0.5.6', baseVersion: '0.5.5xxx' }, { suite: '0.5.6', baseVersion: '0.5.5' }, { suite: '0.5.5xxx' }, null, 'reject']) {
      version = async () => { if (answer === 'reject') throw new Error('no'); return answer }
      ;(await start()).unmount()
      expect(shown()).toBeNull()
    }
    expect(localStorage.getItem(APP_NEWS_SEEN_KEY)).toBeNull()
  })

  it('waits for the introduction; a new user sees only that one, now and at the next start', async () => {
    intro.decided.value = false
    await start()
    expect(shown()).toBeNull()
    intro.firstTime.value = true; intro.visible.value = true; intro.decided.value = true; await flushPromises()
    intro.visible.value = false; await flushPromises()
    expect(shown()).toBeNull()
    expect(localStorage.getItem(APP_NEWS_SEEN_KEY)).toBe('1')
  })

  it('shows the news after a newer introduction to someone who already knew the program (0.5.4 -> 0.5.5)', async () => {
    intro.decided.value = false
    await start()
    intro.visible.value = true; intro.decided.value = true; await flushPromises()
    expect(shown()).toBeNull()
    intro.visible.value = false; await flushPromises()
    expect(shown()).not.toBeNull()
  })

  it('does not open over an introduction reopened while the version is being read, but after it', async () => {
    let answer!: (v: unknown) => void
    version = () => new Promise(resolve => { answer = resolve })
    await start()
    intro.visible.value = true; answer({ suite: APP_NEWS_VERSION }); await flushPromises()
    expect(shown()).toBeNull()
    version = async () => ({ suite: APP_NEWS_VERSION })
    intro.visible.value = false; await flushPromises()
    expect(shown()).not.toBeNull()
  })

  it('reopens from Impostazioni even when seen, in English too, and works with localStorage refused', async () => {
    vi.spyOn(Storage.prototype, 'setItem').mockImplementation(() => { throw new Error('full') })
    setLocale('en')
    await start()
    useAppNews().close(); await flushPromises()
    expect(await useAppNews().showIfNew()).toBe(false)
    useAppNews().open(); await flushPromises()
    expect(shown()?.textContent).toContain('New Box automation')
  })

  it('an introduction that starts over news opened by hand hides them until it is closed (Astra 22/12)', async () => {
    intro.decided.value = false
    await start()
    useAppNews().open(); await flushPromises()
    expect(shown()).not.toBeNull()
    intro.visible.value = true; intro.decided.value = true; await flushPromises()
    expect(shown()).toBeNull()
    expect(localStorage.getItem(APP_NEWS_SEEN_KEY)).toBeNull()
    intro.visible.value = false; await flushPromises()
    expect(shown()).not.toBeNull()
  })

  it('news left open by an account that went away do not stay for the next one (Fable 22/12)', async () => {
    const first = await start()
    expect(shown()).not.toBeNull()
    first.unmount(); await nextTick()
    // same program, same memory: the next account is new and gets the introduction only
    intro.firstTime.value = true; intro.visible.value = true
    mounted.push(mount(AppNews, { global: { stubs: { NuxtLink: true } } })); await flushPromises()
    expect(shown()).toBeNull()
    intro.visible.value = false; await flushPromises()
    expect(shown()).toBeNull()
  })

  it('remembers each version apart: going back to an older one does not forget the newer', async () => {
    localStorage.setItem('rc:news-seen:0.5.6', '1')
    await start()
    useAppNews().close(); await flushPromises()
    expect(localStorage.getItem('rc:news-seen:0.5.6')).toBe('1')
    expect(localStorage.getItem(`rc:news-seen:${APP_NEWS_VERSION}`)).toBe('1')
  })

  it('reads the base version', () => {
    expect([baseVersion({ suite: '0.5.5-dev.12' }), baseVersion({ suite: '0.5.6', baseVersion: '0.5.6' }), baseVersion({ suite: 'x' }), baseVersion(null)])
      .toEqual(['0.5.5', '0.5.6', null, null])
    expect(newsToShow({ suite: APP_NEWS_VERSION }, false)).toBe(true)
    expect(newsToShow({ suite: APP_NEWS_VERSION }, true)).toBe(false)
  })
})
