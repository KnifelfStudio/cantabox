package httpapi

import (
	"encoding/json"
	"errors"
	"fmt"
	"net/http"
	"reflect"
	"strings"
	"testing"
	"time"

	"github.com/KnifelfStudio/cantabox/internal/sysinfo"
)

type fakeSystem struct {
	snap    sysinfo.Snapshot
	err     error
	history []sysinfo.HistoryPoint
}

func (f *fakeSystem) Snapshot() (sysinfo.Snapshot, error) { return f.snap, f.err }
func (f *fakeSystem) History() []sysinfo.HistoryPoint     { return f.history }

func TestSystemRoute(t *testing.T) {
	hn := newHarness(t)
	cookie := hn.mustLogin(t)
	_, token := hn.createToken(t, cookie, "monitor")

	if rec := hn.do("GET", apiPath+"/system", ""); rec.Code != http.StatusUnauthorized {
		t.Errorf("without credentials: %d, want 401", rec.Code)
	}

	hn.sys.snap = sysinfo.Snapshot{
		CPUPercent: 12.5,
		Memory:     sysinfo.Usage{Used: 1 << 30, Total: 4 << 30},
		Disk:       sysinfo.Usage{Used: 10, Total: 40},
		RxRate:     1000, TxRate: 500, RxTotal: 9000, TxTotal: 4000,
		Uptime: 90*time.Minute + 500*time.Millisecond,
	}
	want := systemResponse{
		CPUPercent:    12.5,
		Memory:        usageResponse{1 << 30, 4 << 30},
		Disk:          usageResponse{10, 40},
		Network:       networkResponse{1000, 500, 9000, 4000},
		UptimeSeconds: 5400,
		Unavailable:   []string{}, // 没有读不出来的指标时是 []，不是 null
	}
	// 只有资源占用的数字，令牌与会话都能读。
	for name, opt := range map[string]reqOpt{"session": withCookie(cookie), "token": withBearer(token)} {
		rec := hn.do("GET", apiPath+"/system", "", opt)
		if rec.Code != 200 {
			t.Fatalf("%s: %d %s", name, rec.Code, rec.Body)
		}
		var got systemResponse
		if err := json.Unmarshal(rec.Body.Bytes(), &got); err != nil {
			t.Fatal(err)
		}
		if !reflect.DeepEqual(got, want) {
			t.Errorf("%s: got %+v, want %+v", name, got, want)
		}
	}

	// 个别指标读不出来：照常返回其余的，把读不出来的列出来（前端据此显示"读取失败"而不是 0）。
	hn.sys.snap.Unavailable = []sysinfo.Metric{sysinfo.MetricNetwork, sysinfo.MetricUptime}
	rec := hn.do("GET", apiPath+"/system", "", withCookie(cookie))
	if rec.Code != 200 || !strings.Contains(rec.Body.String(), `"unavailable":["network","uptime"]`) {
		t.Errorf("partial failure: %d %s, want 200 listing network and uptime as unavailable", rec.Code, rec.Body)
	}
	hn.sys.snap.Unavailable = nil

	// 第一轮采样还没完成：503 加 Retry-After，不是 500。
	hn.sys.err = sysinfo.ErrNotReady
	rec = hn.do("GET", apiPath+"/system", "", withCookie(cookie))
	if rec.Code != http.StatusServiceUnavailable || rec.Header().Get("Retry-After") == "" {
		t.Errorf("not ready: %d %v, want 503 with Retry-After", rec.Code, rec.Header())
	}

	// 读取失败：503 加专门的 code，不是 500，也不泄露内部原因（原因在采样器的日志里，只记一次）。
	hn.sys.err = fmt.Errorf("%w: %w", sysinfo.ErrUnavailable, errors.New("read /proc: boom"))
	rec = hn.do("GET", apiPath+"/system", "", withCookie(cookie))
	if rec.Code != http.StatusServiceUnavailable || !strings.Contains(rec.Body.String(), `"metrics_unavailable"`) {
		t.Errorf("read failure: %d %s, want 503 metrics_unavailable", rec.Code, rec.Body)
	}
	if body := rec.Body.String(); strings.Contains(body, "boom") {
		t.Errorf("internal error leaked to the client: %s", body)
	}
}

func TestSystemHistoryRoute(t *testing.T) {
	hn := newHarness(t)
	cookie := hn.mustLogin(t)
	_, token := hn.createToken(t, cookie, "monitor")
	path := apiPath + "/system/history"

	if rec := hn.do("GET", path, ""); rec.Code != http.StatusUnauthorized {
		t.Errorf("without credentials: %d, want 401", rec.Code)
	}

	// 面板刚启动：空列表，不是 null 也不是 503（前端照样能画出空的坐标）。
	hn.sys.history = []sysinfo.HistoryPoint{}
	if rec := hn.do("GET", path, "", withCookie(cookie)); rec.Code != 200 || strings.TrimSpace(rec.Body.String()) != `{"step_seconds":300,"points":[]}` {
		t.Errorf("empty: %d %s", rec.Code, rec.Body)
	}

	// 整格没读出来的指标是 null，前端据此断开曲线而不是画成 0。
	cpu, peak, rx := 12.5, 61.0, 1000.0
	hn.sys.history = []sysinfo.HistoryPoint{{At: time.Date(2027, 1, 1, 8, 5, 0, 0, time.UTC), CPU: &cpu, CPUPeak: &peak, Rx: &rx, RxPeak: &rx, Tx: &rx}}
	want := `{"step_seconds":300,"points":[{"at":"2027-01-01T08:05:00Z","cpu_percent":12.5,"cpu_peak_percent":61,"memory_percent":null,"rx_bytes_per_sec":1000,"rx_peak_bytes_per_sec":1000,"tx_bytes_per_sec":1000}]}`
	for name, opt := range map[string]reqOpt{"session": withCookie(cookie), "token": withBearer(token)} {
		if rec := hn.do("GET", path, "", opt); rec.Code != 200 || strings.TrimSpace(rec.Body.String()) != want {
			t.Errorf("%s: %d %s\nwant %s", name, rec.Code, rec.Body, want)
		}
	}
}
