<script setup lang="ts">
import { useElementSize } from '@vueuse/core'
import { computed, useId, useTemplateRef } from 'vue'
import { flowPaths, rowHeight } from '../utils/flow'

/**
 * 两张卡片之间的连线，粗细是此刻的连接数。broken 里的行（入站没在监听）画成断头的红线。
 * 只是把旁边各行已经写出的数字画出来，所以对读屏隐藏。
 */
const props = defineProps<{ counts: number[]; broken?: number[]; side: 'left' | 'right' }>()

const el = useTemplateRef('el')
const { width, height } = useElementSize(el)
const paths = computed(() => flowPaths(props.counts, { width: width.value, height: height.value, side: props.side }))
const breaks = computed(() => (height.value > 0 ? (props.broken ?? []).map((i) => rowHeight(height.value, props.counts.length) * (i + 0.5)) : []))
const breakX = computed(() => Math.min(18, width.value * 0.4))
const cross = (y: number) => `M${breakX.value - 4},${y - 4}l8,8m0,-8l-8,8`
const gradient = useId()
</script>

<template>
  <div ref="el" aria-hidden="true">
    <svg class="block size-full text-primary" :viewBox="`0 0 ${width} ${height}`">
      <defs>
        <linearGradient :id="gradient" gradientUnits="userSpaceOnUse" x1="0" :x2="width" y1="0" y2="0">
          <stop stop-color="currentColor" :stop-opacity="side === 'left' ? 0.25 : 0.75" />
          <stop offset="1" stop-color="currentColor" :stop-opacity="side === 'left' ? 0.75 : 0.25" />
        </linearGradient>
      </defs>
      <template v-for="p in paths" :key="p.index">
        <path :d="p.d" fill="none" :stroke="`url(#${gradient})`" :stroke-width="p.width" />
        <path :d="p.d" class="pulse" fill="none" stroke="currentColor" :stroke-width="Math.min(2, p.width)" stroke-linecap="round" />
      </template>
      <!-- 叉靠近入站这一头，底下垫一圈页面底色：别的连线从旁边经过时也认得出。 -->
      <g v-for="y in breaks" :key="y" fill="none" stroke-linecap="round">
        <path :d="cross(y)" class="stroke-background" stroke-width="7" />
        <path :d="`M0,${y}H${breakX - 8}`" class="stroke-destructive" stroke-width="2" stroke-dasharray="3 4" />
        <path :d="cross(y)" class="stroke-destructive" stroke-width="2" />
      </g>
    </svg>
  </div>
</template>

<style scoped>
/* 沿着线慢慢走的小点：看得出流量往哪边去，又不抢眼。 */
.pulse {
  stroke-dasharray: 1 23;
  opacity: 0.7;
  animation: flow 2.4s linear infinite;
}
@keyframes flow {
  to {
    stroke-dashoffset: -24;
  }
}
@media (prefers-reduced-motion: reduce) {
  .pulse {
    display: none;
  }
}
</style>
