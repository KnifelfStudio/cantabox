// @vitest-environment happy-dom
import { createApp, nextTick, ref, type App } from 'vue'
import { createMemoryHistory, createRouter } from 'vue-router'
import { afterEach, expect, it, vi } from 'vitest'
import type { User } from '../api/users'
import { i18n } from '../i18n'
import UsersView from './UsersView.vue'

// 用户数据换成固定的两个人：要验证的是勾选、确认与发出的批量请求。
const batch = vi.hoisted(() => vi.fn())
vi.mock('../composables/useUsers', () => {
  const person = (id: number, name: string): User => ({ id, name, enabled: true, quota_bytes: 0, expires_at: null, reset_day: 0, inbound_ids: [], created_at: `2026-01-0${id}T00:00:00Z`, note: '', used_bytes: 0, state: 'active' })
  return {
    useUsers: () => ({ users: ref([person(1, 'alice'), person(2, 'bob')]), inbounds: ref([]), loaded: ref(true), loadError: ref(''), traffic: ref(null), load: vi.fn(async () => {}), batch }),
  }
})
vi.mock('../composables/useConnections', () => ({ useConnections: () => ({ report: ref(null), loadError: ref(''), closeUser: vi.fn() }) }))
vi.mock('../composables/useMediaQuery', () => ({ useIsMobile: () => ref(false) }))

let app: App
afterEach(() => {
  app.unmount()
  document.body.innerHTML = ''
  batch.mockReset()
})

const flush = async () => {
  for (let i = 0; i < 8; i++) await nextTick()
}
async function mount() {
  batch.mockResolvedValue({ changed: 2, skipped: 0 })
  const router = createRouter({ history: createMemoryHistory(), routes: [{ path: '/users', component: UsersView }] })
  await router.push('/users')
  app = createApp(UsersView).use(i18n).use(router)
  app.mount(document.body.appendChild(document.createElement('div')))
  await flush()
}
const labelled = (name: string) => document.body.querySelector<HTMLElement>(`[aria-label="${name}"]`)
const button = (text: string, within: ParentNode = document.body) => [...within.querySelectorAll<HTMLElement>('button')].find((b) => b.textContent?.trim() === text)!
const menuItem = (text: string) => [...document.body.querySelectorAll<HTMLElement>('[role="menuitem"]')].find((b) => b.textContent?.trim() === text)!
const confirmBox = () => document.body.querySelector<HTMLElement>('[role="alertdialog"]')
async function click(el: HTMLElement) {
  el.click()
  await flush()
}
// reka 的下拉菜单用键盘打开。
async function openMenu(trigger: HTMLElement) {
  trigger.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true }))
  await flush()
}

it('勾选本页后一次停用', async () => {
  await mount()
  await click(labelled('选择本页')!)
  expect(document.body.textContent).toContain('已选 2 个')
  await click(button('停用'))
  expect(batch).toHaveBeenCalledExactlyOnceWith('disable', [1, 2])
})

it('删除要先确认', async () => {
  await mount()
  await click(labelled('选择 bob')!)
  await click(button('删除'))
  expect(batch).not.toHaveBeenCalled()
  await click(button('删除', confirmBox()!))
  expect(batch).toHaveBeenCalledExactlyOnceWith('delete', [2])
})

it('搜索条件一变就清空选择，不会操作到看不见的用户', async () => {
  await mount()
  await click(labelled('选择 bob')!)
  const search = labelled('搜索名称或备注') as HTMLInputElement
  search.value = 'ali'
  search.dispatchEvent(new Event('input'))
  await flush()
  expect(document.body.textContent).not.toContain('已选')
})

it('行菜单里重置一个用户的流量', async () => {
  await mount()
  await openMenu(labelled('alice 的更多操作')!)
  await click(menuItem('重置流量'))
  await click(button('重置', confirmBox()!))
  expect(batch).toHaveBeenCalledExactlyOnceWith('reset_traffic', [1])
})

it('工具条里重置全部用户的流量，与勾选无关', async () => {
  await mount()
  await openMenu(button('更多操作'))
  await click(menuItem('重置全部流量'))
  await click(button('重置', confirmBox()!))
  expect(batch).toHaveBeenCalledExactlyOnceWith('reset_traffic', [1, 2])
})

it('批量操作成功后清空勾选，之前勾的人不会混进下一次操作；失败则保留，好改了再试', async () => {
  await mount()
  await click(labelled('选择 bob')!)
  batch.mockRejectedValueOnce(new Error('核心拒绝了配置'))
  await click(button('停用'))
  expect(document.body.textContent).toContain('已选 1 个')
  await click(button('停用'))
  expect(document.body.textContent).not.toContain('已选')
})
