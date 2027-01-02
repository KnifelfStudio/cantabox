<script setup lang="ts">
import { CloudDownload, Ellipsis, FileText, Play, RefreshCw, Save, Square, Tags } from '@lucide/vue'
import { computed, type Component } from 'vue'
import { Button } from '@/components/ui/button'
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuTrigger } from '@/components/ui/dropdown-menu'
import { Separator } from '@/components/ui/separator'
import { Spinner } from '@/components/ui/spinner'
import type { CoreStatus } from '../api/core'
import type { CoreAction } from '../composables/useCore'
import { useMediaQuery } from '../composables/useMediaQuery'
import { t } from '../i18n'
import type { OverviewDialog } from '../utils/overview'
import { toneDotClass } from '../utils/tone'

/**
 * 总览顶部的操作按钮：启动或停止、重启 ｜ 日志、备份与恢复、核心版本、面板更新（后两个有新版本时带红点）。
 * 本身不取数也不执行，只把点击抛给总览（run 是核心启停，open 是打开某个弹窗）；窄屏都收进「更多」。
 */
const props = defineProps<{
  /** 还没取到时是 null。 */
  core: CoreStatus | null
  /** 正在执行的核心操作；执行期间所有核心按钮禁用。 */
  busy: CoreAction | null
  updateAvailable: boolean
  /** 面板自带的核心比正在用的新。 */
  coreUpdateAvailable: boolean
}>()
const emit = defineEmits<{ run: [action: CoreAction]; open: [dialog: OverviewDialog] }>()

// 平板竖屏也收起来：侧栏占去一块后，六个按钮会折成两行。
const compact = useMediaQuery('(max-width: 1023.98px)')

interface Action {
  key: string
  label: string
  icon: Component
  primary?: boolean
  loading?: boolean
  disabled?: boolean
  /** 红点：有新版本。 */
  alert?: boolean
  run: () => void
}

// 按钮的启用规则与原来的核心卡片一致：停止的、启动失败的能启动；运行中与启动中的能停止；装了核心就能重启。
const state = computed(() => props.core?.state)
const canStart = computed(() => state.value === 'stopped' || state.value === 'failed')
const canStop = computed(() => state.value === 'running' || state.value === 'starting')
const canRestart = computed(() => state.value !== undefined && state.value !== 'not_installed')
const idle = computed(() => props.busy === null)

const coreActions = computed<Action[]>(() => {
  // 启动与停止互斥，合成一个按钮：能停就是停止，否则是启动（核心没装时它是灰的）。
  const stop = canStop.value
  const toggle: Action = stop
    ? { key: 'stop', label: t('core.stop'), icon: Square, loading: props.busy === 'stop', disabled: !idle.value, run: () => emit('run', 'stop') }
    : { key: 'start', label: t('core.start'), icon: Play, primary: true, loading: props.busy === 'start', disabled: !canStart.value || !idle.value, run: () => emit('run', 'start') }
  return [
    toggle,
    { key: 'restart', label: t('core.restart'), icon: RefreshCw, loading: props.busy === 'restart', disabled: !canRestart.value || !idle.value, run: () => emit('run', 'restart') },
  ]
})

const dialog = (key: OverviewDialog, icon: Component, alert = false): Action => ({
  key,
  label: t(`overview.dialogs.${key}`),
  icon,
  alert,
  run: () => emit('open', key),
})
const dialogActions = computed<Action[]>(() => [
  dialog('logs', FileText),
  dialog('backup', Save),
  dialog('versions', Tags, props.coreUpdateAvailable),
  dialog('update', CloudDownload, props.updateAvailable),
])

const groups = computed(() => [coreActions.value, dialogActions.value])
const all = computed(() => groups.value.flat())
</script>

<template>
  <DropdownMenu v-if="compact">
    <DropdownMenuTrigger as-child>
      <Button type="button" variant="outline" class="dark:bg-card">
        <Ellipsis />
        {{ t('common.more') }}
        <span v-if="updateAvailable || coreUpdateAvailable" class="size-2 rounded-full" :class="toneDotClass('error')" role="img" :aria-label="t('nav.updateAvailable')" :title="t('nav.updateAvailable')" />
      </Button>
    </DropdownMenuTrigger>
    <!-- 官方内容宽度与触发钮等宽，六项的文字（英文更长）放不下，让它按内容撑开 -->
    <DropdownMenuContent align="end" class="w-auto min-w-48">
      <DropdownMenuItem v-for="a in all" :key="a.key" :disabled="a.disabled" @select="a.run()">
        <component :is="a.icon" />
        {{ a.label }}
        <span v-if="a.alert" class="size-2 rounded-full" :class="toneDotClass('error')" role="img" :aria-label="t('nav.updateAvailable')" :title="t('nav.updateAvailable')" />
      </DropdownMenuItem>
    </DropdownMenuContent>
  </DropdownMenu>

  <div v-else class="flex flex-wrap items-center justify-end gap-2">
    <template v-for="(group, i) in groups" :key="i">
      <Separator v-if="i > 0" orientation="vertical" class="mx-1 h-5 data-[orientation=vertical]:self-center" />
      <!-- 按钮直接摆在页面背景的节点网络上，官方 outline 在暗色下是透明的：给它实底，字才不压在线上。 -->
      <Button v-for="a in group" :key="a.key" type="button" :variant="a.primary ? 'default' : 'outline'" :class="!a.primary && 'dark:bg-card'" :disabled="a.disabled || a.loading" @click="a.run()">
        <Spinner v-if="a.loading" data-icon="inline-start" />
        <component :is="a.icon" v-else />
        {{ a.label }}
        <span v-if="a.alert" class="size-2 rounded-full" :class="toneDotClass('error')" role="img" :aria-label="t('nav.updateAvailable')" :title="t('nav.updateAvailable')" />
      </Button>
    </template>
  </div>
</template>
