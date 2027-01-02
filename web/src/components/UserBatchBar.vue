<script setup lang="ts">
import { Button } from '@/components/ui/button'
import { Spinner } from '@/components/ui/spinner'
import type { BatchAction } from '../api/users'
import { t } from '../i18n'
import { dangerGhostClass } from '../utils/tone'

/** 用户页有勾选时出现的一栏：选了几个、对他们做什么。动作的确认与执行在页面里。 */
defineProps<{
  count: number
  /** 当前筛选结果一共几个。 */
  total: number
  canSelectAll: boolean
  /** 有操作在进行时整栏禁用。 */
  busy: boolean
}>()
defineEmits<{ selectAll: []; clear: []; action: [action: BatchAction] }>()
</script>

<template>
  <div class="mb-4 flex flex-wrap items-center gap-2 rounded-lg border px-3 py-2">
    <Spinner v-if="busy" />
    <span class="text-sm tabular-nums" aria-live="polite">{{ t('users.batch.selected', { n: count }) }}</span>
    <Button v-if="canSelectAll" type="button" variant="link" size="sm" :disabled="busy" @click="$emit('selectAll')">{{ t('users.batch.selectAll', { n: total }) }}</Button>
    <div class="flex flex-wrap items-center gap-2 sm:ml-auto">
      <Button type="button" variant="outline" size="sm" :disabled="busy" @click="$emit('action', 'enable')">{{ t('users.batch.enable') }}</Button>
      <Button type="button" variant="outline" size="sm" :disabled="busy" @click="$emit('action', 'disable')">{{ t('users.batch.disable') }}</Button>
      <Button type="button" variant="outline" size="sm" :disabled="busy" @click="$emit('action', 'reset_traffic')">{{ t('users.resetTraffic') }}</Button>
      <Button type="button" variant="ghost" size="sm" :class="dangerGhostClass" :disabled="busy" @click="$emit('action', 'delete')">{{ t('common.delete') }}</Button>
      <Button type="button" variant="ghost" size="sm" :disabled="busy" @click="$emit('clear')">{{ t('users.batch.clear') }}</Button>
    </div>
  </div>
</template>
