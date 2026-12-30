/** 订阅端点认的 ?format= 取值（后端 subscription/detect.go 的 formatNames），label 是客户端的名字。 */
export const SUBSCRIPTION_FORMATS = [
  { value: 'clash', label: 'Clash Meta' },
  { value: 'sing-box', label: 'sing-box' },
  { value: 'cantabox', label: 'CantaBox' },
  { value: 'surge', label: 'Surge' },
  { value: 'v2ray', label: 'v2ray' },
] as const

/**
 * 在订阅地址上显式指定格式：覆盖按 User-Agent 的自动选择，给不会自报家门的客户端（或浏览器里看看）用。
 * 用 URL 而不是拼字符串：地址已有查询串时追加、已有 format 时替换，并保留 # 之后的部分。
 */
export function formatUrl(base: string, format: string): string {
  const u = new URL(base)
  u.searchParams.set('format', format)
  return u.href
}

/**
 * 一键导入链接：用自定义协议把订阅地址交给本机装的客户端。自动识别走 clash://（Clash 系客户端与 CantaBox 都认，
 * 拉取时后端按 User-Agent 给对应格式）。Surge 用 surge:///install-config（三斜杠，不带 name）。
 * v2ray 没有各客户端通用的导入协议，返回空串。
 */
export function importUrl(format: string, url: string, name: string): string {
  if (format === 'v2ray') return ''
  const u = encodeURIComponent(url)
  const n = encodeURIComponent(name)
  if (format === 'sing-box') return `sing-box://import-remote-profile?url=${u}#${n}`
  if (format === 'surge') return `surge:///install-config?url=${u}`
  return `${format === 'cantabox' ? 'cantabox' : 'clash'}://install-config?url=${u}&name=${n}`
}
