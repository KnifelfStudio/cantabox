import { describe, expect, it } from 'vitest'
import { percentOf, usageLevel, usageTone } from './vitals'

describe('usageLevel', () => {
  it.each([
    [0, 'normal'],
    [74.9, 'normal'],
    [75, 'warning'],
    [89.9, 'warning'],
    [90, 'danger'],
    [100, 'danger'],
  ] as const)('%s%% is %s', (percent, want) => {
    expect(usageLevel(percent)).toBe(want)
  })
})

describe('usageTone', () => {
  // 与 usageLevel 的三档对齐：平时是主色，提醒是 warning，告警是 error。用量条与总览共用这一张映射。
  it.each([
    [0, 'primary'],
    [74.9, 'primary'],
    [75, 'warning'],
    [89.9, 'warning'],
    [90, 'error'],
    [100, 'error'],
  ] as const)('%s%% is %s', (percent, want) => {
    expect(usageTone(percent)).toBe(want)
  })
})

describe('percentOf', () => {
  it.each([
    [0, 100, 0],
    [25, 100, 25],
    [100, 100, 100],
    [150, 100, 100], // 读数略超过总量时不画出界
    [5, 0, 0], // 总量未知
  ])('%s of %s is %s', (used, total, want) => {
    expect(percentOf(used, total)).toBe(want)
  })
})
