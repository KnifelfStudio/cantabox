package subscription

import (
	"encoding/json"

	"github.com/KnifelfStudio/cantabox/internal/share"
)

// ProbeTag 是连通测试配置里节点出站的 tag。
const ProbeTag = "node"

// ProbeConfig 是只含节点 n 这一个出站的客户端配置，给连通测试（`sing-box tools fetch`）用：
// 出站与订阅同一套生成，测的就是客户端拿到的东西；Surge 定制的 Snell 不走 sing-box 订阅，这里单独换成单用户出站测服务端。
func ProbeConfig(n share.Node) ([]byte, error) {
	// 端口跳跃的转发规则在 nft 的 prerouting，本机发出的包不经过它，只能测监听端口。
	n.Inbound.Options.PortRange = ""
	// Surge 定制的 Snell 只进 Surge/Clash 订阅，订阅渲染不走这里；体检仍用 sing-box 的单用户出站测服务端：
	// 服务端只认 psk（唯一绑定用户的密码），客户端不带 userkey。不改 snellOutbound，订阅边界不被打乱。
	surgeSnell := n.Inbound.SurgeSnell()
	if surgeSnell {
		n.Inbound.Options.PSK = n.Account.Password
		n.Account.Password = ""
	}
	o, err := singBoxOutbound(n, ProbeTag)
	if err != nil {
		return nil, err
	}
	if surgeSnell {
		delete(o, "userkey")
	}
	return json.Marshal(map[string]any{
		"log":       map[string]any{"level": "error"},
		"dns":       map[string]any{"servers": []any{map[string]any{"type": "local", "tag": "local"}}},
		"outbounds": []any{o},
		"route":     map[string]any{"default_domain_resolver": "local"},
	})
}
