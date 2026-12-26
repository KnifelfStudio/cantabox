package core

import (
	"context"
	"fmt"
	"slices"
	"strconv"
	"strings"

	"github.com/KnifelfStudio/cantabox/internal/route"
	"github.com/KnifelfStudio/cantabox/internal/rules"
	"github.com/KnifelfStudio/cantabox/internal/store"
)

// routeSection 是 sing-box 配置的 route 一节。
type routeSection struct {
	Rules   []any  `json:"rules,omitempty"`
	RuleSet []any  `json:"rule_set,omitempty"`
	Final   string `json:"final"`
	// DefaultDomainResolver 在有 dns 一节时写成内置的 local（见 buildRoute）。
	DefaultDomainResolver string `json:"default_domain_resolver,omitempty"`
}

// ruleMatchers 把每个匹配条件写成 sing-box 默认规则里的字段，一条件一条（与 route 的路由规则、DNS 规则两张条件表对齐，有测试盯着）。
// 写法对照 sing-box 1.14 的 option.RawDefaultRule 与 RawDefaultDNSRule（共有的字段写法相同）；geosite 与 geoip 都写进 rule_set
// （1.12 起没有内置的 geo 数据库）。
var ruleMatchers = map[string]func(m route.Match, users map[int64]string, out map[string]any){
	"domain": func(m route.Match, _ map[int64]string, out map[string]any) { setList(out, "domain", m.Domain) },
	"domain_suffix": func(m route.Match, _ map[int64]string, out map[string]any) {
		setList(out, "domain_suffix", m.DomainSuffix)
	},
	"domain_keyword": func(m route.Match, _ map[int64]string, out map[string]any) {
		setList(out, "domain_keyword", m.DomainKeyword)
	},
	"geosite": func(m route.Match, _ map[int64]string, out map[string]any) {
		addRuleSets(out, rules.Loyalsoldier, m.GeoSite)
	},
	"ip_cidr": func(m route.Match, _ map[int64]string, out map[string]any) { setList(out, "ip_cidr", m.IPCIDR) },
	"geoip":   func(m route.Match, _ map[int64]string, out map[string]any) { addRuleSets(out, rules.GeoIP, m.GeoIP) },
	"port":    renderPorts,
	"source_ip_cidr": func(m route.Match, _ map[int64]string, out map[string]any) {
		setList(out, "source_ip_cidr", m.SourceIPCIDR)
	},
	"inbound": func(m route.Match, _ map[int64]string, out map[string]any) {
		var tags []string
		for _, id := range m.Inbound {
			// 停用（或因证书不可用被略去）的入站不在配置里：实测 sing-box 不核对 inbound 引用的标签，这样的值只是永远不命中。
			tags = append(tags, inboundTag(id))
		}
		setList(out, "inbound", tags)
	},
	"users": func(m route.Match, users map[int64]string, out map[string]any) {
		var names []string
		for _, id := range m.Users {
			// 入站认证出的用户名就是配置里的用户名（即用户的名称），七种协议都会交给路由（5.5 核实）。停用、被暂停的用户不在入站里，
			// 这样的值只是永远不命中（auth_user 只是按名字查表，实测 sing-box 不核对它是否存在）；不能因此把值去掉，
			// 去掉最后一个会让规则对所有人生效。被规则引用的用户删不掉（user.Service.Delete 查引用），所以总能查到名称。
			names = append(names, users[id])
		}
		setList(out, "auth_user", names)
	},
	"protocol":   func(m route.Match, _ map[int64]string, out map[string]any) { setList(out, "protocol", m.Protocol) },
	"query_type": func(m route.Match, _ map[int64]string, out map[string]any) { setList(out, "query_type", m.QueryType) },
}

func setList(out map[string]any, key string, v []string) {
	if len(v) > 0 {
		out[key] = v
	}
}

func addRuleSets(out map[string]any, kind rules.Match, names []string) {
	for _, n := range names {
		tags, _ := out["rule_set"].([]string)
		out["rule_set"] = append(tags, rules.Set{Kind: kind, Name: n}.Tag())
	}
}

// renderPorts 把面板的 443 / 1000-2000 分成 sing-box 的 port（数字）与 port_range（"1000:2000"）；两者在同一组里，是"或"。
func renderPorts(m route.Match, _ map[int64]string, out map[string]any) {
	var ports []int
	var ranges []string
	for _, p := range m.Port {
		if lo, hi, ok := strings.Cut(p, "-"); ok {
			ranges = append(ranges, lo+":"+hi)
		} else if n, err := strconv.Atoi(p); err == nil {
			ports = append(ports, n)
		}
	}
	if len(ports) > 0 {
		out["port"] = ports
	}
	setList(out, "port_range", ranges)
}

// buildRoute 生成 route 一节。规则严格按面板里的顺序，停用的不输出；引用的规则集还没下载到的规则整条不输出（警告一次），
// 而不是让整份配置失败：sing-box 找不到 local 规则集的文件就拒绝启动（实测 1.14.4 的 check 同样报错），
// 一条规则不该拖垮全部入站。也不把它的其他条件单独留下：那会让规则比写的范围更窄，拒绝的规则就漏掉了一部分流量。
// 规则集下载到之后由 rules.Updater 通知 app 重新 Apply，规则随之上线；之后内容的更新由 sing-box 自己监视文件重新加载。
//
// 没有输出任何规则、兜底是内置的 direct、没有 dns 一节、也没开"禁止访问内网与本机"时返回 nil：配置里没有 route 一节，与 5.2 之前逐字节相同。
//
// 几条动作由这里按需插入，用户不用写：
//   - sniff：有规则按域名类条件或协议匹配、或要接管客户端的 DNS 时放在最前面。按协议匹配只能靠嗅探；客户端以 IP 为目标时
//     域名也只能从 TLS/HTTP 里嗅探出来。sing-box 的 sniff 动作只补充匹配用的域名与协议，不改写连接的目标
//     （没有 override_destination），所以不改变连接本身；代价是每条新连接要读到第一个数据包（至多 300 毫秒），
//     只按 IP、端口、入站匹配时不需要，也就不加。
//   - hijack-dns（DNS 设置里开了接管）：紧跟 sniff，嗅探出是 DNS 的连接交给 dns 一节回答，而不是转发给客户端指定的服务器。
//   - resolve：有 DNS 规则时（plan.resolve）放在最前面，否则放在第一条按目标 IP 段或 geoip 匹配的规则前面；只放一条。
//     客户端多半以域名为目标，sing-box 不会为了匹配 IP 规则自动解析，不解析的话这些规则几乎从不命中；
//     放在第一条 IP 规则前，排在它前面的域名规则命中的连接不必等解析。有 DNS 规则时放在最前面，是因为出站自己解析目标时
//     查的是 domain_resolver（或 default_domain_resolver）指定的那一个服务器、不经过 DNS 规则（1.14.4 源码：带 Transport 的
//     Lookup 直接查它），只有 resolve 动作经 DNS 规则与兜底。resolve 只给匹配与拨号用的地址、保留域名供后面的域名规则匹配，
//     但之后的出站拨的是解析出的 IP：直连如此，socks 等代理出站同样收到 IP 而不是域名（1.14.4 的 route/conn.go），
//     解析失败的连接会被拒绝（sing-box 的行为）。
//
// 设置里开了"禁止访问内网与本机"时，最后（用户的规则之后、兜底之前）再加一条拒绝：代理用户本来能经兜底的直连
// 访问服务器自己的 127.0.0.1 与内网（数据库、核心的统计接口、云主机的元数据）。排在用户的规则之后，是为了能写规则开例外；
// 代价是用户自己写的宽泛的直连规则也先命中、绕过它。用内置的 ip_is_private 而不是 geoip 规则集：规则集没下载到的规则会被略去，
// 防护不能这样失效；它不含 100.64.0.0/10（CGNAT，Tailscale 与部分云的内部服务在用），所以另外写上。
// 兜底从本机出去时先 resolve，否则解析到内网的域名（localhost、把自己的域名指向 127.0.0.1）能绕过它；兜底只经代理出去时不解析：
// 域名由上游解析，到不了本机，提前解析反而让上游只收到 IP（Tor 还会把要访问的域名泄露给本机的 DNS）。
// UDP 只在会话的第一个包匹配规则（sing-box 的行为），之后发往别处的包拦不住。
//
// 有 dns 一节时 default_domain_resolver 写成内置的 local（sing-box 1.14 在有两个以上 DNS 服务器时缺了它拒绝启动）：
// 它解析出站自己的服务器地址（如 socks 上游写的域名）。不用兜底服务器，是因为兜底经 detour 走某个出站时，
// 那个出站要靠兜底才能解析自己的地址、兜底又要靠它才能连上；local 没有 detour，不会成环。
// 客户端连接的目标：有 DNS 规则时由 resolve 经规则与兜底解析；没有时由直连出站的 domain_resolver（兜底服务器，见 buildOutbounds）
// 解析，代理出站照旧把域名交给上游。
func (b Builder) buildRoute(ctx context.Context, q store.Querier, dns dnsPlan, outbounds []route.Outbound) (*routeSection, error) {
	rs := store.NewRouteRules(q)
	all, err := rs.List(ctx)
	if err != nil {
		return nil, err
	}
	final, err := rs.Final(ctx)
	if err != nil {
		return nil, err
	}
	blockPrivate, err := rs.BlockPrivate(ctx)
	if err != nil {
		return nil, err
	}
	results := map[int64]skipResult{}
	var emitted []route.Rule
	for i, r := range all {
		if !r.Enabled {
			continue
		}
		problem := b.missingRuleSet(r.Sets())
		results[r.ID] = skipResult{name: r.Label(i), err: problem}
		if problem == nil {
			emitted = append(emitted, r)
		}
	}
	b.ruleSkips.report(results)
	if len(emitted) == 0 && final == route.BuiltinDirect && !dns.on && !blockPrivate {
		return nil, nil
	}
	sec := &routeSection{Final: final}
	if dns.on {
		sec.DefaultDomainResolver = route.BuiltinLocal
	}
	if dns.hijack || slices.ContainsFunc(emitted, needsSniff) {
		sec.Rules = append(sec.Rules, map[string]any{"action": "sniff"})
	}
	if dns.hijack {
		sec.Rules = append(sec.Rules, map[string]any{"protocol": []string{"dns"}, "action": "hijack-dns"})
	}
	resolved := dns.resolve
	if resolved {
		sec.Rules = append(sec.Rules, map[string]any{"action": "resolve"})
	}
	users, err := store.NewUsers(q).Names(ctx)
	if err != nil {
		return nil, err
	}
	var sets []rules.Set
	for _, r := range emitted {
		if !resolved && needsResolve(r) {
			sec.Rules = append(sec.Rules, map[string]any{"action": "resolve"})
			resolved = true
		}
		sec.Rules = append(sec.Rules, renderRule(r, users))
		for _, s := range r.Sets() {
			if !slices.Contains(sets, s) {
				sets = append(sets, s)
			}
		}
	}
	if blockPrivate {
		if !resolved && exitsLocally(final, outbounds) {
			sec.Rules = append(sec.Rules, map[string]any{"action": "resolve"})
		}
		sec.Rules = append(sec.Rules, map[string]any{"ip_is_private": true, "ip_cidr": []string{"100.64.0.0/10"}, "action": "reject"})
	}
	for _, s := range dns.sets {
		if !slices.Contains(sets, s) {
			sets = append(sets, s)
		}
	}
	for _, s := range sets {
		sec.RuleSet = append(sec.RuleSet, map[string]any{"type": "local", "tag": s.Tag(), "format": "binary", "path": b.ruleSets.Path(s, rules.SRS)})
	}
	return sec, nil
}

// exitsLocally 判断交给 tag 的连接会不会直接从本机出去：内置的 direct、直连出站，或成员里有它们的分组（成员由核心或测速选，
// 所以有一个就算）。出站之间没有环（route 在写入时检查）。
func exitsLocally(tag string, all []route.Outbound) bool {
	if tag == route.BuiltinDirect {
		return true
	}
	i := slices.IndexFunc(all, func(o route.Outbound) bool { return o.Tag == tag })
	return i >= 0 && (all[i].Type == route.Direct ||
		slices.ContainsFunc(all[i].Options.Members, func(m string) bool { return exitsLocally(m, all) }))
}

// missingRuleSet 说明规则为什么还不能进配置（引用的规则集没下载到）；能进时返回 nil。
func (b Builder) missingRuleSet(sets []rules.Set) error {
	for _, s := range sets {
		if b.ruleSets.Dir == "" || !b.ruleSets.Has(s, rules.SRS) {
			return fmt.Errorf("rule set %s has not been downloaded yet", s.Tag())
		}
	}
	return nil
}

func needsSniff(r route.Rule) bool {
	m := r.Match
	return len(m.Domain)+len(m.DomainSuffix)+len(m.DomainKeyword)+len(m.GeoSite)+len(m.Protocol) > 0
}

func needsResolve(r route.Rule) bool { return len(r.Match.IPCIDR)+len(r.Match.GeoIP) > 0 }

// renderRule 按条件的固定顺序写字段（rule_set 里 geosite 在 geoip 之前），再加上动作。
// users 是用户 id → 名称（用户条件要写成 sing-box 里的用户名）。
func renderRule(r route.Rule, users map[int64]string) map[string]any {
	out := map[string]any{}
	for _, id := range route.ConditionIDs() {
		ruleMatchers[id](r.Match, users, out)
	}
	if r.Action == route.ActionReject {
		out["action"] = "reject"
	} else {
		out["action"], out["outbound"] = "route", r.Outbound
	}
	return out
}
