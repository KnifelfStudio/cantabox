<script setup lang="ts">
import { computed, ref, watch, type Component } from 'vue'
import { useRoute, useRouter } from 'vue-router'
import { Skeleton } from '@/components/ui/skeleton'
import { getCoreVersions } from '../api/core'
import BackupPanel from '../components/BackupPanel.vue'
import CoreVersionsCard from '../components/CoreVersionsCard.vue'
import FlowMap from '../components/FlowMap.vue'
import IssueList from '../components/IssueList.vue'
import LogsPanel from '../components/LogsPanel.vue'
import Notice from '../components/Notice.vue'
import OverviewActionBar from '../components/OverviewActionBar.vue'
import PanelDialog from '../components/PanelDialog.vue'
import PanelVersionCard from '../components/PanelVersionCard.vue'
import PulseCard from '../components/PulseCard.vue'
import ServerCard from '../components/ServerCard.vue'
import TrafficHistoryCard from '../components/TrafficHistoryCard.vue'
import { useOverview } from '../composables/useOverview'
import { usePanelVersion } from '../composables/usePanelVersion'
import { t } from '../i18n'
import { OVERVIEW_DIALOGS, parseOpen, type OverviewDialog } from '../utils/overview'
import { nearestSample } from '../utils/resourceHistory'
import { formatDuration } from '../utils/time'
import { onlineUserIds } from '../utils/userList'

const route = useRoute()
const router = useRouter()

const { core, server, health, connections, users, inbounds, samples, span, coreStartedAt, issues, unchecked, traffic, errors } = useOverview()
const { status: coreStatus, busy, run } = core
const { status: serverStatus, loadError: serverError } = server
const { report: conns, loadError: connError } = connections
// 面板版本由外壳（AppLayout）取一次，这里只读，给操作栏的红点用。
const { view: panel } = usePanelVersion()

// 弹窗：同时只开一个。命令面板、旧路径（/logs、/backup）与「去更新」都只是带 `?open=` 的路由，这里处理后把参数去掉，刷新不会再弹出来。
const DIALOGS: Record<OverviewDialog, Component> = { logs: LogsPanel, backup: BackupPanel, versions: CoreVersionsCard, update: PanelVersionCard, traffic: TrafficHistoryCard }
const open = ref<OverviewDialog | null>(null)
watch(
  () => route.query.open,
  (q) => {
    if (q === undefined) return
    open.value = parseOpen(q) ?? open.value
    void router.replace({ query: { ...route.query, open: undefined } })
  },
  { immediate: true },
)
const close = (visible: boolean) => !visible && (open.value = null)

// 自带的核心比正在用的新时，给「核心版本」加红点。进页面取一次，关掉那个弹窗时再取（可能刚换上）；
// 取不到就保持原样：弹窗里会显示原因，这里不重复报错。
const coreUpdate = ref(false)
const checkCore = () => getCoreVersions().then((v) => (coreUpdate.value = v.bundled_newer), () => {})
void checkCore()
watch(open, (_, closed) => closed === 'versions' && void checkCore())

// 刚打开时各项陆续取回：全部有了着落（取到或失败）之前只说"正在检查"，免得先闪一下"一切正常"或"没查到"。
const settled = ref(false)
watch(
  [unchecked, errors],
  ([u, e]) => {
    if (!u.length || e.length) settled.value = true
  },
  { immediate: true },
)
// 端口检查要等核心启动几秒才有结果，不为它一直等下去。
setTimeout(() => (settled.value = true), 3000)

const title = computed(() => {
  if (issues.value.length) return t('overview.todo', { n: issues.value.length }, issues.value.length)
  if (!settled.value) return t('overview.checking')
  return unchecked.value.length ? t('overview.unchecked', { items: unchecked.value.join(t('common.listSep')) }) : t('overview.allClear')
})
const subtitle = computed(() => {
  if (!settled.value) return ''
  if (!unchecked.value.length) return issues.value.length ? '' : t('overview.allClearDetail')
  return issues.value.length ? t('overview.unchecked', { items: unchecked.value.join(t('common.listSep')) }) : ''
})

// 脉搏、CPU、内存共用的游标，记的是时刻而不是下标：曲线每几秒往前走一格，下标会跟着错位。
const cursorAt = ref<number | null>(null)
const cursor = computed(() => {
  const i = cursorAt.value === null ? null : nearestSample(samples.value, cursorAt.value)
  return i === null ? null : samples.value[i]
})

const online = computed(() => onlineUserIds(conns.value)?.size ?? null)
const connCount = computed(() => (conns.value?.available ? conns.value.connections.length : null))
const uptime = computed(() => {
  const s = serverStatus.value
  return s && !s.unavailable?.includes('uptime') ? formatDuration(s.uptime_seconds) : ''
})
</script>

<template>
  <div class="flex flex-col gap-4 p-4 md:p-6">
    <div class="flex flex-wrap items-center justify-between gap-x-4 gap-y-3">
      <div class="min-w-0" aria-live="polite">
        <h1 class="text-xl leading-7 font-semibold tracking-tight">{{ title }}</h1>
        <p v-if="subtitle" class="text-sm text-muted-foreground">{{ subtitle }}</p>
      </div>
      <OverviewActionBar :core="coreStatus" :busy="busy" :update-available="!!panel?.newer" :core-update-available="coreUpdate" @run="run" @open="open = $event" />
    </div>

    <Notice v-for="e in errors" :key="e" tone="error">{{ e }}</Notice>
    <IssueList v-if="issues.length" :issues="issues" :busy="busy" @run="run" />

    <!-- 最近一次刷新失败时，数字是上一次的：调暗，别让人当成当前值。 -->
    <PulseCard
      v-if="serverStatus"
      :class="serverError && 'opacity-50'"
      :samples="samples"
      :span="span"
      :cursor="cursor"
      :mark="coreStartedAt"
      :online="online"
      :connections="connCount"
      :users="users.data.value?.length ?? null"
      @cursor="cursorAt = $event"
    />
    <!-- 高度与载入后一致，数据回来时页面不跳 -->
    <Skeleton v-else-if="!serverError" class="h-31 rounded-4xl max-md:h-64" />

    <FlowMap
      :inbounds="inbounds.data.value"
      :users="users.data.value"
      :health="health.report.value"
      :connections="conns"
      :traffic="traffic"
      :uptime="uptime"
      :inbounds-stale="!!(inbounds.error.value || connError)"
      :users-stale="!!(users.error.value || connError)"
    >
      <template #server>
        <ServerCard
          :core="coreStatus"
          :server="serverStatus"
          :samples="samples"
          :span="span"
          :cursor="cursor"
          :mark="coreStartedAt"
          :traffic="traffic"
          :stale="!!serverError"
          @cursor="cursorAt = $event"
          @trend="open = 'traffic'"
        />
      </template>
    </FlowMap>

    <PanelDialog v-for="d in OVERVIEW_DIALOGS" :key="d" :model-value="open === d" :title="t(`overview.dialogs.${d}`)" @update:model-value="close">
      <component :is="DIALOGS[d]" />
    </PanelDialog>
  </div>
</template>
