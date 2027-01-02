import { expect, it } from 'vitest'
import type { TrafficHistory } from '../api/traffic'
import { summarizeTraffic } from './trafficSummary'

// 2026-12-29 到 2027-01-02：跨月，本月只算 1 月的两天。
const h: TrafficHistory = {
  unit: 'day',
  buckets: ['2026-12-29', '2026-12-30', '2026-12-31', '2027-01-01', '2027-01-02'],
  total: { up_bytes: [1, 1, 1, 2, 3], down_bytes: [10, 10, 10, 20, 30] },
  users: [{ user_id: 7, up_bytes: [0, 0, 1, 2, 3], down_bytes: [0, 0, 10, 20, 30] }],
}

it('今天是最后一天，本月按日历月算，不是最近 30 天', () => {
  const s = summarizeTraffic(h, 3, 2)
  expect([s.today, s.month]).toEqual([33, 55])
})

it('每日柱子与每个用户的柱子各取最近若干天', () => {
  const s = summarizeTraffic(h, 3, 2)
  expect(s.days).toEqual([
    { date: '2026-12-31', down: 10, up: 1 },
    { date: '2027-01-01', down: 20, up: 2 },
    { date: '2027-01-02', down: 30, up: 3 },
  ])
  expect(s.byUser.get(7)).toEqual([22, 33])
  expect(s.byUser.get(8)).toBeUndefined()
})
