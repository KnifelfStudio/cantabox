const round = (n: number) => Math.round(n * 100) / 100

/** 把 value（0 到 top 之外的夹到边上）换成 viewBox 里的 y：向下、100 是基线。 */
export function toY(value: number, top: number): number {
  return 100 - (Math.min(Math.max(value, 0), top) / top) * 100
}

/**
 * 穿过 ys 各点的单调三次贝塞尔（Fritsch–Carlson）的 "C…" 段，不含起点：第 i 个点在 x = x0 + i·dx（|dx| 为 1，
 * 负的就是从右往左画，堆叠面积回程用）。比折线平和，又不会像样条那样在陡变处冲出基线或顶部、凭空画出不存在的峰值。
 */
export function curveTo(ys: number[], x0: number, dx: 1 | -1): string {
  const d = ys.slice(1).map((y, i) => y - ys[i]) // 相邻点的斜率（每步 1）
  // 各点的切线斜率：两侧同向取调和平均（保证不过冲），极值点取 0，两端沿用唯一的一侧。
  const m = ys.map((_, i) => {
    if (i === 0) return d[0]
    if (i === ys.length - 1) return d[i - 1]
    return d[i - 1] * d[i] <= 0 ? 0 : (2 * d[i - 1] * d[i]) / (d[i - 1] + d[i])
  })
  let out = ''
  for (let i = 1; i < ys.length; i++) {
    const x = x0 + i * dx
    out += `C${round(x - (dx * 2) / 3)},${round(ys[i - 1] + m[i - 1] / 3)} ${round(x - dx / 3)},${round(ys[i] - m[i] / 3)} ${x},${round(ys[i])}`
  }
  return out
}
