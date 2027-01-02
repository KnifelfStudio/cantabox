import type { Metric, SystemHistoryPoint, SystemStatus } from '../api/system'
import { toY } from './series'
import { percentOf } from './vitals'

/** 总览上的曲线覆盖多久，与后端保留的时长一致（sysinfo.HistorySpan）。 */
export const SPAN_MS = 86_400_000

/** 某一时刻的读数。null 是没读出来，不是 0。 */
export interface Sample {
  at: number
  cpu: number | null
  cpuPeak: number | null
  memory: number | null
  rx: number | null
  rxPeak: number | null
  tx: number | null
}

/** 后端的历史接上此刻的读数：后端几分钟才一格，不接的话曲线末尾总比旁边的数字旧。 */
export function toSamples(points: SystemHistoryPoint[], status: SystemStatus | null, now: number): Sample[] {
  const samples: Sample[] = points
    .map((p) => ({
      at: Date.parse(p.at),
      cpu: p.cpu_percent,
      cpuPeak: p.cpu_peak_percent,
      memory: p.memory_percent,
      rx: p.rx_bytes_per_sec,
      rxPeak: p.rx_peak_bytes_per_sec,
      tx: p.tx_bytes_per_sec,
    }))
    // 晚于此刻的（浏览器的时钟慢了）也不要，否则接上的这个点会让曲线折回去。
    .filter((s) => s.at >= now - SPAN_MS && s.at <= now)
  if (status) {
    const read = (m: Metric, value: number) => (status.unavailable?.includes(m) ? null : value)
    const cpu = read('cpu', status.cpu_percent)
    const rx = read('network', status.network.rx_bytes_per_sec)
    samples.push({
      at: now,
      cpu,
      cpuPeak: cpu,
      memory: read('memory', percentOf(status.memory.used_bytes, status.memory.total_bytes)),
      rx,
      rxPeak: rx,
      tx: read('network', status.network.tx_bytes_per_sec),
    })
  }
  return samples
}

const round = (n: number) => Math.round(n * 100) / 100

/**
 * 曲线与它下方面积的 SVG 路径，坐标系是 viewBox `0 0 1000 100`：x 按时间，y 向下、100 是基线。
 * 没读出来的点、相隔超过 gapMs 的两点（面板停过）之间断开，连起来就成了没有过的读数。一段里只有一个点画不出线，略去。
 */
export function linePaths(samples: Sample[], get: (s: Sample) => number | null, box: { from: number; to: number; top: number; gapMs: number }): { line: string; area: string } {
  const top = box.top > 0 ? box.top : 1
  const segments: [number, number][][] = []
  let last = -Infinity
  for (const s of samples) {
    const v = get(s)
    if (v === null) {
      last = -Infinity
      continue
    }
    if (s.at - last > box.gapMs) segments.push([])
    segments[segments.length - 1].push([round(((s.at - box.from) / (box.to - box.from)) * 1000), round(toY(v, top))])
    last = s.at
  }
  let line = ''
  let area = ''
  for (const seg of segments.filter((x) => x.length > 1)) {
    const d = `M${seg.map((p) => p.join()).join('L')}`
    line += d
    area += `${d}L${seg[seg.length - 1][0]},100L${seg[0][0]},100Z`
  }
  return { line, area }
}

/** 离时刻 t 最近的一格的下标；没有数据是 null。 */
export function nearestSample(samples: Sample[], t: number): number | null {
  let best: number | null = null
  samples.forEach((s, i) => {
    if (best === null || Math.abs(s.at - t) < Math.abs(samples[best].at - t)) best = i
  })
  return best
}

/** 最大值，跳过没读出来的；一个都没有是 null。 */
export function peakOf(samples: Sample[], get: (s: Sample) => number | null): number | null {
  return samples.reduce<number | null>((max, s) => {
    const v = get(s)
    return v === null ? max : Math.max(max ?? v, v)
  }, null)
}

/**
 * 网速曲线的纵轴上限。末尾一格是此刻的瞬时值，常比几分钟的平均高出几倍，不算它：否则整条曲线每次刷新都忽高忽低；
 * 超出上限的画到顶为止。还没有历史时才按它。留一点空，最高的那一段才不会贴着边被切平。
 */
export function rateTop(samples: Sample[]): number {
  const peak = (list: Sample[]) => Math.max(peakOf(list, (s) => s.rx) ?? 0, peakOf(list, (s) => s.tx) ?? 0)
  return (peak(samples.slice(0, -1)) || peak(samples)) * 1.08
}

/** 横轴的刻度：from 与 to 之间本地时间 0、6、12、18 点。 */
export function hourTicks(from: number, to: number): number[] {
  const d = new Date(from)
  d.setHours(Math.floor(d.getHours() / 6) * 6 + 6, 0, 0, 0)
  const out: number[] = []
  // 逐次用 setHours 而不是加毫秒：夏令时切换那天一格不是 6 小时。
  for (; d.getTime() < to; d.setHours(d.getHours() + 6)) out.push(d.getTime())
  return out
}

export interface AxisLabel {
  key: string
  text: string
  /** 离左边多少像素。 */
  left: number
}

// 12px 字号下的估算，只用来判断会不会撞上，不必量真实宽度。
const textWidth = (s: string) => [...s].reduce((w, c) => w + (c > '\u00ff' ? 12 : 7), 0)
const LABEL_GAP = 8

/**
 * 横轴上的文字：两端、核心启动时刻（mark，标在它那条线的旁边）、6 小时的整点。会撞上的不标，只有启动时刻一定标出来。
 * 宽度从手机到宽屏差好几倍，固定标几个总有一头不合适。
 */
export function axisLabels(o: { from: number; to: number; width: number; start: string; end: string; mark: { at: number; text: string } | null; tick: (t: number) => string }): AxisLabel[] {
  let out: (AxisLabel & { right: number })[] = []
  const x = (t: number) => ((t - o.from) / (o.to - o.from)) * o.width
  const label = (key: string, text: string, left: number) => ({ key, text, left, right: left + textWidth(text) })
  const fits = (l: (typeof out)[number]) => l.left >= 0 && l.right <= o.width
  const clash = (a: (typeof out)[number], b: (typeof out)[number]) => a.left < b.right + LABEL_GAP && a.right + LABEL_GAP > b.left
  const place = (...choices: typeof out) => {
    const free = choices.find((l) => fits(l) && !out.some((other) => clash(l, other)))
    if (free) out.push(free)
    return free !== undefined
  }
  place(label('start', o.start, 0))
  place(label('end', o.end, o.width - textWidth(o.end)))
  if (o.mark) {
    const at = x(o.mark.at)
    const sides = [label('mark', o.mark.text, at + 4), label('mark', o.mark.text, at - 4 - textWidth(o.mark.text))]
    const forced = sides.find(fits)
    if (!place(...sides) && forced) out = [...out.filter((other) => !clash(forced, other)), forced]
  }
  for (const t of hourTicks(o.from, o.to)) place(label(String(t), o.tick(t), x(t) - textWidth(o.tick(t)) / 2))
  return out.map(({ key, text, left }) => ({ key, text, left }))
}
