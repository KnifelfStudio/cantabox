<script setup lang="ts">
import { computed } from 'vue'
import { Card } from '@/components/ui/card'
import { t } from '../i18n'
import { formatBytes } from '../utils/bytes'
import { peakOf, rateTop, type Sample } from '../utils/resourceHistory'
import { formatClock } from '../utils/time'
import { chartColor } from '../utils/tone'
import { stepBucket } from '../utils/trafficHistory'
import HistoryChart from './HistoryChart.vue'
import TimeAxis from './TimeAxis.vue'

/**
 * 全天脉搏：一条整宽的 24 小时网速。左边的数字平时是此刻的，指着曲线时换成那一刻的；
 * 右边是在线人数、连接数与峰值。键盘用户在这里用方向键移动的是总览上全部曲线共用的游标。
 */
const props = defineProps<{
  samples: Sample[]
  span: { from: number; to: number; gapMs: number }
  cursor: Sample | null
  mark: number | null
  /** 在线人数与连接数；取不到是 null，不是 0。 */
  online: number | null
  connections: number | null
  /** 用户总数；还没取到是 null。 */
  users: number | null
}>()
const emit = defineEmits<{ cursor: [at: number | null] }>()

const DASH = '—'
const LINES = [
  { color: 'info', get: (s: Sample) => s.rx },
  { color: 'primary', get: (s: Sample) => s.tx },
]

const shown = computed(() => props.cursor ?? props.samples.at(-1) ?? null)
const speed = (v: number | null | undefined) => (v == null ? DASH : `${formatBytes(Math.round(v))}/s`)
const top = computed(() => rateTop(props.samples))
const peak = computed(() => peakOf(props.samples, (s) => s.rxPeak))

// 面板刚重启时曲线只有右边一小截，说明缘由，免得被当成坏了。差一刻钟以内算满。
const since = computed(() => {
  const first = props.samples[0]
  return first && first.at > props.span.from + 15 * 60_000 ? formatClock(first.at) : ''
})

const facts = computed(() => [
  { key: 'online', label: t('overview.online'), value: props.online === null ? DASH : t('overview.onlineOf', { n: props.online, total: props.users ?? DASH }) },
  { key: 'connections', label: t('overview.connections'), value: props.connections === null ? DASH : t('overview.connectionsCount', { n: props.connections }) },
  { key: 'peak', label: t('overview.peak24h'), value: speed(peak.value) },
])

// 曲线本身对读屏不可见，移动游标时念这一句：那一刻的网速与占用一起念，不必再去找另外两条曲线。
const percent = (v: number | null) => (v === null ? DASH : `${v.toFixed(1)}%`)
const spoken = computed(() => {
  const s = props.cursor
  return s
    ? [formatClock(s.at), `${t('traffic.down')} ${speed(s.rx)}`, `${t('traffic.up')} ${speed(s.tx)}`, `CPU ${percent(s.cpu)}`, `${t('server.memory')} ${percent(s.memory)}`].join(t('traffic.summarySep'))
    : ''
})

function onKey(e: KeyboardEvent) {
  const current = props.cursor ? props.samples.indexOf(props.cursor) : -1
  const next = stepBucket(e.key, current < 0 ? null : current, props.samples.length)
  if (next === undefined) return
  e.preventDefault()
  emit('cursor', next === null ? null : props.samples[next].at)
}
</script>

<template>
  <Card class="@container gap-0 py-0">
    <div class="flex flex-col gap-x-8 gap-y-4 px-5 py-4 @min-[48rem]:flex-row @min-[48rem]:items-center">
      <!-- 定宽：数字长短变化时曲线不跟着左右挪。 -->
      <div class="w-40 shrink-0 tabular-nums">
        <p class="flex items-center gap-1.5 text-xs text-muted-foreground">
          <span class="size-2 rounded-full" :style="{ background: chartColor(LINES[0].color) }" aria-hidden="true" />
          {{ t('traffic.down') }}<span v-if="cursor" class="text-foreground">{{ formatClock(cursor.at) }}</span>
        </p>
        <p class="text-2xl leading-8 font-semibold whitespace-nowrap">{{ speed(shown?.rx) }}</p>
        <p class="flex items-center gap-1.5 text-xs text-muted-foreground">
          <span class="size-2 rounded-full" :style="{ background: chartColor(LINES[1].color) }" aria-hidden="true" />
          {{ t('traffic.up') }} {{ speed(shown?.tx) }}
        </p>
      </div>

      <div
        class="min-w-0 flex-1 rounded-md outline-none focus-visible:ring-3 focus-visible:ring-ring"
        role="group"
        tabindex="0"
        :aria-label="t('overview.pulseLabel')"
        @keydown="onKey"
        @blur="emit('cursor', null)"
      >
        <HistoryChart class="h-18" :samples="samples" :span="span" :lines="LINES" :top="top" :cursor="cursor" :mark="mark" @cursor="emit('cursor', $event)" />
        <TimeAxis class="mt-1" :span="span" :mark="mark" />
        <p v-if="since" class="mt-1 text-xs text-muted-foreground">{{ t('overview.collecting', { time: since }) }}</p>
        <span class="sr-only" aria-live="polite">{{ spoken }}</span>
      </div>

      <dl class="grid shrink-0 grid-cols-3 gap-x-4 gap-y-2 text-sm tabular-nums @min-[48rem]:grid-cols-[auto_auto]">
        <div v-for="f in facts" :key="f.key" class="flex flex-col @min-[48rem]:contents">
          <dt class="text-muted-foreground max-md:text-xs">{{ f.label }}</dt>
          <dd class="font-medium whitespace-nowrap @min-[48rem]:text-right">{{ f.value }}</dd>
        </div>
      </dl>
    </div>
  </Card>
</template>
