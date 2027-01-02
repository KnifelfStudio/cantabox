// @vitest-environment happy-dom
import { describe, expect, it } from 'vitest'
import type { Cert } from '../api/certs'
import type { CoreStatus } from '../api/core'
import type { HealthReport, InboundHealth } from '../api/health'
import type { SystemStatus } from '../api/system'
import type { User } from '../api/users'
import { overviewIssues, uncheckedSources, type IssueSources } from './overviewIssues'

const DAY = 86_400_000
const NOW = Date.parse('2027-01-02T00:00:00Z')

const core = (over: Partial<CoreStatus> = {}): CoreStatus => ({ state: 'running', pid: 1, version: '1.14.11', uptime_seconds: 60, restarts: 0, last_error: '', ...over })
const port = (over: Partial<InboundHealth>): InboundHealth => ({ inbound_id: 1, name: 'JP', protocol: 'tuic', port: 29443, network: 'udp', state: 'ok', detail: '', ...over })
const health = (...inbounds: InboundHealth[]): HealthReport => ({ available: true, reason: '', checked_at: null, inbounds })
const user = (over: Partial<User>): User => ({ id: 1, name: 'u', enabled: true, quota_bytes: 0, expires_at: null, reset_day: 0, inbound_ids: [], created_at: '', note: '', used_bytes: 0, state: 'active', ...over })
const cert = (over: Partial<Cert>): Cert => ({
  id: 1, domain: 'a.com', source: 'acme', names: ['a.com'], challenge: 'dns-01', provider: 'cloudflare', status: 'issued', not_after: new Date(NOW + 60 * DAY).toISOString(),
  cert_file: '', key_file: '', last_result: 'ok', last_error: '', last_result_at: null, created_at: '', renewing: false, ...over,
})
const server = (used: number): SystemStatus => ({
  cpu_percent: 1, memory: { used_bytes: 1, total_bytes: 2 }, disk: { used_bytes: used, total_bytes: 100 },
  network: { rx_bytes_per_sec: 0, tx_bytes_per_sec: 0, rx_total_bytes: 0, tx_total_bytes: 0 }, uptime_seconds: 1, unavailable: [],
})
const ok: IssueSources = { core: core(), health: health(port({})), users: [user({})], certs: [cert({})], server: server(50) }
const issues = (over: Partial<IssueSources>) => overviewIssues({ ...ok, ...over }, NOW)

describe('overviewIssues', () => {
  it('都正常时没有事项；还没取到的不编造事项', () => {
    expect(issues({})).toEqual([])
    expect(overviewIssues({ core: null, health: null, users: null, certs: null, server: null }, NOW)).toEqual([])
  })

  it.each([
    ['stopped', '核心已停止', undefined],
    ['failed', '核心启动失败', { name: 'home', query: { open: 'logs' } }],
    ['not_installed', '还没有安装核心', { name: 'home', query: { open: 'versions' } }],
  ] as const)('核心 %s', (state, title, to) => {
    const [i] = issues({ core: core({ state }) })
    expect([i.tone, i.title, i.to]).toEqual(['error', title, to])
  })

  it('核心在运行但崩溃重启过：提醒并去看日志', () => {
    const [i] = issues({ core: core({ restarts: 2, last_error: 'boom' }) })
    expect([i.tone, i.detail]).toEqual(['warning', 'boom'])
    expect(i.to).toEqual({ name: 'home', query: { open: 'logs' } })
  })

  it('端口有问题的入站各一条，直达它的编辑框；无法检测的不算', () => {
    const got = issues({ health: health(port({ inbound_id: 3, state: 'occupied_by_other', detail: '被 nginx 占用' }), port({ inbound_id: 4, state: 'unknown' })) })
    expect(got).toHaveLength(1)
    expect(got[0].title).toContain('JP')
    expect(got[0].to).toEqual({ name: 'inbounds', query: { edit: '3' } })
  })

  it('同一种状态的用户合成一条：一个人直达编辑，几个人去用户页', () => {
    const one = issues({ users: [user({ id: 5, name: 'evan', state: 'exhausted' })] })
    expect([one[0].title, one[0].to]).toEqual(['evan 流量用尽', { name: 'users', query: { edit: '5' } }])
    const many = issues({ users: [user({ id: 5, name: 'evan', state: 'expired' }), user({ id: 6, name: 'bob', state: 'expired' })] })
    expect(many).toHaveLength(1)
    expect([many[0].title, many[0].to]).toEqual(['evan、bob 已到期', { name: 'users' }])
  })

  it('停用的用户不用处理；快到期是提醒', () => {
    expect(issues({ users: [user({ state: 'disabled' })] })).toEqual([])
    expect(issues({ users: [user({ state: 'expiring', expires_at: new Date(NOW + 3 * DAY).toISOString() })] })[0].tone).toBe('warning')
  })

  it.each([
    ['续签失败', { last_error: 'no permission' }, 'warning'],
    ['首次申请失败', { status: 'failed', not_after: null, last_error: 'x' }, 'error'],
    ['已过期', { not_after: new Date(NOW - DAY).toISOString() }, 'error'],
    ['上传的证书快到期（面板不会替它续）', { source: 'custom', not_after: new Date(NOW + 10 * DAY).toISOString() }, 'warning'],
  ] as [string, Partial<Cert>, string][])('证书：%s', (_, over, tone) => {
    const got = issues({ certs: [cert(over)] })
    expect(got.map((i) => i.tone)).toEqual([tone])
    expect(got[0].to).toEqual({ name: 'certs' })
  })

  it('自动续签的证书剩 30 天以内、没有报错：面板会处理，不打扰', () => {
    expect(issues({ certs: [cert({ not_after: new Date(NOW + 20 * DAY).toISOString() })] })).toEqual([])
  })

  it('磁盘到 90% 才算事', () => {
    expect(issues({ server: server(89) })).toEqual([])
    expect(issues({ server: server(90) })[0].tone).toBe('error')
  })

  it('要紧的排在提醒前面', () => {
    const got = issues({ users: [user({ state: 'expiring' })], certs: [cert({ not_after: new Date(NOW - DAY).toISOString() })] })
    expect(got.map((i) => i.tone)).toEqual(['error', 'warning'])
  })
})

describe('uncheckedSources', () => {
  it('没取到的要说出来，不能当成一切正常', () => {
    expect(uncheckedSources(ok)).toEqual([])
    expect(uncheckedSources({ ...ok, users: null, certs: null })).toEqual(['用户', '证书'])
  })

  it('核心在跑、端口还没检查完算没检查；核心没跑时端口本来就没得查', () => {
    const pending: HealthReport = { available: false, reason: 'pending', checked_at: null, inbounds: [] }
    expect(uncheckedSources({ ...ok, health: pending })).toEqual(['入站端口'])
    expect(uncheckedSources({ ...ok, core: core({ state: 'stopped' }), health: { ...pending, reason: 'not_running' } })).toEqual([])
  })
})
