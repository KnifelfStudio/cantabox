import type { RouteLocationRaw } from 'vue-router'
import type { Cert } from '../api/certs'
import type { CoreStatus } from '../api/core'
import type { HealthReport, InboundHealth } from '../api/health'
import type { SystemStatus } from '../api/system'
import type { User, UserState } from '../api/users'
import { t } from '../i18n'
import { formatBytes } from './bytes'
import { certProblem, daysLeft, expiryLevel } from './certs'
import { healthDetail, problems } from './health'
import { formatDateTime } from './time'
import { expiryText, usageText } from './users'
import { percentOf, usageLevel } from './vitals'

/** 总览上要管理员处理的一件事。 */
export interface Issue {
  key: string
  /** error 已经影响使用，warning 放着不管会影响。 */
  tone: 'error' | 'warning'
  title: string
  detail: string
  /** 按钮上的字；没有按钮的（磁盘）为空串。 */
  action: string
  /** 去哪里处理。 */
  to?: RouteLocationRaw
  /** 不用离开总览、点了就执行的操作。 */
  run?: 'start'
}

/** 事项的来源；null 是还没取到。 */
export interface IssueSources {
  core: CoreStatus | null
  health: HealthReport | null
  users: User[] | null
  certs: Cert[] | null
  server: SystemStatus | null
}

const open = (dialog: 'logs' | 'versions'): RouteLocationRaw => ({ name: 'home', query: { open: dialog } })

function coreIssue(core: CoreStatus): Issue | null {
  const logs = { action: t('overview.issues.seeLogs'), to: open('logs') }
  switch (core.state) {
    case 'not_installed':
      return { key: 'core', tone: 'error', title: t('overview.issues.coreMissing'), detail: t('overview.issues.coreMissingDetail'), action: t('overview.issues.install'), to: open('versions') }
    case 'stopped':
      return { key: 'core', tone: 'error', title: t('overview.issues.coreStopped'), detail: core.last_error || t('overview.issues.coreStoppedDetail'), action: t('core.start'), run: 'start' }
    case 'failed':
      return { key: 'core', tone: 'error', title: t('overview.issues.coreFailed'), detail: core.last_error, ...logs }
    default:
      return core.last_error ? { key: 'core', tone: 'warning', title: t('overview.issues.coreErrored'), detail: core.last_error, ...logs } : null
  }
}

const portIssue = (i: InboundHealth): Issue => ({
  key: `port-${i.inbound_id}`,
  tone: 'error',
  title: t('overview.issues.port', { name: i.name, state: t(`health.states.${i.state}`) }),
  detail: healthDetail(i),
  action: t('overview.issues.fixPort'),
  to: { name: 'inbounds', query: { edit: String(i.inbound_id) } },
})

/** 一条里最多点名几个用户。 */
const MAX_NAMES = 3

/** 同一种状态的用户合成一条：十个人同一天到期也是一件事。 */
function userIssue(state: 'exhausted' | 'expired' | 'expiring', users: User[]): Issue | null {
  const list = users.filter((u) => u.state === (state satisfies UserState))
  if (!list.length) return null
  const names = list.slice(0, MAX_NAMES).map((u) => u.name).join(t('common.listSep'))
  const only = list.length === 1 ? list[0] : null
  const fact = (u: User) => (state === 'exhausted' ? usageText(u) : expiryText(u))
  return {
    key: `users-${state}`,
    tone: state === 'expiring' ? 'warning' : 'error',
    title: t('overview.issues.users', { names: list.length > MAX_NAMES ? t('overview.issues.manyUsers', { names, n: list.length }) : names, state: t(`users.states.${state}`) }),
    detail: only ? fact(only) : t(`overview.issues.usersDetail.${state}`),
    action: !only ? t('overview.issues.seeUsers') : state === 'exhausted' ? t('overview.issues.fixQuota') : t('overview.issues.fixExpiry'),
    to: only ? { name: 'users', query: { edit: String(only.id) } } : { name: 'users' },
  }
}

function certIssue(c: Cert, now: number): Issue | null {
  const of = (tone: Issue['tone'], title: string, fact: string): Issue => ({
    key: `cert-${c.id}`, tone, title, detail: `${c.domain} · ${fact}`, action: t('overview.issues.seeCerts'), to: { name: 'certs' },
  })
  const level = expiryLevel(c.not_after, now)
  const problem = certProblem(c)
  if (level === 'expired') return of('error', t('overview.issues.certExpired'), formatDateTime(c.not_after!))
  if (problem?.kind === 'failed') return of('error', t('overview.issues.certFailed'), problem.text)
  const days = c.not_after ? daysLeft(c.not_after, now) : 0
  const left = days > 0 ? t('certs.daysLeft', { n: days }, days) : t('certs.expiresToday')
  if (problem) return of('warning', t('overview.issues.certRenewal'), left)
  // ACME 证书剩 30 天时面板自己会续，不打扰；上传的没人替它续。
  if (c.source === 'custom' && level === 'soon') return of('warning', t('overview.issues.certSoon'), left)
  return null
}

function diskIssue(s: SystemStatus): Issue | null {
  const { used_bytes: used, total_bytes: total } = s.disk
  if (s.unavailable?.includes('disk') || usageLevel(percentOf(used, total)) !== 'danger') return null
  return { key: 'disk', tone: 'error', title: t('overview.issues.disk'), detail: t('overview.usedOf', { used: formatBytes(used), total: formatBytes(total) }), action: '' }
}

/** 全部要处理的事，已经影响使用的在前。没取到的来源不产生事项，另由 uncheckedSources 说明。 */
export function overviewIssues(s: IssueSources, now: number): Issue[] {
  const users = s.users ?? []
  const all = [
    s.core && coreIssue(s.core),
    ...problems(s.health).map(portIssue),
    userIssue('exhausted', users),
    userIssue('expired', users),
    userIssue('expiring', users),
    ...(s.certs ?? []).map((c) => certIssue(c, now)),
    s.server && diskIssue(s.server),
  ].filter((i) => i !== null)
  return [...all.filter((i) => i.tone === 'error'), ...all.filter((i) => i.tone === 'warning')]
}

/** 还没查到结果的来源（名称可直接显示）。不为空时不能说"一切正常"。 */
export function uncheckedSources(s: IssueSources): string[] {
  // 核心没在运行、没装时端口没得查，不算没查到：那件事本身已经是一条事项。
  const ports = s.health && (s.health.available || s.health.reason === 'not_running' || s.health.reason === 'not_installed')
  const disk = s.server && !s.server.unavailable?.includes('disk')
  const checked = { core: s.core, health: ports, users: s.users, certs: s.certs, server: disk }
  return Object.entries(checked).filter(([, ok]) => !ok).map(([name]) => t(`overview.sources.${name}`))
}
