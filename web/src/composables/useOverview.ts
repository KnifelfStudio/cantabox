import { computed, ref, watch, type Ref } from 'vue'
import { listCerts } from '../api/certs'
import { errorText } from '../api/errors'
import { listInbounds } from '../api/inbounds'
import { getSystemHistory } from '../api/system'
import { getTrafficHistory } from '../api/traffic'
import { listUsers } from '../api/users'
import { overviewIssues, uncheckedSources } from '../utils/overviewIssues'
import { SPAN_MS, toSamples } from '../utils/resourceHistory'
import { summarizeTraffic } from '../utils/trafficSummary'
import { useConnections } from './useConnections'
import { useCore } from './useCore'
import { useHealth } from './useHealth'
import { usePolling } from './usePolling'
import { useServerStatus } from './useServerStatus'

// 各项按自己变化的快慢刷新：用量每 10 秒入账一次，历史几分钟才一格，证书几乎不变。
const LIST_MS = 10_000
const SLOW_MS = 60_000

const TRAFFIC_DAYS = 30
const USER_DAYS = 14

/** 定时取一项数据；失败时保留上一次的结果并给出原因。 */
function usePolled<T>(get: () => Promise<T>, everyMs: number) {
  const data = ref(null) as Ref<T | null>
  const error = ref('')
  usePolling(async () => {
    try {
      data.value = await get()
      error.value = ''
    } catch (e) {
      error.value = errorText(e)
    }
  }, everyMs)
  return { data, error }
}

/** 总览要的全部数据，以及由它们得出的待处理事项与 24 小时曲线。状态只属于总览。 */
export function useOverview() {
  const core = useCore()
  const server = useServerStatus()
  const health = useHealth()
  const connections = useConnections({ names: false })
  const users = usePolled(listUsers, LIST_MS)
  const inbounds = usePolled(listInbounds, LIST_MS)
  const certs = usePolled(listCerts, SLOW_MS)
  const history = usePolled(getSystemHistory, SLOW_MS)
  // 取 90 天而不是 30 天："本月"在 31 日要数到 1 日，30 天会漏掉一天。
  const trafficHistory = usePolled(() => getTrafficHistory('90d'), SLOW_MS)

  // 随每次新读数前进，不另设时钟：读数停了，曲线也停在那一刻，不会把旧读数画成"现在"。
  const now = ref(Date.now())
  watch([server.status, history.data], () => (now.value = Date.now()))

  const samples = computed(() => toSamples(history.data.value?.points ?? [], server.status.value, now.value))
  const span = computed(() => ({
    from: now.value - SPAN_MS,
    to: now.value,
    // 相邻两格隔一个步长；隔了两格多就是中间真的没有读数。
    gapMs: (history.data.value?.step_seconds ?? 300) * 2500,
  }))

  // 核心的启动时刻，由运行时长倒推。每次轮询算出来的会差几百毫秒，差得不多就不动，免得标注在两个分钟之间来回跳。
  const coreStartedAt = ref<number | null>(null)
  watch(core.status, (s) => {
    if (s?.state !== 'running') {
      coreStartedAt.value = null
      return
    }
    const at = Date.now() - s.uptime_seconds * 1000
    if (coreStartedAt.value === null || Math.abs(at - coreStartedAt.value) > 5000) coreStartedAt.value = at
  })

  const sources = computed(() => ({
    core: core.status.value,
    health: health.report.value,
    users: users.data.value,
    certs: certs.data.value,
    server: server.status.value,
  }))
  const issues = computed(() => overviewIssues(sources.value, now.value))
  const unchecked = computed(() => uncheckedSources(sources.value))
  const traffic = computed(() => trafficHistory.data.value && summarizeTraffic(trafficHistory.data.value, TRAFFIC_DAYS, USER_DAYS))

  // 面板整个连不上时每一项都报同样的错，只显示一次。
  const errors = computed(() => [
    ...new Set(
      [core.actionError, core.loadError, server.loadError, health.loadError, connections.loadError, users.error, inbounds.error, certs.error, history.error, trafficHistory.error]
        .map((e) => e.value)
        .filter(Boolean),
    ),
  ])

  return { core, server, health, connections, users, inbounds, samples, span, coreStartedAt, issues, unchecked, traffic, errors }
}
