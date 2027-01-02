<script setup lang="ts">
import { RouterLink } from 'vue-router'
import { Button } from '@/components/ui/button'
import { Spinner } from '@/components/ui/spinner'
import type { CoreAction } from '../composables/useCore'
import type { Issue } from '../utils/overviewIssues'
import { toneDotClass } from '../utils/tone'

/** 总览顶部的待处理事项：每条一句话说清是什么，右边的按钮直达处理的地方。 */
defineProps<{ issues: Issue[]; busy: CoreAction | null }>()
defineEmits<{ run: [action: CoreAction] }>()
</script>

<template>
  <!-- auto-fill 而不是 auto-fit：只有一两条时保持三分之一宽，不拉成通栏的横幅。 -->
  <ul class="grid grid-cols-[repeat(auto-fill,minmax(min(100%,19rem),1fr))] gap-3">
    <li v-for="i in issues" :key="i.key" class="flex min-h-14 items-center gap-3 rounded-2xl border bg-card py-2 pr-2.5 pl-4 text-sm">
      <span class="size-2 shrink-0 rounded-full" :class="toneDotClass(i.tone)" aria-hidden="true" />
      <div class="min-w-0 flex-1">
        <p class="line-clamp-2 font-medium wrap-anywhere" :title="i.title">{{ i.title }}</p>
        <p v-if="i.detail" class="line-clamp-2 text-xs wrap-anywhere text-muted-foreground" :title="i.detail">{{ i.detail }}</p>
      </div>
      <Button v-if="i.run" type="button" size="sm" class="touch-hit" :disabled="busy !== null" @click="$emit('run', i.run)">
        <Spinner v-if="busy === i.run" data-icon="inline-start" />
        {{ i.action }}
      </Button>
      <Button v-else-if="i.to" as-child variant="outline" size="sm" class="touch-hit">
        <RouterLink :to="i.to">{{ i.action }}</RouterLink>
      </Button>
    </li>
  </ul>
</template>
