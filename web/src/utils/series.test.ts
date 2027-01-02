import { expect, it } from 'vitest'
import { curveTo } from './series'

// 各段的两个控制点的 y：曲线不会越出它们的范围。
const controls = (ys: number[]) =>
  curveTo(ys, 0, 1)
    .split('C')
    .slice(1)
    .map((s) => s.split(/[ ,]/).map(Number))
    .flatMap((s) => [s[1], s[3]])

it.each([[[100, 100, 0, 100, 100]], [[0, 0, 100, 0, 0]], [[100, 90, 89, 10, 0]]])('curveTo 不过冲：%j 的尖峰与低谷不越出相邻的点', (ys) => {
  expect(Math.min(...controls(ys))).toBeGreaterThanOrEqual(Math.min(...ys))
  expect(Math.max(...controls(ys))).toBeLessThanOrEqual(Math.max(...ys))
})

it('curveTo 把平的数据画成平的', () => {
  expect(controls([50, 50, 50])).toEqual([50, 50, 50, 50])
})
