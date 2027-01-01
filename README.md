<div align="center">

<img src="web/src/assets/logo.svg" width="128" alt="">

# CantaBox

轻量的 sing-box 服务端管理面板：单二进制、SQLite 存储，一条命令部署。

[![License](https://img.shields.io/badge/license-GPL--3.0-blue)](LICENSE)
[![Docker](https://img.shields.io/docker/v/knifelfpro/cantabox?label=docker&sort=semver)](https://hub.docker.com/r/knifelfpro/cantabox)
[![sing-box](https://img.shields.io/badge/sing--box-1.14-7b61ff)](https://github.com/SagerNet/sing-box)

**简体中文** | [English](README.en.md)

</div>

![总览](docs/screenshots/zh-CN/overview.webp)

<p>
  <img src="docs/screenshots/zh-CN/inbounds.webp" width="49%" alt="入站管理">
  <img src="docs/screenshots/zh-CN/users.webp" width="49%" alt="用户管理">
  <img src="docs/screenshots/zh-CN/light.webp" width="76%" alt="亮色主题">
  <img src="docs/screenshots/zh-CN/subscription.webp" width="22%" alt="订阅页">
</p>

> 截图中的域名、用户与流量均为演示数据。

> 本项目为学习和研究目的开发，不提供服务器、节点或任何网络接入服务。使用时请遵守当地法律法规，详见[免责声明](#免责声明)。

## 特性

- **协议**：VLESS（Reality）、VMess、Trojan、Hysteria2（端口跳跃）、TUIC、AnyTLS、Naive、Snell；支持 WebSocket、HTTPUpgrade、gRPC 传输与多路复用
- **用户**：流量配额、到期时间、每月重置，用尽或到期自动暂停、恢复后自动启用
- **订阅**：Clash Meta、sing-box、Surge、v2ray 与 [CantaBox 桌面客户端](https://github.com/KnifelfStudio/cantabox-gui)五种格式按客户端自动识别，带剩余流量与内置分流；分享链接、二维码，以及给用户看的订阅页
- **监控**：按用户的流量趋势、在线连接（可断开）、服务器状态、入站端口健康检查
- **证书**：自动申请与续签（HTTP-01 / Cloudflare DNS-01，支持泛域名），也可上传自有证书
- **路由**：出站（SOCKS、HTTP、Shadowsocks、WireGuard、Tor、分组）、一键 Warp、路由规则与 DNS
- **安全**：首次登录强制改默认凭据、两步验证、登录限速、Turnstile 人机验证、API Token、自定义面板路径
- **运维**：备份恢复（可定时上传 WebDAV / S3）、核心升级回滚、面板自更新、实时日志、Telegram 告警与 Bot
- **诊断助手**：一键体检解析、证书、端口与连通性；可接任意 OpenAI 兼容模型对话排障
- **稳**：每次改配置先 `sing-box check`，核心起不来自动回滚
- 中英双语，暗色 / 亮色主题，适配手机

## CantaBox 订阅与桌面客户端

**要连 Naive 节点，用 [CantaBox 桌面客户端（cantabox-gui）](https://github.com/KnifelfStudio/cantabox-gui) 加 CantaBox 订阅；多用户 Snell 用 sing-box 或 CantaBox 订阅，Surge/Clash Meta 用 Snell 入站的「Surge 定制」单用户模式。**

CantaBox 订阅是 Clash 订阅的超集（Surge 定制的单用户 Snell 除外，它只进 Surge 与 Clash Meta 订阅）：分流规则、策略组、订阅模板照旧，另外带上 Clash Meta 订阅里没有的 **Naive** 与多用户 **Snell（含 v6）** 节点。客户端内置 mihomo 与 sing-box 双内核，mihomo 连不了的节点自动交给 sing-box 中转，策略组和规则照常使用。支持 macOS、Windows、Linux。

从 [Releases](https://github.com/KnifelfStudio/cantabox-gui/releases/latest) 下载安装，添加订阅时类型选 **CantaBox**，填面板里用户的订阅地址即可（和其他客户端用的是同一个地址）。

## 快速开始

需要 Docker 与 Docker Compose：

```bash
mkdir cantabox && cd cantabox
curl -fsSLO https://raw.githubusercontent.com/KnifelfStudio/cantabox/main/compose.yaml
docker compose up -d
```

打开 `http://<服务器 IP>:9527/cantabox/`，用 `admin` / `admin` 登录，按提示换掉用户名和密码。防火墙记得放行 9527 和你创建的入站端口。

接下来按 **设置节点地址 → 申请证书（用 Reality 可跳过）→ 新建入站 → 新建用户 → 发订阅** 的顺序操作，详见 [使用指南](docs/guide.md)。

<details>
<summary>不用 Docker：脚本 + systemd（Rocky Linux 9 / Debian 系）</summary>

从 [Releases](https://github.com/KnifelfStudio/cantabox/releases) 下载对应架构的 `cantabox-linux-<amd64|arm64>.tar.gz`（或在仓库里 `make release` 自己打包），然后：

```bash
curl -fsSLO https://raw.githubusercontent.com/KnifelfStudio/cantabox/main/scripts/install.sh
sudo sh install.sh --tarball ./cantabox-linux-amd64.tar.gz
```

重跑同一条命令即升级。服务名 `cantabox`，数据在 `/var/lib/cantabox`，运行参数在 `/etc/cantabox/cantabox.env`。

</details>

## 配置

| 环境变量 | 说明 |
|---|---|
| `PANEL_LISTEN` | 监听地址。缺省监听所有地址、端口取面板设置（9527）；设成 `127.0.0.1:9527` 则只本机可达 |
| `PANEL_PROXY_PROTOCOL` | 面板放在会发 PROXY protocol 的反向代理之后时设为 `true`，登录限速才能拿到真实 IP |
| `TZ` | 时区，配额按它的零点重置 |

面板直接就能用 HTTPS：在设置里填「面板基础域名」并在证书页签发它的证书即可，不需要反向代理。

## 常用命令

```bash
docker compose pull && docker compose up -d           # 升级（脚本安装的可在面板里一键更新）
docker compose exec cantabox cantabox reset-admin     # 忘了密码或面板路径
```

## API

OpenAPI 文档在 `GET /<面板路径>/api/v1/openapi.yaml`。在「设置 → 安全」创建 API Token 后：

```bash
curl -H "Authorization: Bearer cbx_…" https://<面板地址>/<面板路径>/api/v1/traffic
```

写请求要带 `Content-Type: application/json`；账号、用户、设置等标有 `x-session-only` 的接口只认登录会话，不接受 Token。

## 开发

需要 Go 与 Node。`make build` 构建，`make test` 运行全部检查，`make dev` 启动开发环境。架构见 [docs/architecture.md](docs/architecture.md)。

## 免责声明

- CantaBox 是一个 sing-box 服务端管理面板，为学习和研究网络技术而开发、分享。
- 本项目**不提供任何服务器、代理节点、订阅或网络接入服务**，也不推荐任何服务商。服务器需要使用者自行准备，节点和订阅由使用者自己创建和管理。
- 请遵守所在国家和地区的法律法规，不得用于任何违法用途。
- 本项目按 [GPL-3.0](LICENSE) 发布，**不附带任何担保**。使用者对自己的使用行为及其后果自行负责。

## 许可证

[GPL-3.0](LICENSE)。镜像与安装包附带的 sing-box 来自 [SagerNet/sing-box](https://github.com/SagerNet/sing-box)，同样以 GPL-3.0 发布。
