// @vitest-environment happy-dom
import { createApp, h, nextTick, ref, type App } from 'vue'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { i18n } from '../i18n'
import RouteSettingsDialog from './RouteSettingsDialog.vue'

let app: App
let el: HTMLElement
afterEach(() => {
  app.unmount()
  el.remove()
  document.body.innerHTML = ''
})

const flush = async () => {
  for (let i = 0; i < 6; i++) await nextTick()
}
const button = (text: string) => [...document.body.querySelectorAll('button')].find((b) => b.textContent?.trim() === text)!

// 先关着挂载再打开：表单在打开那一刻取服务端现在的值。
async function open(submit: (v: unknown) => Promise<void>) {
  const visible = ref(false)
  el = document.createElement('div')
  document.body.appendChild(el)
  app = createApp({
    render: () => h(RouteSettingsDialog, { modelValue: visible.value, final: 'warp', blockPrivate: false, outbounds: ['direct', 'warp'], submit }),
  }).use(i18n)
  app.mount(el)
  visible.value = true
  await flush()
}

describe('RouteSettingsDialog', () => {
  // 只拨开关也算改动，保存时两项一起交；兜底出站保持原值。
  it('saves the private-network switch together with the final outbound', async () => {
    const submit = vi.fn().mockResolvedValue(undefined)
    await open(submit)
    expect(button('保存').disabled).toBe(true)

    const toggle = document.body.querySelector<HTMLButtonElement>('[role="switch"]')!
    expect(document.body.querySelector(`label[for="${toggle.id}"]`)?.textContent).toContain('禁止访问内网与本机')
    toggle.click()
    await flush()
    button('保存').click()
    await flush()
    expect(submit).toHaveBeenCalledExactlyOnceWith({ final: 'warp', block_private: true })
  })
})
