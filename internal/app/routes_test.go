package app

import (
	"bytes"
	"context"
	"encoding/json"
	"errors"
	"fmt"
	"io"
	"log/slog"
	"net"
	"net/http"
	"net/http/httptest"
	"net/url"
	"os"
	"os/exec"
	"path/filepath"
	"reflect"
	"slices"
	"strconv"
	"testing"
	"time"

	"github.com/KnifelfStudio/cantabox/internal/inbound"
	"github.com/KnifelfStudio/cantabox/internal/route"
	"github.com/KnifelfStudio/cantabox/internal/secret"
	"github.com/KnifelfStudio/cantabox/internal/store"
	"github.com/KnifelfStudio/cantabox/internal/user"
)

// 按用户分流（5.5）对真实核心：规则里的用户条件写成 auth_user；用户被停用（不在入站里）后规则照旧引用他，
// 配置仍然通过 check、核心照常运行；被规则引用的用户删不掉。
func TestUserRuleAgainstRealSingBox(t *testing.T) {
	ctx := context.Background()
	s := newInboundStack(t, realSingBox(t))
	if err := s.mgr.Start(ctx); err != nil {
		t.Fatalf("start core: %v", err)
	}
	users, err := newUserService(s.db, s.mgr, nil)
	if err != nil {
		t.Fatal(err)
	}
	box, err := secret.New(bytes.Repeat([]byte{9}, secret.KeySize))
	if err != nil {
		t.Fatal(err)
	}
	outs, rules, _, err := newRouteServices(s.db, s.mgr, box, "", slog.New(slog.DiscardHandler))
	if err != nil {
		t.Fatal(err)
	}
	in, err := s.svc.Create(ctx, inbound.Inbound{Name: "m", Protocol: inbound.VMess})
	if err != nil {
		t.Fatal(err)
	}
	a, err := users.Create(ctx, user.Input{Name: "a", InboundIDs: []int64{in.ID}})
	if err != nil {
		t.Fatal(err)
	}
	if _, err := users.Create(ctx, user.Input{Name: "b", InboundIDs: []int64{in.ID}}); err != nil {
		t.Fatal(err)
	}
	if _, err := outs.Create(ctx, route.Outbound{Tag: "up", Type: route.SOCKS, Options: route.Options{Server: "127.0.0.1", Port: 1}}); err != nil {
		t.Fatal(err)
	}
	if _, err := rules.Create(ctx, route.Rule{Action: route.ActionRoute, Outbound: "up", Match: route.Match{Users: []int64{a.ID}}}); err != nil {
		t.Fatalf("create a rule for user a: %v", err)
	}
	an := a.Name
	tag := "in-" + tagID(in.ID)
	check := func(step string, wantInbound int) {
		t.Helper()
		if st := s.mgr.Status(ctx); st.State != "running" {
			t.Fatalf("%s: core %s (%s)", step, st.State, st.LastError)
		}
		if got := len(liveUsers(t, s)[tag]); got != wantInbound {
			t.Errorf("%s: %d users in the inbound, want %d", step, got, wantInbound)
		}
		if got := liveRouteRules(t, s); !reflect.DeepEqual(got, []any{map[string]any{"auth_user": []any{an}, "action": "route", "outbound": "up"}}) {
			t.Errorf("%s: route rules = %v", step, got)
		}
	}
	check("rule created", 2)

	if _, err := users.SetEnabled(ctx, a.ID, false); err != nil {
		t.Fatalf("disable a: %v", err)
	}
	check("a disabled", 1)

	var conflict *user.ConflictError
	if err := users.Delete(ctx, a.ID); !errors.As(err, &conflict) {
		t.Errorf("delete a user a rule uses = %v, want ConflictError", err)
	}
}

// 禁止访问内网与本机对真实核心：代理用户用 IP、域名、未指定地址都碰不到服务器本机的服务；
// 用户自己的规则排在前面，所以能给某个地址开例外；关掉之后与从前一样能访问。
func TestBlockPrivateAgainstRealSingBox(t *testing.T) {
	ctx := context.Background()
	bin := realSingBox(t)
	s := newInboundStack(t, bin)
	if err := s.mgr.Start(ctx); err != nil {
		t.Fatalf("start core: %v", err)
	}
	users, err := newUserService(s.db, s.mgr, nil)
	if err != nil {
		t.Fatal(err)
	}
	box, err := secret.New(bytes.Repeat([]byte{9}, secret.KeySize))
	if err != nil {
		t.Fatal(err)
	}
	_, rules, _, err := newRouteServices(s.db, s.mgr, box, "", slog.New(slog.DiscardHandler))
	if err != nil {
		t.Fatal(err)
	}
	in, err := s.svc.Create(ctx, inbound.Inbound{Name: "m", Protocol: inbound.VMess})
	if err != nil {
		t.Fatal(err)
	}
	if _, err := users.Create(ctx, user.Input{Name: "a", InboundIDs: []int64{in.ID}}); err != nil {
		t.Fatal(err)
	}
	bindings, err := store.NewUsers(s.db).ActiveBindings(ctx)
	if err != nil || len(bindings) != 1 {
		t.Fatalf("bindings = %+v, %v", bindings, err)
	}
	proxy := vmessClient(t, bin, in.Port, bindings[0].UUID)

	origin := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, _ *http.Request) { _, _ = io.WriteString(w, "local") }))
	defer origin.Close()
	port := origin.Listener.Addr().(*net.TCPAddr).Port
	hosts := []string{"127.0.0.1", "localhost", "0.0.0.0", "[::ffff:127.0.0.1]"}
	// reach 经代理逐个访问，返回能打开的主机。
	reach := func() (open []string) {
		dialEventually(t, fmt.Sprintf("127.0.0.1:%d", in.Port)) // 每次改设置核心都重启
		for _, h := range hosts {
			hc := &http.Client{Timeout: 5 * time.Second, Transport: &http.Transport{Proxy: http.ProxyURL(proxy), DisableKeepAlives: true}}
			resp, err := hc.Get(fmt.Sprintf("http://%s:%d/", h, port))
			if err != nil {
				continue
			}
			body, _ := io.ReadAll(resp.Body)
			resp.Body.Close()
			if string(body) == "local" {
				open = append(open, h)
			}
		}
		return open
	}
	set := func(on bool) {
		t.Helper()
		if _, err := rules.UpdateSettings(ctx, route.SettingsInput{BlockPrivate: &on}); err != nil {
			t.Fatal(err)
		}
	}

	if got := reach(); !slices.Equal(got, hosts) {
		t.Fatalf("without the block: reached %v, want all of %v (otherwise this test proves nothing)", got, hosts)
	}
	set(true)
	if got := reach(); len(got) != 0 {
		t.Errorf("with the block on: still reached %v", got)
	}
	if _, err := rules.Create(ctx, route.Rule{Action: route.ActionRoute, Outbound: "direct", Match: route.Match{IPCIDR: []string{"127.0.0.1/32"}, Port: []string{strconv.Itoa(port)}}}); err != nil {
		t.Fatal(err)
	}
	if got := reach(); !slices.Contains(got, "127.0.0.1") || slices.Contains(got, "0.0.0.0") {
		t.Errorf("with an exception for 127.0.0.1: reached %v", got)
	}
}

// vmessClient 起一个本地 mixed 入站 → 面板 VMess 入站的 sing-box 客户端，返回它的代理地址。
func vmessClient(t *testing.T, bin string, serverPort int, uuid string) *url.URL {
	t.Helper()
	port := freeTCPPort(t)
	cfg := fmt.Sprintf(`{"log":{"level":"warn"},
 "inbounds":[{"type":"mixed","listen":"127.0.0.1","listen_port":%d}],
 "outbounds":[{"type":"vmess","server":"127.0.0.1","server_port":%d,"uuid":%q,"security":"auto"}]}`, port, serverPort, uuid)
	path := filepath.Join(t.TempDir(), "client.json")
	if err := os.WriteFile(path, []byte(cfg), 0o600); err != nil {
		t.Fatal(err)
	}
	cmd := exec.Command(bin, "run", "-c", path)
	if err := cmd.Start(); err != nil {
		t.Fatal(err)
	}
	t.Cleanup(func() { _ = cmd.Process.Kill(); _ = cmd.Wait() })
	addr := fmt.Sprintf("127.0.0.1:%d", port)
	dialEventually(t, addr)
	return &url.URL{Scheme: "http", Host: addr}
}

// liveRouteRules 读取正在生效的 config.json 的 route.rules。
func liveRouteRules(t *testing.T, s *inboundStack) []any {
	t.Helper()
	b, err := os.ReadFile(filepath.Join(s.cfg.DataDir, "core", "config.json"))
	if err != nil {
		t.Fatal(err)
	}
	var doc struct {
		Route struct {
			Rules []any `json:"rules"`
		} `json:"route"`
	}
	if err := json.Unmarshal(b, &doc); err != nil {
		t.Fatal(err)
	}
	return doc.Route.Rules
}
