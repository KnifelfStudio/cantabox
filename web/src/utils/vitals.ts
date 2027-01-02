export type UsageLevel = 'normal' | 'warning' | 'danger'

/** 占用越高越醒目：平时正常，到 75% 提醒，到 90% 告警。 */
export function usageLevel(percent: number): UsageLevel {
  if (percent >= 90) return 'danger'
  if (percent >= 75) return 'warning'
  return 'normal'
}

// 用量等级对应的语义色（经 utils/tone 取类名）：平时是主色，提醒是 warning，告警是 error。
const USAGE_TONES: Record<UsageLevel, string> = { normal: 'primary', warning: 'warning', danger: 'error' }

/** 占用百分比 → 语义色名：用量条（用户页）与总览共用，两处的颜色因此一直一致。 */
export const usageTone = (percent: number): string => USAGE_TONES[usageLevel(percent)]

/** 已用占总量的百分比（0–100）；总量未知（0）时是 0。 */
export function percentOf(used: number, total: number): number {
  return total > 0 ? Math.min(100, (used / total) * 100) : 0
}
