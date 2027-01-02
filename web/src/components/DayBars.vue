<script setup lang="ts">
import { computed } from 'vue'
import { chartColor } from '../utils/tone'

/** 每日用量的小柱子，今天（最后一根）是实色。up 叠在 down 上面；没有用量的日子留一道底线，看得出那天在。 */
const props = defineProps<{ days: { down: number; up: number }[] }>()
defineEmits<{ hover: [index: number | null] }>()

const max = computed(() => Math.max(1, ...props.days.map((d) => d.down + d.up)))
const percent = (v: number) => `${(v / max.value) * 100}%`
</script>

<template>
  <div class="flex items-stretch gap-0.5" aria-hidden="true" @mouseleave="$emit('hover', null)">
    <span v-for="(d, i) in days" :key="i" class="flex min-w-0 flex-1 flex-col justify-end" :class="i < days.length - 1 && 'opacity-65'" @mouseenter="$emit('hover', i)">
      <span v-if="d.up" class="mb-px rounded-t-[1px]" :style="{ height: percent(d.up), background: chartColor('tertiary') }" />
      <span class="min-h-px rounded-[1px]" :style="{ height: percent(d.down), background: chartColor(d.down ? 'primary' : 'outline') }" />
    </span>
  </div>
</template>
