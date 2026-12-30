package subscription

import (
	"maps"

	"github.com/KnifelfStudio/cantabox/internal/inbound"
	"github.com/KnifelfStudio/cantabox/internal/share"
)

// cantaBox 渲染 CantaBox 桌面客户端（KnifelfStudio/cantabox-gui）的超集格式：完整的 Clash 配置，加一个格式版本，
// 再加 mihomo 连不了的节点（Naive，多用户的 Snell）。客户端把这些节点拆出来交给自带的 sing-box 中转，其余原样交给 mihomo，
// 所以分流、策略组、DNS 与 Clash 订阅是同一份（renderClash），管理员的 Clash 模板也一并适用（见 Service.Render）。
//
// 必须是单独的格式，不能并进 Clash 订阅：mihomo 遇到一个不认识的节点类型（naive）或版本 5 的 userkey 就拒绝整份配置
// （1.19.35 实测）。字段以客户端的设计文档 §5「超集格式 v1」为准。
type cantaBox struct{ clash } // 内容类型与规则集格式同 Clash

// cantaBoxVersion 是超集的格式版本。客户端遇到比自己新的版本会拒绝并提示升级，
// 所以只在旧客户端读了会出错的改动上加一，加可选字段不用。
const cantaBoxVersion = 1

// cantaBoxProtocols 是 Clash 的节点表加上超集新增的两种。
var cantaBoxProtocols = func() map[inbound.Protocol]func(share.Node, *clashProxy) {
	m := maps.Clone(clashProtocols)
	m[inbound.Naive] = cantaBoxNaive
	m[inbound.Snell] = cantaBoxSnell
	return m
}()

// Unsupported 只剩 mihomo 自己的限制（不带 TLS 的 Trojan）：新增的两种不经过 mihomo 的协议表。
// Surge 定制的 Snell 只给 Surge/Clash 订阅，不放进超集。
func (cantaBox) Unsupported(n share.Node) string {
	if n.Inbound.Protocol == inbound.Naive {
		return ""
	}
	if n.Inbound.Protocol == inbound.Snell {
		if n.Inbound.Options.Surge {
			return "snell in Surge mode is only for Surge and Clash subscriptions"
		}
		return ""
	}
	return clash{}.Unsupported(n)
}

func (cantaBox) Render(p Profile) ([]byte, error) {
	return renderClash(p, cantaBoxProtocols, cantaBoxVersion)
}

// Naive 靠用户名 + 密码登录，用户名是用户的名称（同 naiveOutbound）。quic 与 udp-over-tcp 不写，用格式的缺省（都关），
// 与 sing-box 订阅一致：QUIC 是替换 HTTP/2 而不是优先尝试，UDP 被封的网络里会直接连不上。
func cantaBoxNaive(n share.Node, px *clashProxy) {
	px.Username, px.Password = n.Account.Name, n.Account.Password
	clashTLS(n, px)
}

// Snell 沿用 mihomo 的字段，version 写服务端的版本：版本 5 由客户端转给 sing-box（出站写 4，见 snellOutbound），
// 版本 6 留给 mihomo，它在这个版本上认 userkey。混淆只在版本 5 上有、整形只在版本 6 上有，缺省值不写。
func cantaBoxSnell(n share.Node, px *clashProxy) {
	o := n.Inbound.Options
	px.PSK, px.Userkey, px.Version = o.PSK, n.Account.Password, o.SnellVersion
	if o.ObfsMode == "http" {
		px.ObfsOpts = &clashObfs{Mode: "http"}
	}
	if o.Shaping != "" && o.Shaping != "default" {
		px.Mode = o.Shaping
	}
}
