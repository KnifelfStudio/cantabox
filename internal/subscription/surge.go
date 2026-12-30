package subscription

import (
	"fmt"
	"net/netip"
	"slices"
	"strconv"
	"strings"
	"unicode"

	"github.com/KnifelfStudio/cantabox/internal/inbound"
	"github.com/KnifelfStudio/cantabox/internal/rules"
	"github.com/KnifelfStudio/cantabox/internal/share"
)

// surge 渲染 Surge 的托管配置：以 #!MANAGED-CONFIG 开头的 INI 文本，Surge 会按这个地址定时更新。
// 字段名以 Surge 官方手册（manual.nssurge.com 的 policies 与 profile/format）为准：
// 七种协议里 Surge 没有 Naive；Snell 只在「Surge 定制」单用户模式下可用（多用户的 userkey 它没有字段）；
// VMess/Trojan 不支持 gRPC 传输，Trojan 不能没有 TLS；VLESS 的 gRPC 必须带 TLS 或 Reality。
// 这些由 Unsupported 报告、Service 跳过。策略组与 Clash 订阅同构：PROXY（选择组）、AUTO（测速）与 FALLBACK（故障转移）。
type surge struct{}

func (surge) ContentType() string { return "text/plain; charset=utf-8" }

func (surge) RuleSetFormat() rules.Format { return rules.List }

// surgeReserved 是配置里固定的名字：策略组与 Surge 内置策略。节点名要避开它们。
var surgeReserved = []string{
	clashSelect, clashAuto, clashFallback,
	"DIRECT", "REJECT", "REJECT-TINYGIF", "REJECT-DROP", "REJECT-NO-DROP",
	"CELLULAR", "CELLULAR-ONLY", "HYBRID", "NO-HYBRID",
}

// surgeProtocols 一种协议一条：type 关键字与协议专属参数；与 clashProtocols、singBoxProtocols 并列。
var surgeProtocols = map[inbound.Protocol]func(share.Node, *surgeProxy){
	inbound.VLESS:     surgeVLESS,
	inbound.VMess:     surgeVMess,
	inbound.Trojan:    surgeTrojan,
	inbound.Hysteria2: surgeHysteria2,
	inbound.TUIC:      surgeTUIC,
	inbound.AnyTLS:    surgeAnyTLS,
	inbound.Snell:     surgeSnell,
}

func (surge) Unsupported(n share.Node) string {
	in := n.Inbound
	if _, ok := surgeProtocols[in.Protocol]; !ok {
		return fmt.Sprintf("Surge has no %s proxy type", in.Protocol)
	}
	switch in.Protocol {
	case inbound.Snell:
		if !in.Options.Surge {
			return snellNoUserkey
		}
	case inbound.VMess, inbound.Trojan:
		if in.Transport.Type == inbound.TransportGRPC {
			return fmt.Sprintf("Surge has no %s over gRPC", in.Protocol)
		}
		if in.Protocol == inbound.Trojan && in.TLS.Mode == inbound.TLSNone {
			return "Surge always uses TLS for trojan"
		}
	case inbound.VLESS:
		if in.Transport.Type == inbound.TransportGRPC && in.TLS.Mode == inbound.TLSNone {
			return "Surge needs TLS or REALITY for vless over gRPC"
		}
	}
	return ""
}

// surgeProxy 是一条 [Proxy] 声明的参数部分。
type surgeProxy struct {
	Type   string
	Params []string
}

func (p *surgeProxy) add(k, v string) { p.Params = append(p.Params, surgeKV(k, v)) }

// surgeKV 写一个 key=value 参数。Surge 用逗号分隔参数，值里有逗号、注释符、引号或反斜杠时按手册用双引号包起来并转义。
// 分号不用引号：手册规定行内注释前至少有一个空格，port-hopping=20000-30000;40000-40100 是官方写法。
func surgeKV(k, v string) string {
	if v == "" || strings.ContainsAny(v, ",#\"\\\n\r\t") || strings.HasPrefix(v, " ") || strings.HasSuffix(v, " ") {
		v = `"` + strings.NewReplacer(`\`, `\\`, `"`, `\"`).Replace(v) + `"`
	}
	return k + "=" + v
}

func (surge) Render(p Profile) ([]byte, error) {
	tags := surgeTags(p.Nodes)
	var b strings.Builder
	if p.URL != "" {
		fmt.Fprintf(&b, "#!MANAGED-CONFIG %s interval=%d\n", p.URL, updateIntervalHours*3600)
	}
	b.WriteString("\n[General]\n")
	b.WriteString("dns-server = 223.5.5.5, 119.29.29.29\n")
	b.WriteString("proxy-test-url = " + clashTest + "\n")

	b.WriteString("\n[Proxy]\n")
	for i, n := range p.Nodes {
		line, err := surgeNode(n, tags[i])
		if err != nil {
			return nil, err
		}
		b.WriteString(line)
		b.WriteByte('\n')
	}

	b.WriteString("\n[Proxy Group]\n")
	if len(tags) == 0 {
		// 没有节点时仍给一份能导入、能更新的配置，但拒绝所有连接，而不是悄悄直连（理由同 sing-box 格式）。
		b.WriteString(clashSelect + " = select, REJECT\n")
	} else {
		fmt.Fprintf(&b, "%s = select, %s, %s, %s\n", clashSelect, clashAuto, clashFallback, strings.Join(tags, ", "))
		fmt.Fprintf(&b, "%s = url-test, %s, interval=300\n", clashAuto, strings.Join(tags, ", "))
		fmt.Fprintf(&b, "%s = fallback, %s\n", clashFallback, strings.Join(tags, ", "))
	}

	b.WriteString("\n[Rule]\n")
	if len(tags) == 0 {
		b.WriteString("FINAL,REJECT\n")
	} else {
		for _, line := range surgeRules(p.Custom, p.Table, p.RuleSets) {
			b.WriteString(line)
			b.WriteByte('\n')
		}
	}
	return []byte(b.String()), nil
}

func surgeNode(n share.Node, tag string) (string, error) {
	fill, ok := surgeProtocols[n.Inbound.Protocol]
	if !ok {
		return "", fmt.Errorf("no surge proxy for protocol %q", n.Inbound.Protocol)
	}
	px := surgeProxy{Type: string(n.Inbound.Protocol)}
	fill(n, &px)
	parts := append([]string{px.Type, n.Host, strconv.Itoa(n.Inbound.Port)}, px.Params...)
	return tag + " = " + strings.Join(parts, ", "), nil
}

// surgeTLS 写 TLS 相关参数。tlsFlag 为真时证书模式写 tls=true（VLESS/VMess 需要；Trojan 等协议本来就 TLS，不写）。
func surgeTLS(n share.Node, px *surgeProxy, tlsFlag bool) {
	t := n.Inbound.TLS
	switch t.Mode {
	case inbound.TLSReality:
		if sni := n.ServerName(); sni != "" {
			px.add("sni", sni)
		}
		if r := t.Reality; r != nil {
			px.add("reality-public-key", r.PublicKey)
			if r.ShortID != "" {
				px.add("reality-short-id", r.ShortID)
			}
		}
	case inbound.TLSCert:
		if tlsFlag {
			px.add("tls", "true")
		}
		if sni := n.ServerName(); sni != "" {
			px.add("sni", sni)
		}
		if alpn := n.Inbound.ALPN(); alpn != nil {
			px.add("alpn", strings.Join(alpn, ","))
		}
	}
}

// surgeTransport 写传输层参数；参数与服务端（core 的 renderTransport）必须一致。
func surgeTransport(t inbound.Transport, px *surgeProxy) {
	switch t.Type {
	case inbound.TransportWS:
		px.add("ws", "true")
		if t.Path != "" {
			px.add("ws-path", t.Path)
		}
		if t.Host != "" {
			px.add("ws-headers", "Host:"+t.Host)
		}
	case inbound.TransportHTTPUpgrade:
		px.add("ws", "true")
		px.add("ws-http-upgrade", "true")
		if t.Path != "" {
			px.add("ws-path", t.Path)
		}
		if t.Host != "" {
			px.add("ws-headers", "Host:"+t.Host)
		}
	case inbound.TransportGRPC:
		px.add("grpc", "true")
		px.add("grpc-service-name", t.ServiceName)
	}
}

func surgeVLESS(n share.Node, px *surgeProxy) {
	px.Type = "vless"
	px.add("username", n.Account.UUID)
	if flow := n.Inbound.VisionFlow(); flow != "" {
		px.add("flow", flow)
	}
	surgeTLS(n, px, true)
	surgeTransport(n.Inbound.Transport, px)
}

// VMess 的加密用 Surge 缺省的 aes-128-gcm（服务端接受 auto）；sing-box 只支持 AEAD 握手，写明 vmess-aead=true。
func surgeVMess(n share.Node, px *surgeProxy) {
	px.Type = "vmess"
	px.add("username", n.Account.UUID)
	px.add("vmess-aead", "true")
	surgeTLS(n, px, true)
	surgeTransport(n.Inbound.Transport, px)
}

func surgeTrojan(n share.Node, px *surgeProxy) {
	px.Type = "trojan"
	px.add("password", n.Account.Password)
	surgeTLS(n, px, false)
	surgeTransport(n.Inbound.Transport, px)
}

func surgeHysteria2(n share.Node, px *surgeProxy) {
	px.Type = "hysteria2"
	px.add("password", n.Account.Password)
	surgeTLS(n, px, false)
	o := n.Inbound.Options
	if o.ObfsPassword != "" {
		px.add("salamander-password", o.ObfsPassword)
	}
	if o.PortRange != "" {
		px.add("port-hopping", strings.ReplaceAll(o.PortRange, ",", ";"))
	}
}

// TUIC v5 的关键字是 tuic-v5；ALPN 由 surgeTLS 按 Inbound.ALPN 写成 h3（服务端要求两端一致）。
func surgeTUIC(n share.Node, px *surgeProxy) {
	px.Type = "tuic-v5"
	px.add("uuid", n.Account.UUID)
	px.add("password", n.Account.Password)
	surgeTLS(n, px, false)
}

func surgeAnyTLS(n share.Node, px *surgeProxy) {
	px.Type = "anytls"
	px.add("password", n.Account.Password)
	surgeTLS(n, px, false)
}

// Snell 只在 Surge 定制单用户模式下出现：psk 就是固定用户的密码（n.Account.Password），没有 userkey。
func surgeSnell(n share.Node, px *surgeProxy) {
	px.Type = "snell"
	o := n.Inbound.Options
	px.add("psk", n.Account.Password)
	px.add("version", strconv.Itoa(o.SnellVersion))
	if o.ObfsMode == "http" {
		px.add("obfs", "http")
	}
	if o.Shaping != "" && o.Shaping != "default" {
		px.add("mode", o.Shaping)
	}
}

// surgeRules 把自定义规则与分流表写成 [Rule] 行：Surge 的规则类型与 Clash 大体相同，差异在这里转换：
//   - 兜底是 FINAL 而不是 MATCH；
//   - GEOIP 只认 ISO 国家码，局域网（LAN）用内置的 LAN 规则集；
//   - 源地址规则叫 SRC-IP，目标端口叫 DEST-PORT，IP-CIDR6 按地址族区分；
//   - 没有 GEOSITE，略过；规则集地址指向面板缓存的 .list。
func surgeRules(custom, table []rules.Entry, sets map[rules.Set]string) []string {
	var lines []string
	for _, e := range slices.Concat(custom, table) {
		target := surgeTarget(e.Target)
		switch e.Type {
		case "RULE-SET":
			url := sets[rules.Set{Kind: rules.Loyalsoldier, Name: e.Value}]
			if url == "" {
				continue
			}
			lines = append(lines, surgeRule("RULE-SET", url, target, e.NoResolve))
		case "MATCH":
			lines = append(lines, "FINAL,"+target)
		case "GEOIP":
			if strings.EqualFold(e.Value, "lan") {
				lines = append(lines, surgeRule("RULE-SET", "LAN", target, e.NoResolve))
				continue
			}
			lines = append(lines, surgeRule("GEOIP", e.Value, target, e.NoResolve))
		case "GEOSITE":
			continue
		case "SRC-IP-CIDR":
			lines = append(lines, surgeRule("SRC-IP", e.Value, target, false))
		case "DST-PORT":
			lines = append(lines, surgeRule("DEST-PORT", e.Value, target, false))
		case "IP-CIDR", "IP-CIDR6":
			kind := "IP-CIDR"
			if p, err := netip.ParsePrefix(e.Value); err == nil && p.Addr().Is6() {
				kind = "IP-CIDR6"
			}
			lines = append(lines, surgeRule(kind, e.Value, target, e.NoResolve))
		case "DOMAIN", "DOMAIN-SUFFIX", "DOMAIN-KEYWORD", "PROCESS-NAME":
			lines = append(lines, surgeRule(e.Type, e.Value, target, false))
		default:
			continue
		}
	}
	return lines
}

func surgeRule(typ, value, target string, noResolve bool) string {
	line := typ + "," + value + "," + target
	if noResolve {
		line += ",no-resolve"
	}
	return line
}

func surgeTarget(t rules.Target) string {
	switch t {
	case rules.Direct:
		return "DIRECT"
	case rules.Reject:
		return "REJECT"
	}
	return clashSelect
}

// surgeTags 给节点起在 Surge 配置里安全且不重复的名字：名字里的逗号、等号、注释符、引号与控制字符会让行解析错位，
// 换成下划线；与内置策略或策略组重名的加序号。
func surgeTags(nodes []share.Node) []string {
	taken := make(map[string]bool, len(nodes)+len(surgeReserved))
	for _, r := range surgeReserved {
		taken[r] = true
	}
	tags := make([]string, len(nodes))
	for i, n := range nodes {
		base := surgeSafeName(n.Inbound.Name)
		tag := base
		for k := 2; taken[tag]; k++ {
			tag = fmt.Sprintf("%s (%d)", base, k)
		}
		taken[tag] = true
		tags[i] = tag
	}
	return tags
}

func surgeSafeName(s string) string {
	s = strings.TrimSpace(s)
	var b strings.Builder
	for _, r := range s {
		switch {
		case r == ',' || r == '=' || r == '#' || r == ';' || r == '"' || r == '\\' || unicode.IsControl(r):
			b.WriteRune('_')
		default:
			b.WriteRune(r)
		}
	}
	if b.Len() == 0 {
		return "node"
	}
	return b.String()
}
