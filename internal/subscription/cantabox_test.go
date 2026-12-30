package subscription

import (
	"context"
	"errors"
	"reflect"
	"strings"
	"testing"

	"github.com/KnifelfStudio/cantabox/internal/inbound"
	"github.com/KnifelfStudio/cantabox/internal/rules"
	"github.com/KnifelfStudio/cantabox/internal/share"
)

func cantaBoxRenderer(t *testing.T) Renderer {
	t.Helper()
	r := renderers["cantabox"]
	if r == nil {
		t.Fatal("no renderer for the cantabox format")
	}
	return r
}

// 超集新增的节点逐字段对照。字段名是与客户端的约定（cantabox-gui 设计文档 §5「超集格式 v1」，src/relay.rs 按它们读），改了就连不上。
func TestCantaBoxProxies(t *testing.T) {
	snell := func(o inbound.Options) share.Node {
		o.PSK = "server-psk-123"
		return testNode(inbound.Inbound{Name: "s", Protocol: inbound.Snell, Options: o}, "node.example.com")
	}
	tests := []struct {
		name string
		node share.Node
		want string
	}{
		{
			"naive logs in with the proxy user name",
			testNode(inbound.Inbound{Name: "n", Protocol: inbound.Naive, TLS: testCert}, "node.example.com"),
			`{name: n, type: naive, server: node.example.com, port: 24001, udp: true, username: user-7, password: pw-7, sni: node.example.com}`,
		},
		{
			"naive on an IP node with a configured sni",
			testNode(inbound.Inbound{Name: "n", Protocol: inbound.Naive, TLS: tunedCert(func(t *inbound.TLS) { t.ServerName = "front.example.com" })}, "203.0.113.5"),
			`{name: n, type: naive, server: 203.0.113.5, port: 24001, udp: true, username: user-7, password: pw-7, sni: front.example.com}`,
		},
		{
			"snell v5 carries the server version and the user key",
			snell(inbound.Options{SnellVersion: 5, ObfsMode: "none"}),
			`{name: s, type: snell, server: node.example.com, port: 24001, udp: true, psk: server-psk-123, userkey: pw-7, version: 5}`,
		},
		{
			"snell v5 http obfs",
			snell(inbound.Options{SnellVersion: 5, ObfsMode: "http"}),
			`{name: s, type: snell, server: node.example.com, port: 24001, udp: true, psk: server-psk-123, userkey: pw-7, version: 5, obfs-opts: {mode: http}}`,
		},
		{
			"snell v6 with the default shaping writes no mode",
			snell(inbound.Options{SnellVersion: 6, Shaping: "default"}),
			`{name: s, type: snell, server: node.example.com, port: 24001, udp: true, psk: server-psk-123, userkey: pw-7, version: 6}`,
		},
		{
			"snell v6 with a non-default shaping mode",
			snell(inbound.Options{SnellVersion: 6, Shaping: "unsafe-raw"}),
			`{name: s, type: snell, server: node.example.com, port: 24001, udp: true, psk: server-psk-123, userkey: pw-7, version: 6, mode: unsafe-raw}`,
		},
	}
	for _, tt := range tests {
		t.Run(tt.name, func(t *testing.T) {
			r := cantaBoxRenderer(t)
			if reason := r.Unsupported(tt.node); reason != "" {
				t.Fatalf("unsupported: %s", reason)
			}
			body, err := r.Render(Profile{Nodes: []share.Node{tt.node}, Table: rules.Table()})
			if err != nil {
				t.Fatal(err)
			}
			cfg := parseClash(t, body)
			if want := []any{any(parseYAML(t, tt.want))}; !reflect.DeepEqual(cfg["proxies"], any(want)) {
				t.Errorf("proxies = %v\nwant %v", cfg["proxies"], want)
			}
			if g := groups(t, cfg); !reflect.DeepEqual(g["AUTO"].Proxies, []string{tt.node.Inbound.Name}) {
				t.Errorf("the node is missing from the groups: %+v", g)
			}
		})
	}
}

// 除了格式版本这一行与新增的节点类型，超集就是 Clash 订阅本身：分流、策略组、DNS 都不另写一套。
func TestCantaBoxIsClashWithAVersion(t *testing.T) {
	full := tableProfile(rules.YAML)
	full.Custom = testCustomRules(t)
	for name, p := range map[string]Profile{"the whole routing table": full, "no nodes": {}} {
		t.Run(name, func(t *testing.T) {
			plain, err := clash{}.Render(p)
			if err != nil {
				t.Fatal(err)
			}
			got, err := cantaBoxRenderer(t).Render(p)
			if err != nil {
				t.Fatal(err)
			}
			if want := "cantabox: 1\n" + string(plain); string(got) != want {
				t.Errorf("got\n%s\nwant\n%s", got, want)
			}
		})
	}
}

// 面板的每种协议都写得出；唯一表示不了的是不带 TLS 的 Trojan（mihomo 强制 TLS）与 Surge 定制的单用户 Snell（只给 Surge/Clash）。
func TestCantaBoxUnsupported(t *testing.T) {
	r := cantaBoxRenderer(t)
	for _, n := range realNodes(t) {
		if reason := r.Unsupported(n); reason != "" {
			t.Errorf("%s: %s", n.Inbound.Name, reason)
		}
	}
	plain := testNode(inbound.Inbound{Name: "t", Protocol: inbound.Trojan, TLS: inbound.TLS{Mode: inbound.TLSNone}}, "h.example.com")
	if r.Unsupported(plain) == "" {
		t.Error("trojan without tls should be left out: mihomo always uses TLS for it")
	}
	surge := testNode(inbound.Inbound{Name: "s", Protocol: inbound.Snell, Options: inbound.Options{Surge: true}}, "h.example.com")
	if r.Unsupported(surge) == "" {
		t.Error("surge-mode snell should stay out of the CantaBox subscription")
	}
}

// Clash 模板同样合并进超集（它就是 Clash 配置），超集没有自己的模板。
func TestCantaBoxUsesTheClashTemplate(t *testing.T) {
	ctx := context.Background()
	svc := newService(t, newStore(), fakeSettings{host: "node.example.com"})
	if _, err := svc.SetTemplate(ctx, "clash", "mixed-port: 7891\nrules:\n  - DOMAIN,a.com,DIRECT\n"); err != nil {
		t.Fatal(err)
	}
	res, err := svc.Render(ctx, Request{Token: "tok-alice", UserAgent: "cantabox-gui/0.1.1"})
	if err != nil {
		t.Fatal(err)
	}
	if !strings.HasPrefix(res.ContentType, "text/yaml") {
		t.Errorf("content type = %q", res.ContentType)
	}
	cfg := parseClash(t, res.Body)
	if cfg["cantabox"] != 1 || cfg["mixed-port"] != 7891 || clashRuleLines(t, cfg)[0] != "DOMAIN,a.com,DIRECT" {
		t.Errorf("cantabox %v, mixed-port %v, rules %v", cfg["cantabox"], cfg["mixed-port"], cfg["rules"])
	}
	if _, err := svc.SetTemplate(ctx, "cantabox", "a: 1"); !errors.Is(err, ErrNoTemplate) {
		t.Errorf("cantabox template: err = %v, want ErrNoTemplate", err)
	}
}
