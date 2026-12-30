package subscription

import (
	"reflect"
	"strings"
	"testing"

	"github.com/KnifelfStudio/cantabox/internal/inbound"
	"github.com/KnifelfStudio/cantabox/internal/rules"
	"github.com/KnifelfStudio/cantabox/internal/share"
)

func surgeRenderer(t *testing.T) Renderer {
	t.Helper()
	r := renderers["surge"]
	if r == nil {
		t.Fatal("no renderer for the surge format")
	}
	return r
}

// proxyLines 返回 [Proxy] 段的各行。
func proxyLines(t *testing.T, body []byte) []string {
	t.Helper()
	_, rest, ok := strings.Cut(string(body), "\n[Proxy]\n")
	if !ok {
		t.Fatalf("no [Proxy] section in:\n%s", body)
	}
	section, _, _ := strings.Cut(rest, "\n[")
	var lines []string
	for _, line := range strings.Split(section, "\n") {
		if line != "" {
			lines = append(lines, line)
		}
	}
	return lines
}

// ruleLines 返回 [Rule] 段的各行。
func ruleLines(t *testing.T, body []byte) []string {
	t.Helper()
	_, rest, ok := strings.Cut(string(body), "\n[Rule]\n")
	if !ok {
		t.Fatalf("no [Rule] section in:\n%s", body)
	}
	var lines []string
	for _, line := range strings.Split(rest, "\n") {
		if line != "" {
			lines = append(lines, line)
		}
	}
	return lines
}

func TestSurgeProxies(t *testing.T) {
	tcp := inbound.Transport{Type: inbound.TransportTCP}
	surgeSnell := func(o inbound.Options) share.Node {
		o.Surge = true
		return testNode(inbound.Inbound{Name: "s", Protocol: inbound.Snell, Options: o}, "node.example.com")
	}
	tests := []struct {
		name string
		node share.Node
		want string
	}{
		{
			"vless reality over tcp: vision flow and reality parameters",
			testNode(inbound.Inbound{Name: "r", Protocol: inbound.VLESS, TLS: testReality, Transport: tcp}, "node.example.com"),
			`r = vless, node.example.com, 24001, username=uuid-7, flow=xtls-rprx-vision, sni=www.microsoft.com, reality-public-key=PUB-KEY, reality-short-id=abcd1234`,
		},
		{
			"vless reality over grpc has no flow",
			testNode(inbound.Inbound{Name: "rg", Protocol: inbound.VLESS, TLS: testReality, Transport: inbound.Transport{Type: inbound.TransportGRPC, ServiceName: "svc"}}, "node.example.com"),
			`rg = vless, node.example.com, 24001, username=uuid-7, sni=www.microsoft.com, reality-public-key=PUB-KEY, reality-short-id=abcd1234, grpc=true, grpc-service-name=svc`,
		},
		{
			"vless tls over websocket with a host header",
			testNode(inbound.Inbound{Name: "w", Protocol: inbound.VLESS, TLS: testCert, Transport: inbound.Transport{Type: inbound.TransportWS, Path: "/ray", Host: "cdn.example.com"}}, "node.example.com"),
			`w = vless, node.example.com, 24001, username=uuid-7, tls=true, sni=node.example.com, ws=true, ws-path=/ray, ws-headers=Host:cdn.example.com`,
		},
		{
			"vless tls over httpupgrade",
			testNode(inbound.Inbound{Name: "hu", Protocol: inbound.VLESS, TLS: testCert, Transport: inbound.Transport{Type: inbound.TransportHTTPUpgrade, Path: "/up", Host: "cdn.example.com"}}, "node.example.com"),
			`hu = vless, node.example.com, 24001, username=uuid-7, tls=true, sni=node.example.com, ws=true, ws-http-upgrade=true, ws-path=/up, ws-headers=Host:cdn.example.com`,
		},
		{
			"vless without tls has neither tls nor flow",
			testNode(inbound.Inbound{Name: "plain", Protocol: inbound.VLESS, TLS: inbound.TLS{Mode: inbound.TLSNone}, Transport: tcp}, "203.0.113.9"),
			`plain = vless, 203.0.113.9, 24001, username=uuid-7`,
		},
		{
			"vmess tls over tcp",
			testNode(inbound.Inbound{Name: "vm", Protocol: inbound.VMess, TLS: testCert, Transport: tcp}, "node.example.com"),
			`vm = vmess, node.example.com, 24001, username=uuid-7, vmess-aead=true, tls=true, sni=node.example.com`,
		},
		{
			"vmess over plain websocket",
			testNode(inbound.Inbound{Name: "vw", Protocol: inbound.VMess, TLS: inbound.TLS{Mode: inbound.TLSNone}, Transport: inbound.Transport{Type: inbound.TransportWS, Path: "/ws"}}, "node.example.com"),
			`vw = vmess, node.example.com, 24001, username=uuid-7, vmess-aead=true, ws=true, ws-path=/ws`,
		},
		{
			"trojan tls over tcp",
			testNode(inbound.Inbound{Name: "t", Protocol: inbound.Trojan, TLS: testCert, Transport: tcp}, "node.example.com"),
			`t = trojan, node.example.com, 24001, password=pw-7, sni=node.example.com`,
		},
		{
			"trojan tls over websocket",
			testNode(inbound.Inbound{Name: "tw", Protocol: inbound.Trojan, TLS: testCert, Transport: inbound.Transport{Type: inbound.TransportWS, Path: "/t"}}, "node.example.com"),
			`tw = trojan, node.example.com, 24001, password=pw-7, sni=node.example.com, ws=true, ws-path=/t`,
		},
		{
			"trojan on an IP node has no sni",
			testNode(inbound.Inbound{Name: "ti", Protocol: inbound.Trojan, TLS: testCert, Transport: tcp}, "203.0.113.5"),
			`ti = trojan, 203.0.113.5, 24001, password=pw-7`,
		},
		{
			"hysteria2 with obfs and port hopping",
			testNode(inbound.Inbound{Name: "h", Protocol: inbound.Hysteria2, TLS: testCert, Options: inbound.Options{ObfsPassword: "obfs-pw", PortRange: "20000-30000,40000-40100"}}, "node.example.com"),
			`h = hysteria2, node.example.com, 24001, password=pw-7, sni=node.example.com, salamander-password=obfs-pw, port-hopping=20000-30000;40000-40100`,
		},
		{
			"hysteria2 without obfs",
			testNode(inbound.Inbound{Name: "h0", Protocol: inbound.Hysteria2, TLS: testCert}, "node.example.com"),
			`h0 = hysteria2, node.example.com, 24001, password=pw-7, sni=node.example.com`,
		},
		{
			"tuic v5",
			testNode(inbound.Inbound{Name: "tu", Protocol: inbound.TUIC, TLS: testCert, Options: inbound.Options{CongestionControl: "cubic", ZeroRTT: true}}, "node.example.com"),
			`tu = tuic-v5, node.example.com, 24001, uuid=uuid-7, password=pw-7, sni=node.example.com, alpn=h3`,
		},
		{
			"anytls",
			testNode(inbound.Inbound{Name: "a", Protocol: inbound.AnyTLS, TLS: testCert}, "node.example.com"),
			`a = anytls, node.example.com, 24001, password=pw-7, sni=node.example.com`,
		},
		{
			"surge-mode snell v5 http obfs uses the user's password as psk",
			surgeSnell(inbound.Options{SnellVersion: 5, ObfsMode: "http"}),
			`s = snell, node.example.com, 24001, psk=pw-7, version=5, obfs=http`,
		},
		{
			"surge-mode snell v6 keeps a non-default shaping mode",
			surgeSnell(inbound.Options{SnellVersion: 6, Shaping: "unshaped"}),
			`s = snell, node.example.com, 24001, psk=pw-7, version=6, mode=unshaped`,
		},
	}
	for _, tt := range tests {
		t.Run(tt.name, func(t *testing.T) {
			r := surgeRenderer(t)
			if reason := r.Unsupported(tt.node); reason != "" {
				t.Fatalf("unsupported: %s", reason)
			}
			body, err := r.Render(Profile{Nodes: []share.Node{tt.node}})
			if err != nil {
				t.Fatal(err)
			}
			if got := proxyLines(t, body); !reflect.DeepEqual(got, []string{tt.want}) {
				t.Errorf("proxy = %q\nwant %q", got, tt.want)
			}
		})
	}
}

// ws-path 里可以有逗号：Surge 用逗号分隔参数，值要加引号。
func TestSurgeQuotesValuesWithCommas(t *testing.T) {
	n := testNode(inbound.Inbound{Name: "w", Protocol: inbound.VLESS, TLS: testCert, Transport: inbound.Transport{Type: inbound.TransportWS, Path: "/a,b"}}, "node.example.com")
	body, err := surge{}.Render(Profile{Nodes: []share.Node{n}})
	if err != nil {
		t.Fatal(err)
	}
	if got := proxyLines(t, body)[0]; !strings.Contains(got, `ws-path="/a,b"`) {
		t.Errorf("line = %q, want a quoted ws-path", got)
	}
}

func TestSurgeUnsupported(t *testing.T) {
	surgeSnell := testNode(inbound.Inbound{Name: "s", Protocol: inbound.Snell, Options: inbound.Options{Surge: true}}, "h.example.com")
	tests := []struct {
		name string
		node share.Node
		skip bool
	}{
		{"naive has no surge type", testNode(inbound.Inbound{Name: "n", Protocol: inbound.Naive, TLS: testCert}, "h.example.com"), true},
		{"multi-user snell has no userkey", testNode(inbound.Inbound{Name: "s", Protocol: inbound.Snell}, "h.example.com"), true},
		{"surge-mode snell", surgeSnell, false},
		{"trojan without tls", testNode(inbound.Inbound{Name: "t", Protocol: inbound.Trojan, TLS: inbound.TLS{Mode: inbound.TLSNone}}, "h.example.com"), true},
		{"trojan with tls", testNode(inbound.Inbound{Name: "t", Protocol: inbound.Trojan, TLS: testCert}, "h.example.com"), false},
		{"vmess over grpc", testNode(inbound.Inbound{Name: "v", Protocol: inbound.VMess, TLS: testCert, Transport: inbound.Transport{Type: inbound.TransportGRPC, ServiceName: "g"}}, "h.example.com"), true},
		{"trojan over grpc", testNode(inbound.Inbound{Name: "t", Protocol: inbound.Trojan, TLS: testCert, Transport: inbound.Transport{Type: inbound.TransportGRPC, ServiceName: "g"}}, "h.example.com"), true},
		{"vless over grpc without tls", testNode(inbound.Inbound{Name: "v", Protocol: inbound.VLESS, TLS: inbound.TLS{Mode: inbound.TLSNone}, Transport: inbound.Transport{Type: inbound.TransportGRPC, ServiceName: "g"}}, "h.example.com"), true},
		{"vless over grpc with tls", testNode(inbound.Inbound{Name: "v", Protocol: inbound.VLESS, TLS: testCert, Transport: inbound.Transport{Type: inbound.TransportGRPC, ServiceName: "g"}}, "h.example.com"), false},
		{"vless reality", testNode(inbound.Inbound{Name: "v", Protocol: inbound.VLESS, TLS: testReality}, "h.example.com"), false},
	}
	for _, tt := range tests {
		t.Run(tt.name, func(t *testing.T) {
			if got := (surge{}).Unsupported(tt.node) != ""; got != tt.skip {
				t.Errorf("skipped = %v, want %v", got, tt.skip)
			}
		})
	}
}

func TestSurgeProfileGroupsAndRules(t *testing.T) {
	p := tableProfile(rules.List)
	p.URL = "https://p.example.com/sub/tok"
	p.Custom = testCustomRules(t)
	p.Nodes = []share.Node{
		testNode(inbound.Inbound{Name: "hk", Protocol: inbound.Trojan, TLS: testCert}, "node.example.com"),
		testNode(inbound.Inbound{Name: "jp", Protocol: inbound.Trojan, TLS: testCert}, "node.example.com"),
	}
	body, err := surge{}.Render(p)
	if err != nil {
		t.Fatal(err)
	}
	text := string(body)
	if !strings.HasPrefix(text, "#!MANAGED-CONFIG https://p.example.com/sub/tok interval=86400\n") {
		t.Errorf("managed config header missing:\n%s", text)
	}
	for _, want := range []string{
		"[General]\ndns-server = 223.5.5.5, 119.29.29.29\nproxy-test-url = " + clashTest + "\n",
		"[Proxy Group]\nPROXY = select, AUTO, FALLBACK, hk, jp\nAUTO = url-test, hk, jp, interval=300\nFALLBACK = fallback, hk, jp\n",
	} {
		if !strings.Contains(text, want) {
			t.Errorf("missing %q in:\n%s", want, text)
		}
	}
	wantRules := []string{
		"DOMAIN-SUFFIX,knifelf.club,DIRECT", "DOMAIN-KEYWORD,ads,REJECT", "IP-CIDR6,2001:db8::/32,PROXY",
		"SRC-IP,192.168.1.0/24,DIRECT", "DEST-PORT,443,PROXY", "DEST-PORT,6881-6889,REJECT",
		"PROCESS-NAME,Telegram Desktop,PROXY", "GEOIP,cn,DIRECT",
		"RULE-SET,https://p.example.com/r/loyalsoldier-applications.list,DIRECT",
		"DOMAIN,clash.razord.top,DIRECT", "DOMAIN,yacd.haishan.me,DIRECT",
		"RULE-SET,https://p.example.com/r/loyalsoldier-private.list,DIRECT",
		"RULE-SET,https://p.example.com/r/loyalsoldier-reject.list,REJECT",
		"RULE-SET,https://p.example.com/r/loyalsoldier-icloud.list,DIRECT",
		"RULE-SET,https://p.example.com/r/loyalsoldier-apple.list,DIRECT",
		"RULE-SET,https://p.example.com/r/loyalsoldier-google.list,PROXY",
		"RULE-SET,https://p.example.com/r/loyalsoldier-proxy.list,PROXY",
		"RULE-SET,https://p.example.com/r/loyalsoldier-direct.list,DIRECT",
		"RULE-SET,https://p.example.com/r/loyalsoldier-lancidr.list,DIRECT",
		"RULE-SET,https://p.example.com/r/loyalsoldier-cncidr.list,DIRECT",
		"RULE-SET,https://p.example.com/r/loyalsoldier-telegramcidr.list,PROXY",
		"RULE-SET,LAN,DIRECT",
		"GEOIP,CN,DIRECT",
		"FINAL,PROXY",
	}
	if got := ruleLines(t, body); !reflect.DeepEqual(got, wantRules) {
		t.Errorf("rules = %q\nwant %q", got, wantRules)
	}
}

func TestSurgeFollowsTable(t *testing.T) {
	body, err := surge{}.Render(customTable(rules.List))
	if err != nil {
		t.Fatal(err)
	}
	want := []string{
		"RULE-SET,https://p.example.com/r/loyalsoldier-private.list,REJECT",
		"RULE-SET,https://p.example.com/r/loyalsoldier-gfw.list,PROXY",
		"RULE-SET,https://p.example.com/r/loyalsoldier-google.list,DIRECT",
		"FINAL,DIRECT",
	}
	if got := ruleLines(t, body); !reflect.DeepEqual(got, want) {
		t.Errorf("rules = %q\nwant %q", got, want)
	}
}

func TestSurgeNoNodesRejectsEverything(t *testing.T) {
	body, err := surge{}.Render(Profile{URL: "https://p.example.com/sub/tok"})
	if err != nil {
		t.Fatal(err)
	}
	text := string(body)
	if !strings.Contains(text, "PROXY = select, REJECT\n") {
		t.Errorf("no select group with REJECT:\n%s", text)
	}
	if got := ruleLines(t, body); !reflect.DeepEqual(got, []string{"FINAL,REJECT"}) {
		t.Errorf("rules = %q, want only FINAL,REJECT", got)
	}
}

func TestSurgeSanitizesNames(t *testing.T) {
	nodes := []share.Node{
		testNode(inbound.Inbound{Name: "DIRECT", Protocol: inbound.Trojan, TLS: testCert}, "node.example.com"),
		testNode(inbound.Inbound{Name: "a,b=c", Protocol: inbound.Trojan, TLS: testCert}, "node.example.com"),
		testNode(inbound.Inbound{Name: "PROXY", Protocol: inbound.Trojan, TLS: testCert}, "node.example.com"),
	}
	body, err := surge{}.Render(Profile{Nodes: nodes})
	if err != nil {
		t.Fatal(err)
	}
	lines := proxyLines(t, body)
	wantNames := []string{"DIRECT (2)", "a_b_c", "PROXY (2)"}
	if len(lines) != len(wantNames) {
		t.Fatalf("lines = %q", lines)
	}
	for i, name := range wantNames {
		if !strings.HasPrefix(lines[i], name+" = ") {
			t.Errorf("line %d = %q, want name %q", i, lines[i], name)
		}
	}
	if !strings.Contains(string(body), "PROXY = select, AUTO, FALLBACK, DIRECT (2), a_b_c, PROXY (2)\n") {
		t.Errorf("groups do not use the sanitized names:\n%s", body)
	}
}
