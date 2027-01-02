import { request } from './client'

export interface Usage {
  used_bytes: number
  total_bytes: number
}

export type Metric = 'cpu' | 'memory' | 'disk' | 'network' | 'uptime'

/** 服务器的资源占用，来自后端后台定时的采样（面板刚启动、第一轮采样完成前接口返回 503 not_ready）。 */
export interface SystemStatus {
  /** 0–100，相邻两次采样之间。 */
  cpu_percent: number
  memory: Usage
  /** 面板数据目录所在的文件系统。 */
  disk: Usage
  network: {
    rx_bytes_per_sec: number
    tx_bytes_per_sec: number
    /** 开机以来累计。 */
    rx_total_bytes: number
    tx_total_bytes: number
  }
  /** 服务器开机以来。 */
  uptime_seconds: number
  /** 这次读不出来的指标（个别接口读不到不影响其余），对应的数字是 0、不能当真；原因在面板日志里。 */
  unavailable: Metric[]
}

export const getSystemStatus = () => request<SystemStatus>('GET', 'system')

/** 历史里的一格：平均值，CPU 与下行另带峰值。null 是整格都没读出来，不是 0。 */
export interface SystemHistoryPoint {
  /** 这一格的起点。 */
  at: string
  cpu_percent: number | null
  cpu_peak_percent: number | null
  memory_percent: number | null
  rx_bytes_per_sec: number | null
  rx_peak_bytes_per_sec: number | null
  tx_bytes_per_sec: number | null
}

/** 最近 24 小时，按时间升序。只在后端内存里，面板重启后重新积累（刚启动时 points 为空）。 */
export interface SystemHistory {
  step_seconds: number
  points: SystemHistoryPoint[]
}

export const getSystemHistory = () => request<SystemHistory>('GET', 'system/history')
