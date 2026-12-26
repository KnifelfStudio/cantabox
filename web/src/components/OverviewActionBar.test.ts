// @vitest-environment happy-dom
import { createApp, nextTick } from 'vue'
import { afterEach, describe, expect, it } from 'vitest'
import { i18n } from '../i18n'
import OverviewActionBar from './OverviewActionBar.vue'

afterEach(() => (document.body.innerHTML = ''))

describe('OverviewActionBar', () => {
  // 面板与核心各有各的更新，红点要落在对应的按钮上。
  it.each([
    { name: 'neither', props: { updateAvailable: false, coreUpdateAvailable: false }, want: [] },
    { name: 'the panel', props: { updateAvailable: true, coreUpdateAvailable: false }, want: ['面板更新'] },
    { name: 'the core', props: { updateAvailable: false, coreUpdateAvailable: true }, want: ['核心版本'] },
  ])('marks the button that has an update: $name', async ({ props, want }) => {
    const el = document.body.appendChild(document.createElement('div'))
    const app = createApp(OverviewActionBar, { core: null, busy: null, ...props }).use(i18n)
    app.mount(el)
    await nextTick()
    const marked = [...el.querySelectorAll('button')].filter((b) => b.querySelector('[aria-label="有新版本"]'))
    expect(marked.map((b) => b.textContent?.trim())).toEqual(want)
    app.unmount()
  })
})
