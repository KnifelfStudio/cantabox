<script setup lang="ts">
import { computed, ref } from 'vue'
import { Button } from '@/components/ui/button'
import { Card } from '@/components/ui/card'
import { Progress } from '@/components/ui/progress'
import { Skeleton } from '@/components/ui/skeleton'
import type { CoreState, CoreStatus } from '../api/core'
import type { Metric, SystemStatus, Usage } from '../api/system'
import { t, tOr } from '../i18n'
import { formatBytes } from '../utils/bytes'
import { peakOf, type Sample } from '../utils/resourceHistory'
import { formatClock, formatDuration } from '../utils/time'
import { toneDotClass, toneTextClass } from '../utils/tone'
import { bucketLabel } from '../utils/trafficHistory'
import type { TrafficSummary } from '../utils/trafficSummary'
import { percentOf, usageLevel, usageTone } from '../utils/vitals'
import DayBars from './DayBars.vue'
import HistoryChart from './HistoryChart.vue'
import StatLane from './StatLane.vue'
import StatusTag from './StatusTag.vue'
import TimeAxis from './TimeAxis.vue'

/** 线路图的中间一段：核心的状态，CPU、内存、磁盘够不够用，每天走了多少流量。 */
const props = defineProps<{
  core: CoreStatus | null
  /** 还没取到时是 null。 */
  server: SystemStatus | null
  samples: Sample[]
  span: { from: number; to: number; gapMs: number }
  /** 与脉搏共用的游标：指着任何一条曲线，几条都停在同一刻。 */
  cursor: Sample | null
  mark: number | null
  traffic: TrafficSummary | null
  /** 最近一次刷新失败，数字是上一次的。 */
  stale: boolean
}>()
const emit = defineEmits<{ cursor: [at: number | null]; trend: [] }>()

const DASH = '—'
const STATE_TONES: Record<CoreState, string> = { not_installed: 'secondary', stopped: 'error', starting: 'warning', running: 'success', failed: 'error' }

const readable = (m: Metric) => props.server !== null && !props.server.unavailable?.includes(m)
const amounts = (u: Usage) => [formatBytes(u.used_bytes), t('overview.ofTotal', { total: formatBytes(u.total_bytes) })]
/** 平时不上色，到提醒的程度才变色：三个数字都是蓝的就看不出哪个要紧。 */
const toneOf = (p: number | null) => (p === null || usageLevel(p) === 'normal' ? '' : toneTextClass(usageTone(p)))
const percentText = (p: number | null) => (p === null ? DASH : `${p.toFixed(1)}%`)

const usage = computed(() => {
  const s = props.server
  const at = props.cursor
  const cpu = at ? at.cpu : s && readable('cpu') ? s.cpu_percent : null
  const memory = at ? at.memory : s && readable('memory') ? percentOf(s.memory.used_bytes, s.memory.total_bytes) : null
  const cpuPeak = at ? at.cpuPeak : peakOf(props.samples, (x) => x.cpuPeak)
  const failed = (m: Metric) => (s && !readable(m) ? [t('common.loadFailed')] : [])
  const clock = at ? [formatClock(at.at)] : []
  return [
    {
      key: 'cpu',
      label: 'CPU',
      value: cpu,
      notes: [...clock, ...failed('cpu'), ...(cpuPeak === null ? [] : [t('overview.peak', { value: `${Math.round(cpuPeak)}%` })])],
      lines: [{ color: 'primary', get: (x: Sample) => x.cpu }],
    },
    {
      key: 'memory',
      label: t('server.memory'),
      value: memory,
      notes: at ? clock : s && readable('memory') ? amounts(s.memory) : failed('memory'),
      lines: [{ color: 'primary', get: (x: Sample) => x.memory }],
    },
  ]
})
const disk = computed(() => (props.server && readable('disk') ? percentOf(props.server.disk.used_bytes, props.server.disk.total_bytes) : null))

/** 指着的那天；没有就是今天。 */
const hovered = ref<number | null>(null)
const day = computed(() => {
  const s = props.traffic
  const d = hovered.value === null ? null : s?.days[hovered.value]
  if (!s) return { label: t('overview.today'), value: DASH, notes: [] }
  if (!d) return { label: t('overview.today'), value: formatBytes(s.today), notes: [t('overview.month'), formatBytes(s.month)] }
  return { label: bucketLabel(d.date, 'day'), value: formatBytes(d.down + d.up), notes: [`↓ ${formatBytes(d.down)}`, `↑ ${formatBytes(d.up)}`] }
})
</script>

<template>
  <Card class="@container flex-1 gap-0 py-0">
    <div class="flex flex-1 flex-col px-5 py-4">
      <div class="flex flex-wrap items-center justify-between gap-x-4 gap-y-1 pb-3">
        <div v-if="core" class="flex items-center gap-2">
          <StatusTag :tone="STATE_TONES[core.state]">{{ tOr(`core.states.${core.state}`, core.state) }}</StatusTag>
          <span class="font-medium">sing-box {{ core.version }}</span>
        </div>
        <Skeleton v-else class="h-5 w-40" />
        <span v-if="core?.state === 'running'" class="text-xs text-muted-foreground tabular-nums">{{ t('overview.coreUptime', { time: formatDuration(core.uptime_seconds) }) }}</span>
      </div>

      <div class="flex grow-3 flex-col" :class="stale && 'opacity-50'">
        <StatLane v-for="u in usage" :key="u.key" :label="u.label" :value="percentText(u.value)" :value-class="toneOf(u.value)" :notes="u.notes">
          <HistoryChart class="h-14" :samples="samples" :span="span" :lines="u.lines" :top="100" :cursor="cursor" :mark="mark" @cursor="emit('cursor', $event)" />
        </StatLane>
        <!-- 时间轴只属于上面两条曲线，与它们右对齐。 -->
        <div class="grid grid-cols-[6rem_minmax(0,1fr)] gap-x-3 pb-2 @min-[24rem]:grid-cols-[5.5rem_4.75rem_minmax(0,1fr)]">
          <TimeAxis class="-col-end-1" :span="span" :mark="null" />
        </div>
        <StatLane :label="t('server.disk')" :value="percentText(disk)" :value-class="toneOf(disk)" :notes="disk === null ? (server ? [t('common.loadFailed')] : []) : amounts(server!.disk)">
          <Progress v-if="disk !== null" class="h-1.5" :model-value="disk" :indicator-class="toneDotClass(usageTone(disk))" :aria-label="t('server.disk')" />
        </StatLane>
      </div>

      <StatLane :label="day.label" :value="day.value" :notes="day.notes">
        <template v-if="traffic">
          <DayBars class="h-12" :days="traffic.days" @hover="hovered = $event" />
          <div class="mt-1 flex items-center justify-between gap-2 text-xs text-muted-foreground">
            {{ t('overview.days30') }}
            <Button type="button" variant="link" size="xs" class="touch-hit h-4 px-0" @click="emit('trend')">{{ t('overview.trend') }}</Button>
          </div>
        </template>
      </StatLane>
    </div>
  </Card>
</template>
