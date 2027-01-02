<script setup lang="ts">
import { RouterLink, type RouteLocationRaw } from 'vue-router'
import { MAX_ROW_PX } from '../utils/flow'
import { toneDotClass } from '../utils/tone'

/**
 * 线路图里的一行（一个入站或一个用户），整行是去编辑它的链接。
 * 圆点：ok 实心绿，idle 空心（没在用），error 红（整行也带红底），off 停用。行的高度规则与 utils/flow 的 rowHeight 一致，连线才对得上。
 */
defineProps<{ to: RouteLocationRaw; state: 'ok' | 'idle' | 'error' | 'off' }>()
</script>

<template>
  <RouterLink
    :to="to"
    class="flex min-h-16.5 flex-1 basis-0 items-center gap-3 border-t px-4 text-sm tabular-nums outline-none first:border-t-0 hover:bg-muted/50 focus-visible:ring-3 focus-visible:ring-ring focus-visible:ring-inset"
    :class="{ 'bg-destructive/10 hover:bg-destructive/15': state === 'error', 'text-muted-foreground': state === 'off' }"
    :style="{ maxHeight: `${MAX_ROW_PX}px` }"
  >
    <span class="size-2 shrink-0 rounded-full" :class="state === 'ok' ? toneDotClass('success') : state === 'error' ? toneDotClass('error') : 'border border-muted-foreground'" aria-hidden="true" />
    <slot />
  </RouterLink>
</template>
