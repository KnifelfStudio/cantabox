// 重拍 README 的演示截图（docs/screenshots/{zh-CN,en}/*.webp）。在仓库根目录跑，约 1 分钟：
//
//   make core                                  # 只需一次：带统计接口的 sing-box
//   node scripts/screenshots.mjs               # 截图里的版本号默认取最新标签，VERSION=1.2.3 可指定
//
// 需要 Node 24+、Go、openssl 和本机的 Chrome（装在别处用 CHROME 指定）。面板、客户端和下载源都只在本机，
// 数据是临时目录里的演示数据；总览页的 CPU、内存、磁盘、网速、核心启动时刻与 24 小时曲线由脚本编好（刚启动的面板
// 还没有历史，本机的读数也不像一台服务器），其余都来自真的面板。
import { execFileSync, spawn } from 'node:child_process'
import { copyFileSync, mkdirSync, mkdtempSync, openSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import http from 'node:http'
import net from 'node:net'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { DatabaseSync } from 'node:sqlite'
import { setTimeout as sleep } from 'node:timers/promises'
import { fileURLToPath, pathToFileURL } from 'node:url'

const PUPPETEER = 'puppeteer-core@26.3.0' // 现装进临时目录，不进 web/ 的依赖
const PORT = 9527 // 订阅地址里会显示端口，用缺省的
const local = `http://127.0.0.1:${PORT}`
const origin = `http://panel.example.com:${PORT}` // Chrome 里把它解析回本机
const creds = { username: 'demo', password: 'demo-pass-123456' }
const GiB = 1024 ** 3

const root = fileURLToPath(new URL('..', import.meta.url))
const core = join(root, '.tools/sing-box/sing-box')
const chrome = process.env.CHROME ?? (process.platform === 'darwin' ? '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome' : '/usr/bin/google-chrome')
const run = (cmd, args, cwd = root) => execFileSync(cmd, args, { cwd, stdio: ['ignore', 'pipe', 'inherit'] }).toString().trim()
const version = (process.env.VERSION ?? run('git', ['describe', '--tags', '--abbrev=0'])).replace(/^v/, '')
const rand = (a, b) => a + Math.floor(Math.random() * (b - a))

const portBusy = (port) => new Promise((resolve) => net.connect(port, '127.0.0.1', function () { this.end(), resolve(true) }).on('error', () => resolve(false)))
const freePort = () => new Promise((resolve) => net.createServer().listen(0, '127.0.0.1', function () { const { port } = this.address(); this.close(() => resolve(port)) }))

if (await portBusy(PORT)) throw new Error(`端口 ${PORT} 被占用（开着面板？），先停掉`)
readFileSync(core) // 没有核心就在这里报错，别白构建一遍

// 子进程和临时目录在退出时一起清掉；失败时目录留着看日志。
const tmp = mkdtempSync(join(tmpdir(), 'cantabox-shots-'))
const children = new Set()
process.on('exit', (code) => {
  for (const c of children) c.kill()
  if (code === 0) rmSync(tmp, { recursive: true, force: true })
  else console.error(`失败，日志在 ${tmp}`)
})
process.on('SIGINT', () => process.exit(130))

function start(name, cmd, args) {
  const log = openSync(join(tmp, `${name}.log`), 'a')
  const child = spawn(cmd, args, { stdio: ['ignore', log, log] })
  children.add(child)
  return child
}
const stop = (child) => new Promise((resolve) => (child.once('exit', resolve), child.kill()))

console.log(`构建面板 ${version}`)
run('npm', ['run', 'build'], join(root, 'web'))
run('go', ['build', '-ldflags', `-X main.version=${version}`, '-o', join(tmp, 'cantabox'), './cmd/cantabox'])
run('npm', ['install', '--prefix', join(tmp, 'deps'), '--no-audit', '--no-fund', PUPPETEER])
const { default: puppeteer } = await import(pathToFileURL(join(tmp, 'deps/node_modules/puppeteer-core/lib/puppeteer/puppeteer-core.js')))

const data = join(tmp, 'data')
mkdirSync(join(data, 'core'), { recursive: true })
copyFileSync(core, join(data, 'core/sing-box'))
const [certFile, keyFile] = [join(tmp, 'cert.pem'), join(tmp, 'key.pem')]
execFileSync('openssl', ['req', '-x509', '-newkey', 'rsa:2048', '-nodes', '-days', '365', '-subj', '/CN=hk.example.com', '-addext', 'subjectAltName=DNS:hk.example.com,DNS:jp.example.com', '-keyout', keyFile, '-out', certFile], { stdio: 'ignore' })

let cookie = ''
async function api(method, path, body) {
  const res = await fetch(`${local}/cantabox/api/v1/${path}`, { method, headers: { 'Content-Type': 'application/json', Cookie: cookie }, body: body && JSON.stringify(body) })
  const set = res.headers.getSetCookie()
  if (set.length) cookie = set.map((c) => c.split(';')[0]).join('; ')
  const text = await res.text()
  if (!res.ok) throw new Error(`${method} ${path} ${res.status} ${text}`)
  return text ? JSON.parse(text) : null
}

async function startPanel() {
  const panel = start('panel', join(tmp, 'cantabox'), ['-listen', `127.0.0.1:${PORT}`, '-data', data])
  for (let i = 0; i < 50 && !(await portBusy(PORT)); i++) await sleep(200)
  return panel
}

console.log('灌演示数据')
let panel = await startPanel()
await api('POST', 'auth/login', { username: 'admin', password: 'admin' })
await api('PUT', 'account', { username: creds.username, new_password: creds.password })
await api('POST', 'auth/login', creds)
await api('PUT', 'settings', { node_address: '', domain: 'panel.example.com', port: PORT, panel_path: 'cantabox' })
await api('PUT', 'route/settings', { final: 'direct', block_private: false }) // 下载源在本机，新装缺省的「禁止访问内网与本机」会拦住它
const cert = await api('POST', 'certs/upload', { certificate: readFileSync(certFile, 'utf8'), private_key: readFileSync(keyFile, 'utf8') })

const [hk, jp] = ['hk.example.com', 'jp.example.com']
const withCert = { mode: 'tls', cert_id: cert.id }
const inbounds = []
for (const [name, protocol, port, node_address, tls, transport] of [
  ['HK-Reality', 'vless', 24431, hk, { mode: 'reality', reality: { handshake_server: 'www.example.com', handshake_port: 443, short_id: 'ab12cd34' } }],
  ['HK-Hysteria2', 'hysteria2', 28443, hk, withCert],
  ['JP-TUIC', 'tuic', 29443, jp, withCert],
  ['HK-Trojan-WS', 'trojan', 31443, hk, withCert, { type: 'ws', path: '/trojan' }],
  ['HK-AnyTLS', 'anytls', 32443, hk, withCert],
  ['JP-VMess-WS', 'vmess', 33080, jp, { mode: 'none' }, { type: 'ws', path: '/vmess' }],
  ['HK-Snell', 'snell', 34000, hk, { mode: 'none' }],
]) {
  // 只听回环：演示入站不暴露给局域网
  inbounds.push((await api('POST', 'inbounds', { name, protocol, port, node_address, listener: { address: '127.0.0.1' }, tls, transport })).id)
}
await api('PATCH', `inbounds/${inbounds[5]}`, { enabled: false })

// 名称、配额 GiB、几天后到期、每月重置日、本周期 [上行, 下行] GiB、客户端连哪个入站（有的才在线）
const users = [
  ['alice', 200, 180, 1, [4.5, 63.8], 'HK-Hysteria2'],
  ['bob', 100, 75, 0, [3.5, 47], 'HK-AnyTLS'],
  ['charlie', 0, 0, 0, [7.5, 99.8], 'HK-Trojan-WS'],
  ['diana', 50, 6, 0, [2.1, 27.8]],
  ['evan', 30, 0, 0, [2.3, 31.2]],
  ['fiona', 500, 365, 0, [3.6, 52.5]],
  ['george', 100, 40, 0, [0, 0]],
]
const ids = {}
for (const [name, quota, days, reset_day] of users) {
  const expires = new Date(Date.now() + days * 86400e3)
  expires.setHours(23, 59, 59, 0)
  ids[name] = (await api('POST', 'users', { name, quota_bytes: quota * GiB, expires_at: days ? expires : null, reset_day, inbound_ids: inbounds })).id
}
await api('PATCH', `users/${ids.george}`, { enabled: false })

// 流量历史没有写入接口，停掉面板直接写库。reset_at 要在最近一次重置之后，否则有重置日的用户会被清零。
await stop(panel)
const db = new DatabaseSync(join(data, 'panel.db'))
const now = Math.floor(Date.now() / 1000)
db.exec('DELETE FROM traffic_totals; DELETE FROM traffic_daily')
const daily = [15, 23, 26, 19, 19, 18, 18, 14, 24, 23, 17, 14, 14, 15, 14, 25, 22, 15, 18, 17, 14, 14, 22, 25, 17, 19, 18, 16, 15, 20] // 最近 30 天的下行总量 GiB
const total = users.reduce((sum, u) => sum + u[4][1], 0)
for (const [name, , , , [up, down]] of users) {
  db.prepare('INSERT INTO traffic_totals (user_id, up_bytes, down_bytes, reset_at, updated_at) VALUES (?, ?, ?, ?, ?)').run(ids[name], Math.round(up * GiB), Math.round(down * GiB), now, now)
  daily.forEach((gib, i) => {
    const day = new Date(Date.now() - (daily.length - 1 - i) * 86400e3).toLocaleDateString('sv') // 本地时区的 YYYY-MM-DD
    const bytes = (gib * GiB * down) / total
    db.prepare('INSERT INTO traffic_daily (user_id, day, up_bytes, down_bytes) VALUES (?, ?, ?, ?)').run(ids[name], day, Math.round(bytes * 0.071), Math.round(bytes))
  })
}
db.close()
panel = await startPanel()

console.log('造在线连接')
// 慢速下载源：每个响应随机速率、随机时长。
const source = http.createServer((_, res) => {
  const chunk = Buffer.alloc(rand(8, 40) * 256) // 每 250ms 一块，约 8–40 KB/s
  const tick = setInterval(() => res.write(chunk), 250)
  const end = setTimeout(() => res.end(), rand(20_000, 70_000))
  res.on('close', () => (clearInterval(tick), clearTimeout(end)))
})
await new Promise((resolve) => source.listen(0, '127.0.0.1', resolve))
const target = `127.0.0.1:${source.address().port}`

async function download(proxyPort) {
  for (;;) {
    await sleep(rand(0, 6000))
    await new Promise((done) => {
      http.get({ host: '127.0.0.1', port: proxyPort, path: `http://${target}/`, headers: { host: target }, agent: false }, (res) => res.resume().on('close', done)).on('error', done)
    })
  }
}

// 订阅地址取面板给的；客户端配置就是 sing-box 订阅里的出站，服务器换成本机。
const subPath = async (name) => new URL((await api('POST', 'share-links', { user_ids: [ids[name]] }))[0].subscription_url, origin).pathname
const proxies = []
for (const [name, , , , , tag] of users.filter((u) => u[5])) {
  const sub = await (await fetch(`${local}${await subPath(name)}?format=sing-box`)).json()
  const outbound = sub.outbounds.find((o) => o.tag === tag)
  outbound.server = '127.0.0.1'
  outbound.tls.certificate_path = certFile
  const port = await freePort()
  const config = join(tmp, `client-${name}.json`)
  writeFileSync(config, JSON.stringify({ log: { level: 'error' }, inbounds: [{ type: 'mixed', listen: '127.0.0.1', listen_port: port }], outbounds: [outbound], route: { final: tag } }))
  start(`client-${name}`, core, ['run', '-c', config])
  proxies.push(port)
}
await sleep(1000)
for (let i = 0; i < 15; i++) download(proxies[i % proxies.length])
await sleep(12_000)
if (!(await api('GET', 'connections')).connections?.length) throw new Error('没有造出在线连接，看 client-*.log')
// 核心刚启动的 15 秒不检查端口，查完之前总览与入站页都写着「还没查到」。
for (let i = 0; !(await api('GET', 'health')).inbounds.length; i++) {
  if (i === 30) throw new Error('端口检查一直没有结果')
  await sleep(2000)
}

// 总览的服务器读数：一天里白天高、夜里低，傍晚一个高峰。带种子，两种语言截出来是同一条曲线。
const MiB = 1024 ** 2
const history = (() => {
  const step = 300
  const n = 86400 / step
  const end = Math.floor(Date.now() / 1000 / step) * step
  let seed = 7
  let drift = 0
  const points = Array.from({ length: n }, (_, i) => {
    const f = (i + 1) / n
    seed = (seed * 16807) % 2147483647
    drift = drift * 0.85 + (seed / 2147483647 - 0.5) * 4
    const day = 0.5 + 0.5 * Math.sin(f * 2 * Math.PI - 2.6)
    const bump = (at, height, width) => height * Math.exp(-(((f - at) / width) ** 2))
    const rx = Math.max(0.3, 2 + 9 * day + bump(0.9, 12, 0.04) + drift) * MiB
    const cpu = Math.max(3, 9 + 12 * day + bump(0.62, 28, 0.02) + bump(0.9, 16, 0.03) + drift)
    return { at: new Date((end - (n - 1 - i) * step) * 1000), cpu_percent: cpu, cpu_peak_percent: cpu * 1.4, memory_percent: 38 + f * 4 + drift / 4, rx_bytes_per_sec: rx, rx_peak_bytes_per_sec: rx * 1.8, tx_bytes_per_sec: rx * 0.28 }
  })
  return { step_seconds: step, points }
})()
// 此刻的读数接着曲线的末尾，不然最右边会有一截竖线。
const last = history.points.at(-1)
const system = {
  cpu_percent: last.cpu_percent,
  memory: { used_bytes: (last.memory_percent / 100) * 4 * GiB, total_bytes: 4 * GiB },
  disk: { used_bytes: 23.2 * GiB, total_bytes: 40 * GiB },
  network: { rx_bytes_per_sec: last.rx_bytes_per_sec, tx_bytes_per_sec: last.tx_bytes_per_sec, rx_total_bytes: 590 * GiB, tx_total_bytes: 44 * GiB },
  uptime_seconds: 12 * 86400 + 4 * 3600,
  unavailable: [],
}
// 核心其实刚启动半分钟，写成 9 小时前，曲线上的启动标注才落在中间。
const status = { ...(await api('GET', 'core')), uptime_seconds: 9.2 * 3600 }
const canned = { '/cantabox/api/v1/system': system, '/cantabox/api/v1/system/history': history, '/cantabox/api/v1/core': status }

console.log('截图')
const browser = await puppeteer.launch({
  executablePath: chrome,
  headless: true,
  args: ['--host-resolver-rules=MAP panel.example.com 127.0.0.1', '--disable-background-timer-throttling', '--disable-renderer-backgrounding', '--disable-backgrounding-occluded-windows'],
})
const alice = await subPath('alice')

await Promise.all(['zh-CN', 'en'].map(async (locale) => {
  const dir = join(root, 'docs/screenshots', locale)
  // 语言与主题记在 localStorage，两种语言各用一个上下文才不会互相改。
  const page = await (await browser.createBrowserContext()).newPage()
  const size = (width, height, deviceScaleFactor = 2) => page.setViewport({ width, height, deviceScaleFactor })
  const prefer = async (theme) => {
    await page.evaluate((l, t) => (localStorage.setItem('locale', l), localStorage.setItem('theme-mode', t)), locale, theme)
    await page.reload({ waitUntil: 'networkidle0' })
  }
  const open = async (url) => {
    await page.goto(url, { waitUntil: 'networkidle0' })
    await sleep(2500)
  }
  await page.setRequestInterception(true)
  page.on('request', (req) => {
    const body = canned[new URL(req.url()).pathname]
    return body ? req.respond({ contentType: 'application/json', body: JSON.stringify(body) }) : req.continue()
  })
  const shot = (name) => page.screenshot({ path: join(dir, `${name}.webp`), type: 'webp', quality: 82 })

  await size(1440, 900)
  await page.goto(`${origin}/cantabox/login`, { waitUntil: 'networkidle0' })
  await prefer('dark')
  await page.type('input[autocomplete=username]', creds.username)
  await page.type('input[autocomplete=current-password]', creds.password)
  await page.click('button[type=submit]')
  await page.waitForSelector('header')

  await size(1440, 900)
  await open(`${origin}/cantabox/`)
  await shot('overview')

  await open(`${origin}/cantabox/inbounds`)
  await shot('inbounds')
  await open(`${origin}/cantabox/users`)
  await shot('users')
  await prefer('light')
  await sleep(2500)
  await shot('light')

  await prefer('dark')
  await size(430, 932, 3)
  await open(origin + alice)
  await shot('subscription')
}))

await browser.close()
await stop(panel)
console.log('完成：docs/screenshots/')
process.exit(0)
