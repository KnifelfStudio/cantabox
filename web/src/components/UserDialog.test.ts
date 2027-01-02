// @vitest-environment happy-dom
import { createApp, h, nextTick, ref, type App } from 'vue'
import { afterEach, expect, it, vi } from 'vitest'
import { i18n } from '../i18n'
import UserDialog from './UserDialog.vue'

let app: App
afterEach(() => {
  app.unmount()
  document.body.innerHTML = ''
})

const flush = async () => {
  for (let i = 0; i < 6; i++) await nextTick()
}
const button = (text: string) => [...document.body.querySelectorAll('button')].find((b) => b.textContent?.trim() === text)!
// 按标签找输入框，顺带保证它有无障碍名称。
function field(label: string): HTMLInputElement {
  const l = [...document.body.querySelectorAll('label')].find((x) => x.textContent?.trim() === label)!
  return document.getElementById(l.htmlFor) as HTMLInputElement
}
async function type(input: HTMLInputElement, value: string) {
  input.value = value
  input.dispatchEvent(new Event('input'))
  await flush()
}

it('在「基础」页填备注，保存时去掉首尾空白', async () => {
  const submit = vi.fn().mockResolvedValue(undefined)
  const visible = ref(false)
  app = createApp({ render: () => h(UserDialog, { modelValue: visible.value, target: null, inbounds: [], submit }) }).use(i18n)
  app.mount(document.body.appendChild(document.createElement('div')))
  visible.value = true
  await flush()

  await type(field('名称'), 'wang')
  expect(field('备注').maxLength).toBe(256)
  await type(field('备注'), '  给老王的  ')
  button('创建').click()
  await flush()
  expect(submit.mock.calls[0][0]).toMatchObject({ name: 'wang', note: '给老王的' })
})
