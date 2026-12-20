import { ref } from 'vue'
import { ApiError } from '../api/client'
import * as api from '../api/connections'
import { errorText } from '../api/errors'
import { listInbounds } from '../api/inbounds'
import { getRouteSettings } from '../api/routeRules'
import { listUsers } from '../api/users'
import { emptyConnSeries, pushConnections } from '../utils/connections'
import { usePolling } from './usePolling'

/** 刷新间隔：几秒一轮足够看出连接的增减，又不让核心的接口一直忙。 */
const POLL_MS = 3000

/**
 * 在线连接：定时刷新的连接列表（页面不可见时暂停），用户与入站的名字、出站的 tag（筛选下拉框列的是这些已有的，
 * 不只是此刻连接里出现的），断开操作；series 是 TCP/UDP 条数的迷你曲线（只在页面打开期间有）。
 * 只要数量的地方（总览）传 names: false，不去取这些名字。
 */
export function useConnections({ names = true }: { names?: boolean } = {}) {
  const report = ref<api.ConnectionsReport | null>(null)
  const series = ref(emptyConnSeries())
  const loadError = ref('')
  const userNames = ref<ReadonlyMap<number, string>>(new Map())
  const inboundNames = ref<ReadonlyMap<number, string>>(new Map())
  const outboundTags = ref<string[]>([])

  // 名字只是展示：取不到就显示 #id。第一轮总要取（下拉框要列出全部入站与出站，没有连接时也是）；之后列表里出现
  // 不认识的用户、入站、出站（页面打开后新建的）时重取，每个只试一次，免得一个已删除的让每一轮都多发几个请求。
  const tried = new Set<string>()
  let fetched = false
  async function ensureNames(conns: api.Connection[]) {
    const unknown = conns.flatMap((c) => [
      ...(c.user_id && !userNames.value.has(c.user_id) ? [`u${c.user_id}`] : []),
      ...(c.inbound_id && !inboundNames.value.has(c.inbound_id) ? [`i${c.inbound_id}`] : []),
      ...(c.outbound && !outboundTags.value.includes(c.outbound) ? [`o${c.outbound}`] : []),
    ])
    if (fetched && !unknown.some((k) => !tried.has(k))) return
    fetched = true
    unknown.forEach((k) => tried.add(k))
    try {
      const [users, inbounds, route] = await Promise.all([listUsers(), listInbounds(), getRouteSettings()])
      userNames.value = new Map(users.map((u) => [u.id, u.name]))
      inboundNames.value = new Map(inbounds.map((i) => [i.id, i.name]))
      outboundTags.value = route.outbounds
    } catch {
      /* 见上 */
    }
  }

  // 刷新失败时保留上一次的列表，并显示原因。
  async function load() {
    try {
      const r = await api.listConnections()
      report.value = r
      series.value = pushConnections(series.value, r)
      loadError.value = ''
      if (names) await ensureNames(r.connections)
    } catch (e) {
      loadError.value = errorText(e)
    }
  }
  const refresh = usePolling(load, POLL_MS)

  // 断开成功后先在本地去掉，不等下一轮：正在进行的那一轮刷新会让 refresh 直接返回。
  function drop(keep: (c: api.Connection) => boolean) {
    if (report.value) report.value = { ...report.value, connections: report.value.connections.filter(keep) }
  }

  /** 断开一条连接。它恰好已经结束（connection_not_found）也算完成。 */
  async function close(id: string) {
    try {
      await api.closeConnection(id)
    } catch (e) {
      if (!(e instanceof ApiError && e.code === 'connection_not_found')) throw e
    }
    drop((c) => c.id !== id)
    void refresh()
  }

  /** 断开认出是这个用户的全部连接，返回断开了几条。 */
  async function closeUser(userId: number) {
    const { closed } = await api.closeUserConnections(userId)
    drop((c) => c.user_id !== userId)
    void refresh()
    return closed
  }

  return { report, series, loadError, userNames, inboundNames, outboundTags, close, closeUser }
}
