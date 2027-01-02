import type { TrafficHistory } from '../api/traffic'

export interface DayTraffic {
  date: string
  up: number
  down: number
}

export interface TrafficSummary {
  today: number
  /** 这个日历月到今天为止。 */
  month: number
  /** 最近若干天，今天在最后。 */
  days: DayTraffic[]
  /** 用户 id → 最近若干天每天的上下行合计；没有流量的用户不在里面。 */
  byUser: ReadonlyMap<number, number[]>
}

/** 由按天的历史算出总览要的几个数。历史要覆盖整个月，否则本月会少算。 */
export function summarizeTraffic(h: TrafficHistory, days: number, userDays: number): TrafficSummary {
  const all = h.buckets.map((date, i) => ({ date, up: h.total.up_bytes[i], down: h.total.down_bytes[i] }))
  const total = (list: DayTraffic[]) => list.reduce((t, d) => t + d.up + d.down, 0)
  const month = all.at(-1)?.date.slice(0, 7)
  return {
    today: total(all.slice(-1)),
    month: total(all.filter((d) => d.date.slice(0, 7) === month)),
    days: all.slice(-days),
    byUser: new Map(h.users.map((u) => [u.user_id, u.up_bytes.map((v, i) => v + u.down_bytes[i]).slice(-userDays)])),
  }
}
