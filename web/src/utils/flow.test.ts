import { describe, expect, it } from 'vitest'
import { flowPaths, MAX_ROW_PX, pickRows, rowHeight } from './flow'

describe('rowHeight', () => {
  it('行多时平分这一栏的高度，行少时不超过上限', () => {
    expect(rowHeight(600, 10)).toBe(60)
    expect(rowHeight(600, 2)).toBe(MAX_ROW_PX)
    expect(rowHeight(600, 0)).toBe(0)
  })
})

describe('flowPaths', () => {
  const box = { width: 50, height: 400, side: 'left' as const }

  it('没有连接的行不画；粗细与连接数成正比，最细也看得见', () => {
    const got = flowPaths([10, 0, 5, 1], box)
    expect(got.map((p) => p.index)).toEqual([0, 2, 3])
    expect(got[0].width).toBeCloseTo(got[1].width * 2)
    expect(got[2].width).toBeGreaterThanOrEqual(1.5)
  })

  it('连接很多时总粗细封顶，不会糊成一片', () => {
    const got = flowPaths([500, 300, 200], box)
    expect(got.reduce((t, p) => t + p.width, 0)).toBeLessThanOrEqual(44)
  })

  it('左边的线从各行的中线出发、汇到服务器半高处；右边反过来', () => {
    const [left] = flowPaths([1], box)
    expect(left.d).toMatch(/^M0,48C/) // 一行 96px，中线 48
    expect(left.d).toMatch(/ 50,200$/)
    const [right] = flowPaths([1], { ...box, side: 'right' })
    expect(right.d).toMatch(/^M0,200C/)
    expect(right.d).toMatch(/ 50,48$/)
  })

  it('还没量到高度时什么都不画', () => {
    expect(flowPaths([1, 2], { ...box, height: 0 })).toEqual([])
  })
})

describe('pickRows', () => {
  const rows = Array.from({ length: 14 }, (_, i) => i + 1)

  it('放得下就全列', () => {
    expect(pickRows(rows.slice(0, 10), () => false)).toEqual({ shown: rows.slice(0, 10), hidden: [] })
  })

  it('放不下时最后一行留给「还有几个」，有问题的不会被藏起来，顺序不变', () => {
    const { shown, hidden } = pickRows(rows, (n) => n === 13)
    expect(shown).toEqual([1, 2, 3, 4, 5, 6, 7, 8, 13])
    expect(hidden).toEqual([9, 10, 11, 12, 14])
  })

  it('有问题的比能列的还多：也只列这么多', () => {
    expect(pickRows(rows, () => true).shown).toHaveLength(9)
  })
})
