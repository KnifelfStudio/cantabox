<script setup lang="ts">
import { computed } from 'vue'
import { RouterLink } from 'vue-router'
import { Button } from '@/components/ui/button'
import { Card } from '@/components/ui/card'
import { Progress } from '@/components/ui/progress'
import { Skeleton } from '@/components/ui/skeleton'
import type { ConnectionsReport } from '../api/connections'
import type { HealthReport } from '../api/health'
import type { Inbound } from '../api/inbounds'
import type { User } from '../api/users'
import { t } from '../i18n'
import { formatBytes } from '../utils/bytes'
import { MAX_ROW_PX, pickRows } from '../utils/flow'
import { healthById, healthDetail, isProblem } from '../utils/health'
import { PROTOCOL_LABELS } from '../utils/inbounds'
import { toneTextClass } from '../utils/tone'
import type { TrafficSummary } from '../utils/trafficSummary'
import { onlineUserIds, usageBar } from '../utils/userList'
import { expiryText, resetText, stateBadge } from '../utils/users'
import DayBars from './DayBars.vue'
import FlowLinks from './FlowLinks.vue'
import FlowRow from './FlowRow.vue'

/**
 * 线路图：入站 → 服务器（server 插槽）→ 用户，连线的粗细是此刻的连接数，断在哪一段就红在哪一段。
 * 容器放不下三栏时上下排列、不画连线，服务器在最前（打开总览先要知道的是它扛不扛得住）。
 */
const props = defineProps<{
  /** 还没取到时是 null。 */
  inbounds: Inbound[] | null
  users: User[] | null
  health: HealthReport | null
  connections: ConnectionsReport | null
  traffic: TrafficSummary | null
  /** 服务器已开机多久；取不到是空串。 */
  uptime?: string
  /** 最近一次刷新失败，那一栏是上一次的内容。 */
  inboundsStale?: boolean
  usersStale?: boolean
}>()

/** 每个 id 有几条连接；核心没运行、不带接口或还没取到时是 null，显示「—」而不是 0。 */
function countBy(key: 'inbound_id' | 'user_id'): Map<number, number> | null {
  if (!props.connections?.available) return null
  const counts = new Map<number, number>()
  for (const c of props.connections.connections) counts.set(c[key], (counts.get(c[key]) ?? 0) + 1)
  return counts
}
const sum = (rows: { count: number | null }[]) => rows.reduce((n, r) => n + (r.count ?? 0), 0)
const connText = (count: number | null) => t('overview.connCount', { n: count ?? '—' })

const inboundRows = computed(() => {
  const counts = countBy('inbound_id')
  const ports = healthById(props.health)
  const rows = (props.inbounds ?? []).map((i) => {
    const port = ports.get(i.id)
    const problem = i.enabled && port !== undefined && isProblem(port)
    const count = counts && (counts.get(i.id) ?? 0)
    return {
      id: i.id,
      name: i.name,
      detail: `${PROTOCOL_LABELS[i.protocol]} · ${i.port}`,
      count,
      problem: problem ? t(`health.states.${port.state}`) : '',
      hint: problem ? healthDetail(port) : undefined,
      state: !i.enabled ? ('off' as const) : problem ? ('error' as const) : port?.state === 'ok' || count ? ('ok' as const) : ('idle' as const),
    }
  })
  return pickRows(rows, (r) => r.state === 'error')
})

const userRows = computed(() => {
  const counts = countBy('user_id')
  const rows = (props.users ?? [])
    .map((u) => ({ user: u, count: counts && (counts.get(u.id) ?? 0), badge: stateBadge(u.state), bar: usageBar(u), days: props.traffic?.byUser.get(u.id)?.map((down) => ({ down, up: 0 })) }))
    // 用得多的在前，停用的沉底；用量一样时按 id，免得刷新时换位。
    .sort((a, b) => Number(b.user.enabled) - Number(a.user.enabled) || b.user.used_bytes - a.user.used_bytes || a.user.id - b.user.id)
  return pickRows(rows, (r) => r.badge !== null)
})
type UserRow = (typeof userRows.value.shown)[number]
const userState = (r: UserRow) => (!r.user.enabled ? 'off' : r.badge?.color === 'error' ? 'error' : r.count ? 'ok' : 'idle')
/** 一行里只说一件事：有状况说状况，快到期说哪天，其余说哪天重置或到期。 */
const userNote = (r: UserRow) =>
  !r.user.enabled ? t('common.disabled') : r.badge && r.user.state !== 'expiring' ? r.badge.text : (r.user.state === 'active' && resetText(r.user)) || expiryText(r.user)

const online = computed(() => onlineUserIds(props.connections)?.size ?? null)

// 「还有 N 个」也占一行，它的连线是藏起来的那些的合计。
const withRest = (shown: { count: number | null }[], hidden: { count: number | null }[]) => [...shown.map((r) => r.count ?? 0), ...(hidden.length ? [sum(hidden)] : [])]
const inboundCounts = computed(() => withRest(inboundRows.value.shown, inboundRows.value.hidden))
const userCounts = computed(() => withRest(userRows.value.shown, userRows.value.hidden))
const broken = computed(() => inboundRows.value.shown.flatMap((r, i) => (r.state === 'error' ? [i] : [])))
const maxHeight = (rows: number) => ({ maxHeight: `${rows * MAX_ROW_PX}px` })
</script>

<template>
  <div class="@container">
    <div
      class="grid grid-cols-1 gap-4 @min-[40rem]:grid-cols-2 @min-[58rem]:grid-cols-[13rem_2rem_minmax(0,1fr)_2rem_17rem] @min-[58rem]:gap-0 @min-[69rem]:grid-cols-[16rem_3.125rem_minmax(0,1fr)_3.125rem_23.25rem]"
    >
      <section class="flex min-w-0 flex-col @min-[40rem]:col-span-2 @min-[58rem]:col-span-1 @min-[58rem]:col-start-3 @min-[58rem]:row-start-1">
        <div class="flex h-9 items-start justify-between gap-4 px-1">
          <h2 class="text-base font-medium">{{ t('overview.server') }}</h2>
          <span v-if="uptime" class="truncate text-xs leading-6 text-muted-foreground tabular-nums">{{ t('overview.systemUptime', { time: uptime }) }}</span>
        </div>
        <slot name="server" />
      </section>

      <section class="flex min-w-0 flex-col @min-[58rem]:col-start-1 @min-[58rem]:row-start-1">
        <div class="flex h-9 items-start justify-between gap-4 px-1">
          <h2 class="text-base font-medium">{{ t('overview.inbounds') }}</h2>
          <span v-if="inbounds" class="truncate text-xs leading-6 text-muted-foreground tabular-nums">{{ t('overview.inboundsEnabled', { n: inbounds.filter((i) => i.enabled).length }) }}</span>
        </div>
        <Skeleton v-if="!inbounds" class="min-h-66 flex-1 rounded-4xl" />
        <Card v-else-if="!inbounds.length" class="items-start gap-3 px-5 py-5">
          <p class="text-muted-foreground">{{ t('overview.noInbounds') }}</p>
          <Button as-child size="sm"><RouterLink :to="{ name: 'inbounds', query: { new: '1' } }">{{ t('overview.createInbound') }}</RouterLink></Button>
        </Card>
        <Card v-else class="flex-1 gap-0 py-0" :class="inboundsStale && 'opacity-50'" :style="maxHeight(inboundCounts.length)">
          <FlowRow v-for="r in inboundRows.shown" :key="r.id" :to="{ name: 'inbounds', query: { edit: String(r.id) } }" :state="r.state" :title="r.hint">
            <span class="min-w-0 flex-1">
              <span class="block truncate font-medium">{{ r.name }}</span>
              <span class="block truncate text-xs text-muted-foreground">{{ r.detail }}</span>
            </span>
            <!-- 有问题的行已是红底红点，文字用正文色：亮色下红字压在红底上对比度不够。 -->
            <span v-if="r.problem" class="shrink-0 text-xs font-medium">{{ r.problem }}</span>
            <span v-else class="shrink-0 text-xs text-muted-foreground">{{ r.state === 'off' ? t('common.disabled') : connText(r.count) }}</span>
          </FlowRow>
          <FlowRow v-if="inboundRows.hidden.length" :to="{ name: 'inbounds' }" state="idle">
            <span class="flex-1">{{ t('overview.more', { n: inboundRows.hidden.length }) }}</span>
            <span class="text-xs text-muted-foreground">{{ connText(connections?.available ? sum(inboundRows.hidden) : null) }}</span>
          </FlowRow>
        </Card>
      </section>

      <FlowLinks class="hidden pt-9 @min-[58rem]:col-start-2 @min-[58rem]:row-start-1 @min-[58rem]:block" :counts="inboundCounts" :broken="broken" side="left" />
      <FlowLinks class="hidden pt-9 @min-[58rem]:col-start-4 @min-[58rem]:row-start-1 @min-[58rem]:block" :counts="userCounts" side="right" />

      <section class="flex min-w-0 flex-col @min-[58rem]:col-start-5 @min-[58rem]:row-start-1">
        <div class="flex h-9 items-start justify-between gap-4 px-1">
          <h2 class="text-base font-medium">{{ t('overview.users') }}</h2>
          <span class="flex min-w-0 gap-3 text-xs leading-6 whitespace-nowrap text-muted-foreground tabular-nums">
            <span v-if="online !== null">{{ t('overview.usersOnline', { n: online }) }}</span>
            <span class="hidden @min-[69rem]:inline">{{ t('overview.usersUsage') }}</span>
          </span>
        </div>
        <Skeleton v-if="!users" class="min-h-66 flex-1 rounded-4xl" />
        <Card v-else-if="!users.length" class="items-start gap-3 px-5 py-5">
          <p class="text-muted-foreground">{{ t('overview.noUsers') }}</p>
          <Button as-child size="sm"><RouterLink :to="{ name: 'users', query: { new: '1' } }">{{ t('overview.createUser') }}</RouterLink></Button>
        </Card>
        <Card v-else class="flex-1 gap-0 py-0" :class="usersStale && 'opacity-50'" :style="maxHeight(userCounts.length)">
          <FlowRow v-for="r in userRows.shown" :key="r.user.id" :to="{ name: 'users', query: { edit: String(r.user.id) } }" :state="userState(r)">
            <span class="flex min-w-0 flex-1 flex-col gap-1">
              <span class="flex items-baseline justify-between gap-3">
                <span class="truncate font-medium">{{ r.user.name }}</span>
                <span class="shrink-0 text-xs">{{ r.bar ? `${formatBytes(r.user.used_bytes)} / ${formatBytes(r.user.quota_bytes)}` : formatBytes(r.user.used_bytes) }}</span>
              </span>
              <Progress v-if="r.bar" class="h-1" :model-value="r.bar.percent" :indicator-class="r.bar.indicatorClass" :aria-label="t('overview.quotaUsed', { name: r.user.name })" />
              <span class="flex justify-between gap-3 text-xs">
                <span class="truncate" :class="userState(r) === 'error' ? 'font-medium' : r.user.enabled && r.badge ? toneTextClass(r.badge.color) : 'text-muted-foreground'">{{ userNote(r) }}</span>
                <span v-if="r.user.enabled && r.count" class="shrink-0 text-muted-foreground">{{ connText(r.count) }}</span>
              </span>
            </span>
            <!-- 14 天的小柱子只在最宽的三栏里放得下；没有用量的用户也占位，各行的用量条才一样长。 -->
            <span class="hidden h-9 w-21 shrink-0 @min-[69rem]:block"><DayBars v-if="r.days" class="h-full" :days="r.days" /></span>
          </FlowRow>
          <FlowRow v-if="userRows.hidden.length" :to="{ name: 'users' }" state="idle">
            <span class="flex-1">{{ t('overview.more', { n: userRows.hidden.length }) }}</span>
            <span class="text-xs text-muted-foreground">{{ connText(connections?.available ? sum(userRows.hidden) : null) }}</span>
          </FlowRow>
        </Card>
      </section>
    </div>
  </div>
</template>
