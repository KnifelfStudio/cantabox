// @vitest-environment happy-dom
import { createApp, h, nextTick, reactive } from 'vue'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { i18n } from '../i18n'
import ShareDialog from './ShareDialog.vue'

const fetchShareLinks = vi.hoisted(() => vi.fn())
vi.mock('../api/share', async (orig) => ({ ...(await orig<typeof import('../api/share')>()), fetchShareLinks }))

// 两个用户，对话框才会把名字画出来。
const links = (a: string, b: string) => [a, b].map((name, i) => ({ user_id: i, name, links: [], subscription_url: '' }))
const deferred = <T,>() => {
  let resolve!: (v: T) => void
  const promise = new Promise<T>((r) => (resolve = r))
  return { promise, resolve }
}
const flush = async () => {
  for (let i = 0; i < 6; i++) await nextTick()
}

afterEach(() => {
  document.body.innerHTML = ''
  fetchShareLinks.mockReset()
})

// 慢响应不能盖掉后来打开的对话框：关闭再打开别的用户时，标题与内容必须是同一个人的。
it('ignores a slow response from a previous opening', async () => {
  const slow = deferred<ReturnType<typeof links>>()
  fetchShareLinks.mockReturnValueOnce(slow.promise).mockResolvedValueOnce(links('bob', 'dave'))
  const state = reactive({ open: false, ids: [] as number[], title: 'everyone' })
  const el = document.createElement('div')
  document.body.appendChild(el)
  createApp({
    render: () => h(ShareDialog, { modelValue: state.open, 'onUpdate:modelValue': (v: boolean) => (state.open = v), userIds: state.ids, title: state.title }),
  })
    .use(i18n)
    .mount(el)
  await flush()
  state.open = true // 第一次打开：请求挂着
  await flush()
  state.open = false
  await flush()
  state.ids = [2]
  state.title = 'bob'
  state.open = true
  await flush()
  slow.resolve(links('alice', 'carol')) // 第一次打开的响应此刻才回来
  await flush()

  const text = document.body.textContent ?? ''
  expect(text).toContain('bob')
  expect(text).not.toContain('alice')
})

// 一键导入跟着选中的格式走，位置在复制与保存图片之间。
it('offers one-click import for the selected format between copy and save', async () => {
  fetchShareLinks.mockResolvedValue([{ user_id: 1, name: 'alice', links: [], subscription_url: 'https://a.example/sub/tok' }])
  const state = reactive({ open: false })
  const el = document.createElement('div')
  document.body.appendChild(el)
  createApp({
    render: () => h(ShareDialog, { modelValue: state.open, 'onUpdate:modelValue': (v: boolean) => (state.open = v), userIds: [1], title: 'alice' }),
  })
    .use(i18n)
    .mount(el)
  state.open = true
  await flush()

  const importLink = () => [...document.querySelectorAll('a')].find((a) => a.textContent?.trim() === '一键导入')
  const pick = async (label: string) => {
    ;[...document.querySelectorAll('button')].find((b) => b.textContent?.trim() === label)!.click()
    await flush()
  }

  const row = [...importLink()!.parentElement!.children].map((c) => c.textContent?.trim())
  expect(row).toEqual(['复制', '一键导入', '保存图片'])
  expect(importLink()!.getAttribute('href')).toBe('clash://install-config?url=https%3A%2F%2Fa.example%2Fsub%2Ftok&name=alice')

  await pick('CantaBox')
  expect(importLink()!.getAttribute('href')).toBe('cantabox://install-config?url=https%3A%2F%2Fa.example%2Fsub%2Ftok%3Fformat%3Dcantabox&name=alice')

  await pick('v2ray')
  expect(importLink()).toBeUndefined()
})
