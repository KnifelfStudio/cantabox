<script setup lang="ts">
import { useElementSize } from '@vueuse/core'
import { computed, useTemplateRef } from 'vue'
import { t } from '../i18n'
import { axisLabels } from '../utils/resourceHistory'
import { formatClock } from '../utils/time'

/** HistoryChart 下面的时间：昨天此时、整点、现在，以及核心启动的时刻（mark）。放不下的自动省掉。末尾那个贴右边放：宽度是估的，按左边定位会探出去一点。 */
const props = defineProps<{ span: { from: number; to: number }; mark: number | null }>()

const el = useTemplateRef('el')
const { width } = useElementSize(el)
const labels = computed(() =>
  axisLabels({
    from: props.span.from,
    to: props.span.to,
    width: width.value,
    start: t('overview.dayAgo'),
    end: t('overview.now'),
    mark: props.mark !== null && props.mark > props.span.from ? { at: props.mark, text: t('overview.coreStarted', { time: formatClock(props.mark) }) } : null,
    tick: formatClock,
  }),
)
</script>

<template>
  <div ref="el" class="relative h-4 text-xs text-muted-foreground tabular-nums">
    <span v-for="l in labels" :key="l.key" class="absolute top-0 whitespace-nowrap" :class="l.key === 'mark' && 'text-foreground'" :style="l.key === 'end' ? { right: 0 } : { left: `${l.left}px` }">{{ l.text }}</span>
  </div>
</template>
