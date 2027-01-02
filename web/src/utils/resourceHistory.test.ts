import { describe, expect, it } from 'vitest'
import type { SystemHistoryPoint, SystemStatus } from '../api/system'
import { axisLabels, hourTicks, linePaths, nearestSample, peakOf, rateTop, type Sample, SPAN_MS, toSamples } from './resourceHistory'

const MIN = 60_000
const T0 = Date.parse('2027-01-02T00:00:00Z')

const point = (min: number, over: Partial<SystemHistoryPoint> = {}): SystemHistoryPoint => ({
  at: new Date(T0 + min * MIN).toISOString(),
  cpu_percent: 10,
  cpu_peak_percent: 20,
  memory_percent: 40,
  rx_bytes_per_sec: 100,
  rx_peak_bytes_per_sec: 300,
  tx_bytes_per_sec: 50,
  ...over,
})
const status = (over: Partial<SystemStatus> = {}): SystemStatus => ({
  cpu_percent: 33,
  memory: { used_bytes: 1, total_bytes: 2 },
  disk: { used_bytes: 1, total_bytes: 2 },
  network: { rx_bytes_per_sec: 900, tx_bytes_per_sec: 90, rx_total_bytes: 0, tx_total_bytes: 0 },
  uptime_seconds: 1,
  unavailable: [],
  ...over,
})
const sample = (min: number, rx: number | null): Sample => ({ at: T0 + min * MIN, cpu: null, cpuPeak: null, memory: null, rx, rxPeak: rx, tx: null })

describe('toSamples', () => {
  it('末尾接上此刻的读数，曲线一直画到现在', () => {
    const got = toSamples([point(0), point(5)], status(), T0 + 7 * MIN)
    expect(got.map((s) => [(s.at - T0) / MIN, s.cpu, s.memory, s.rx, s.tx])).toEqual([
      [0, 10, 40, 100, 50],
      [5, 10, 40, 100, 50],
      [7, 33, 50, 900, 90],
    ])
  })

  it('此刻读不出来的指标是 null，不是 0', () => {
    const [s] = toSamples([], status({ unavailable: ['cpu', 'network'] }), T0)
    expect([s.cpu, s.memory, s.rx, s.tx]).toEqual([null, 50, null, null])
  })

  it('没有当前读数时只有历史；24 小时之前的不要', () => {
    const got = toSamples([point(0), point(10)], null, T0 + SPAN_MS + 5 * MIN)
    expect(got.map((s) => (s.at - T0) / MIN)).toEqual([10])
  })
})

describe('linePaths', () => {
  const box = { from: T0, to: T0 + 100 * MIN, top: 100, gapMs: 12 * MIN }

  it('横轴按时间、纵轴按上限换算到 1000×100 的坐标', () => {
    const { line, area } = linePaths([sample(0, 0), sample(10, 50)], (s) => s.rx, box)
    expect(line).toBe('M0,100L100,50')
    expect(area).toBe('M0,100L100,50L100,100L0,100Z')
  })

  it.each([
    ['中间有读不出来的点', [sample(0, 10), sample(5, 20), sample(10, null), sample(15, 30), sample(20, 40)]],
    ['面板停过一段时间', [sample(0, 10), sample(5, 20), sample(50, 30), sample(55, 40)]],
  ])('%s：断成两段，不连成一条直线', (_, samples) => {
    expect(linePaths(samples, (s) => s.rx, box).line.match(/M/g)).toHaveLength(2)
  })

  it('孤立的一个点画不出线；上限为 0（全程没有流量）时贴着基线', () => {
    expect(linePaths([sample(0, 10)], (s) => s.rx, box)).toEqual({ line: '', area: '' })
    expect(linePaths([sample(0, 0), sample(10, 0)], (s) => s.rx, { ...box, top: 0 }).line).toBe('M0,100L100,100')
  })
})

it('nearestSample 取离指针最近的一格，没有数据是 null', () => {
  const samples = [sample(0, 1), sample(5, 2), sample(10, 3)]
  expect(nearestSample(samples, T0 + 7 * MIN)).toBe(1)
  expect(nearestSample(samples, T0 + 8 * MIN)).toBe(2)
  expect(nearestSample(samples, T0 - MIN)).toBe(0)
  expect(nearestSample([], T0)).toBeNull()
})

it('peakOf 跳过读不出来的点，一个都没有是 null', () => {
  expect(peakOf([sample(0, 3), sample(5, null), sample(10, 9)], (s) => s.rx)).toBe(9)
  expect(peakOf([sample(0, null)], (s) => s.rx)).toBeNull()
})

it('hourTicks 落在本地时间 6 小时的整点上', () => {
  const from = new Date(2027, 0, 1, 23, 52).getTime()
  const got = hourTicks(from, from + SPAN_MS).map((t) => new Date(t))
  expect(got.map((d) => [d.getDate(), d.getHours(), d.getMinutes()])).toEqual([[2, 0, 0], [2, 6, 0], [2, 12, 0], [2, 18, 0]])
})

describe('axisLabels', () => {
  const from = new Date(2027, 0, 1, 20, 0).getTime()
  const to = from + SPAN_MS
  const at = (width: number, mark: { at: number; text: string } | null) => axisLabels({ from, to, width, start: 'start', end: 'now', mark, tick: (t) => `${new Date(t).getHours()}:00` })
  const texts = (labels: { text: string; left: number }[]) => [...labels].sort((a, b) => a.left - b.left).map((l) => l.text)

  it('首尾贴着两端，中间是 6 小时的整点', () => {
    const got = at(800, null)
    expect(texts(got)).toEqual(['start', '0:00', '6:00', '12:00', '18:00', 'now'])
    expect(got.every((l) => l.left >= 0 && l.left < 800)).toBe(true)
  })

  it('启动时刻一定标出来，压到的刻度让开', () => {
    expect(texts(at(800, { at: from + SPAN_MS * 0.66, text: '11:50 started' }))).toEqual(['start', '0:00', '6:00', '11:50 started', '18:00', 'now'])
    // 刚刚才启动：两边都会撞上，"现在"让给它。
    expect(texts(at(800, { at: to - 60_000, text: '19:59 started' }))).toContain('19:59 started')
  })

  it('手机宽度：启动时刻挪到线的左边，不把"现在"挤掉', () => {
    expect(texts(at(312, { at: from + SPAN_MS * 0.63, text: '10:46 started' }))).toEqual(['start', '10:46 started', 'now'])
  })

  it('很窄时只留放得下的；还没量到宽度时什么都不标', () => {
    expect(texts(at(90, null))).toEqual(['start', 'now'])
    expect(at(0, null)).toEqual([])
  })
})

describe('rateTop', () => {
  const at = (rx: number | null, tx: number | null = 0): Sample => ({ at: 0, cpu: null, cpuPeak: null, memory: null, rx, rxPeak: rx, tx })
  it.each([
    ['此刻的突发不抬高上限', [at(100), at(60), at(900)], 108],
    ['上传比下载大时按上传', [at(10, 200), at(10)], 216],
    ['只有此刻的读数时按它', [at(50)], 54],
    ['历史全是 0 时按此刻的', [at(0), at(50)], 54],
    ['没读出来的不算', [at(null), at(100), at(100)], 108],
    ['没有数据', [], 0],
  ])('%s', (_, samples, want) => expect(rateTop(samples)).toBeCloseTo(want))
})
