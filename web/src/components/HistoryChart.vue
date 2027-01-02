<script setup lang="ts">
import { computed } from 'vue'
import { hourTicks, linePaths, nearestSample, type Sample } from '../utils/resourceHistory'
import { chartColor } from '../utils/tone'

/**
 * 一条 24 小时曲线。横轴是时间而不是第几个点，总览上的几条因此逐分钟对齐：
 * 指着其中一条的某一刻，用同一个 cursor 的其他几条也标在同一刻。
 */
const props = defineProps<{
  samples: Sample[]
  span: { from: number; to: number; gapMs: number }
  /** color 是 utils/tone 的图表色名；先画的在下面。 */
  lines: { color: string; get: (s: Sample) => number | null }[]
  /** 纵轴上限。 */
  top: number
  /** 正在看的那一刻。 */
  cursor: Sample | null
  /** 核心启动的时刻。 */
  mark: number | null
}>()
const emit = defineEmits<{ cursor: [at: number | null] }>()

const paths = computed(() => props.lines.map((l) => ({ ...linePaths(props.samples, l.get, { ...props.span, top: props.top }), color: chartColor(l.color) })))
const grid = computed(() => hourTicks(props.span.from, props.span.to))
const percent = (at: number) => ((at - props.span.from) / (props.span.to - props.span.from)) * 100
const dots = computed(() =>
  props.cursor
    ? props.lines.flatMap((l) => {
        const v = l.get(props.cursor!)
        return v === null ? [] : [{ color: chartColor(l.color), bottom: Math.min(100, (v / (props.top || 1)) * 100) }]
      })
    : [],
)

// 只用鼠标事件：触屏上点一下会合成 mousemove，点别处合成 mouseleave，刚好是"点一下看，点开就收"。
function onMove(e: MouseEvent) {
  const box = (e.currentTarget as HTMLElement).getBoundingClientRect()
  const at = props.span.from + ((e.clientX - box.left) / box.width) * (props.span.to - props.span.from)
  const i = nearestSample(props.samples, at)
  emit('cursor', i === null ? null : props.samples[i].at)
}
</script>

<template>
  <div class="relative" aria-hidden="true" @mousemove="onMove" @mouseleave="$emit('cursor', null)">
    <span v-for="at in grid" :key="at" class="absolute inset-y-0 w-px bg-border/60" :style="{ left: `${percent(at)}%` }" />
    <span class="absolute inset-x-0 bottom-0 h-px bg-border" />
    <svg class="absolute inset-0 size-full" viewBox="0 0 1000 100" preserveAspectRatio="none">
      <template v-for="(p, i) in paths" :key="i">
        <path :d="p.area" :fill="p.color" fill-opacity="0.14" />
        <path :d="p.line" fill="none" :stroke="p.color" stroke-width="1.5" stroke-linejoin="round" vector-effect="non-scaling-stroke" />
      </template>
    </svg>
    <span v-if="mark !== null && mark > span.from" class="absolute inset-y-0 border-l border-dashed border-foreground/50" :style="{ left: `${percent(mark)}%` }" />
    <template v-if="cursor">
      <span class="absolute inset-y-0 w-px bg-foreground/70" :style="{ left: `${percent(cursor.at)}%` }" />
      <span
        v-for="(d, i) in dots"
        :key="i"
        class="absolute size-2 -translate-x-1/2 translate-y-1/2 rounded-full ring-2 ring-card"
        :style="{ left: `${percent(cursor.at)}%`, bottom: `${d.bottom}%`, background: d.color }"
      />
    </template>
  </div>
</template>
