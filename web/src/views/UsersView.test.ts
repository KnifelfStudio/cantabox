// @vitest-environment happy-dom
import { createApp, nextTick, ref, type App } from 'vue'
import { createMemoryHistory, createRouter } from 'vue-router'
import { afterEach, expect, it, vi } from 'vitest'
import type { User } from '../api/users'
import { i18n } from '../i18n'
import UsersView from './UsersView.vue'

// 用户数据换成固定的一份、对话框换成只写出在编辑谁：要验证的是带 ?edit= 进来时打开的是哪一个用户。
vi.mock('../composables/useUsers', () => ({
  useUsers: () => ({
    users: ref([{ id: 7, name: 'evan', enabled: true, quota_bytes: 0, expires_at: null, reset_day: 0, inbound_ids: [], created_at: '', note: '', used_bytes: 0, state: 'active' } satisfies User]),
    inbounds: ref([]), loaded: ref(true), loadError: ref(''), traffic: ref(null), load: vi.fn(async () => {}),
  }),
}))
vi.mock('../composables/useConnections', () => ({ useConnections: () => ({ report: ref(null), loadError: ref(''), closeUser: vi.fn() }) }))
vi.mock('../composables/useMediaQuery', () => ({ useIsMobile: () => ref(true) }))
vi.mock('../components/UserDialog.vue', () => ({
  default: (props: { modelValue: boolean; target: User | null }) => (props.modelValue ? `editing ${props.target?.name}` : null),
}))

let app: App | undefined
afterEach(() => {
  app?.unmount()
  document.body.innerHTML = ''
})

async function visit(path: string) {
  const router = createRouter({ history: createMemoryHistory(), routes: [{ path: '/users', name: 'users', component: UsersView }] })
  await router.push(path)
  const el = document.body.appendChild(document.createElement('div'))
  app = createApp(UsersView).use(i18n).use(router)
  app.mount(el)
  await vi.waitFor(() => expect(router.currentRoute.value.fullPath).toBe('/users'))
  await nextTick()
  return el
}

it('?edit=<id> 打开这个用户的编辑框，随后去掉参数，刷新不会再弹', async () => {
  expect((await visit('/users?edit=7')).textContent).toContain('editing evan')
})

it('用户已不在时不打开编辑框', async () => {
  expect((await visit('/users?edit=99')).textContent).not.toContain('editing')
})
