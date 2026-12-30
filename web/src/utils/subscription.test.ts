import { describe, expect, it } from 'vitest'
import { formatUrl, importUrl } from './subscription'

describe('formatUrl', () => {
  it.each([
    ['https://a.example/p/sub/tok', 'clash', 'https://a.example/p/sub/tok?format=clash'],
    ['https://a.example/p/sub/tok?x=1', 'sing-box', 'https://a.example/p/sub/tok?x=1&format=sing-box'],
    ['https://a.example/p/sub/tok?format=v2ray&x=1', 'clash', 'https://a.example/p/sub/tok?format=clash&x=1'], // 替换而不是重复
    ['https://a.example:8443/sub/tok#frag', 'v2ray', 'https://a.example:8443/sub/tok?format=v2ray#frag'],
  ])('%s + %s', (base, format, want) => {
    expect(formatUrl(base, format)).toBe(want)
  })
})

describe('importUrl', () => {
  // 订阅地址自己带 ? 与 &，名称带空格和 #：都要转义，否则客户端会截断地址或读错名称。
  const url = 'https://a.example/sub/tok?format=x&y=1'
  const u = 'https%3A%2F%2Fa.example%2Fsub%2Ftok%3Fformat%3Dx%26y%3D1'
  it.each([
    ['auto', `clash://install-config?url=${u}&name=a%20%23b`],
    ['clash', `clash://install-config?url=${u}&name=a%20%23b`],
    ['cantabox', `cantabox://install-config?url=${u}&name=a%20%23b`],
    ['sing-box', `sing-box://import-remote-profile?url=${u}#a%20%23b`],
    ['surge', `surge:///install-config?url=${u}`], // 三斜杠、不带 name
    ['v2ray', ''], // 没有各客户端通用的导入协议
  ])('%s', (format, want) => {
    expect(importUrl(format, url, 'a #b')).toBe(want)
  })
})
