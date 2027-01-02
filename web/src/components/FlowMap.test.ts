// @vitest-environment happy-dom
import { createApp, nextTick, type App } from 'vue'
import { createMemoryHistory, createRouter } from 'vue-router'
import { afterEach, expect, it } from 'vitest'
import type { Connection, ConnectionsReport } from '../api/connections'
import type { HealthReport } from '../api/health'
import type { Inbound } from '../api/inbounds'
import type { User } from '../api/users'
import { i18n } from '../i18n'
import FlowMap from './FlowMap.vue'

const apps: App[] = []
afterEach(() => {
  apps.splice(0).forEach((a) => a.unmount())
  document.body.innerHTML = ''
})

const inbound = (id: number, name: string, enabled = true) => ({ id, name, enabled, protocol: 'vless', port: 20000 + id }) as Inbound
const user = (id: number, name: string, over: Partial<User> = {}): User => ({
  id, name, enabled: true, quota_bytes: 100, expires_at: null, reset_day: 0, inbound_ids: [1], created_at: '', note: '', used_bytes: 10, state: 'active', ...over,
})
const conn = (inbound_id: number, user_id: number) => ({ inbound_id, user_id }) as Connection
const connections = (...list: Connection[]): ConnectionsReport => ({ available: true, reason: '', now: '', connections: list })
const health: HealthReport = {
  available: true, reason: '', checked_at: null,
  inbounds: [
    { inbound_id: 1, name: 'HK', protocol: 'vless', port: 20001, network: 'tcp', state: 'ok', detail: '' },
    { inbound_id: 2, name: 'JP', protocol: 'vless', port: 20002, network: 'tcp', state: 'not_listening', detail: '' },
  ],
}

async function mount(props: Record<string, unknown>) {
  const router = createRouter({ history: createMemoryHistory(), routes: ['home', 'inbounds', 'users'].map((name) => ({ path: `/${name}`, name, component: {} })) })
  const el = document.body.appendChild(document.createElement('div'))
  const app = createApp(FlowMap, { inbounds: [], users: [], health, connections: connections(), traffic: null, ...props }).use(i18n).use(router)
  app.mount(el)
  apps.push(app)
  await nextTick()
  return (name: string) => [...el.querySelectorAll('a')].find((a) => a.textContent?.includes(name))!
}

it('每行写出此刻的连接数，端口有问题的写明问题，点进去是它的编辑框', async () => {
  const row = await mount({
    inbounds: [inbound(1, 'HK'), inbound(2, 'JP'), inbound(3, 'US', false)],
    users: [user(7, 'alice')],
    connections: connections(conn(1, 7), conn(1, 7), conn(1, 0)),
  })
  expect(row('HK').textContent).toContain('3 连接')
  expect(row('JP').textContent).toContain('未监听')
  expect(row('US').textContent).toContain('已停用')
  expect(row('JP').getAttribute('href')).toBe('/inbounds?edit=2')
  expect(row('alice').textContent).toContain('2 连接')
  expect(row('alice').getAttribute('href')).toBe('/users?edit=7')
})

it('连接数取不到时写「—」，不写成 0', async () => {
  const row = await mount({ inbounds: [inbound(1, 'HK')], connections: { available: false, reason: 'not_running', now: '', connections: [] } })
  expect(row('HK').textContent).toContain('— 连接')
})

it('用尽配额的用户写明状态', async () => {
  const row = await mount({ users: [user(7, 'evan', { state: 'exhausted', used_bytes: 100 })] })
  expect(row('evan').textContent).toContain('流量用尽')
})
