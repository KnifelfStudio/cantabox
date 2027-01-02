/** 线路图里一行最高多少：行少时不把它们拉得过高。 */
export const MAX_ROW_PX = 96

/** 每个连接画多粗、全部连线加起来最粗多少、最细的一根多细。 */
const PX_PER_CONNECTION = 1.2
const MAX_TOTAL_PX = 40
const MIN_PX = 1.5

/** 一栏里每行的高度：平分这一栏，不超过上限。与卡片里的行（等分的 flex-1 加同样的上限）是同一个算法。 */
export const rowHeight = (height: number, rows: number): number => (rows > 0 ? Math.min(MAX_ROW_PX, height / rows) : 0)

export interface FlowPath {
  /** 第几行。 */
  index: number
  width: number
  d: string
}

const round = (n: number) => Math.round(n * 10) / 10

/**
 * 一侧的连线：从各行的中线汇到服务器卡片的半高处（right 则从那里分到各行），粗细按连接数。没有连接的行不画。
 * 汇合处一根挨一根排开，看得出是几股。
 */
export function flowPaths(counts: number[], { width, height, side }: { width: number; height: number; side: 'left' | 'right' }): FlowPath[] {
  if (height <= 0) return []
  const row = rowHeight(height, counts.length)
  const total = counts.reduce((a, b) => a + b, 0)
  const scale = Math.min(PX_PER_CONNECTION, MAX_TOTAL_PX / total)
  const strands = counts.map((n, index) => ({ index, width: Math.max(MIN_PX, n * scale) })).filter((s) => counts[s.index] > 0)
  let y = (height - strands.reduce((a, s) => a + s.width, 0)) / 2
  return strands.map((s) => {
    const joint = round(y + s.width / 2)
    y += s.width
    const own = round(row * (s.index + 0.5))
    const [from, to] = side === 'left' ? [own, joint] : [joint, own]
    return { ...s, d: `M0,${from}C${width / 2},${from} ${width / 2},${to} ${width},${to}` }
  })
}

/** 一栏最多几行：再多，线路图就比一屏还高了。 */
const MAX_ROWS = 10

/** 放不下时挑出要列的几行（最后一行留给「还有几个」）：urgent 的优先，其余按原顺序补满，显示时保持原顺序。 */
export function pickRows<T>(rows: T[], urgent: (row: T) => boolean): { shown: T[]; hidden: T[] } {
  if (rows.length <= MAX_ROWS) return { shown: rows, hidden: [] }
  const keep = new Set([...rows.filter(urgent), ...rows.filter((r) => !urgent(r))].slice(0, MAX_ROWS - 1))
  return { shown: rows.filter((r) => keep.has(r)), hidden: rows.filter((r) => !keep.has(r)) }
}
