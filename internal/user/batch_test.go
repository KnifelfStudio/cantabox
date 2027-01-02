package user_test

import (
	"context"
	"errors"
	"slices"
	"strings"
	"testing"
	"time"

	"github.com/KnifelfStudio/cantabox/internal/inbound"
	"github.com/KnifelfStudio/cantabox/internal/route"
	"github.com/KnifelfStudio/cantabox/internal/store"
	"github.com/KnifelfStudio/cantabox/internal/user"
)

func TestBatchRejectsBadRequests(t *testing.T) {
	f := newFixture(t)
	a := f.mustCreate(t, user.Input{Name: "a"})
	applies := f.tx.applies
	for name, tc := range map[string]struct {
		action user.BatchAction
		ids    []int64
	}{
		"unknown action": {"rename", []int64{a.ID}},
		"no users":       {user.BatchDelete, nil},
	} {
		t.Run(name, func(t *testing.T) {
			var ie *user.InputError
			if _, err := f.svc.Batch(context.Background(), tc.action, tc.ids); !errors.As(err, &ie) {
				t.Errorf("err = %v, want *InputError", err)
			}
		})
	}
	if f.tx.applies != applies {
		t.Error("a rejected request applied the config")
	}
}

// 列表过时了（有人已经被删掉）就整批不做。
func TestBatchUnknownUserIsNotFound(t *testing.T) {
	f := newFixture(t)
	ctx := context.Background()
	a := f.mustCreate(t, user.Input{Name: "a"})
	applies := f.tx.applies
	if _, err := f.svc.Batch(ctx, user.BatchDisable, []int64{a.ID, 9999}); !errors.Is(err, user.ErrNotFound) {
		t.Fatalf("err = %v, want ErrNotFound", err)
	}
	if got, _ := f.svc.Get(ctx, a.ID); !got.Enabled || f.tx.applies != applies {
		t.Errorf("a was changed by a refused batch: %+v", got)
	}
}

func TestBatchEnableDisableSkipsUsersAlreadyThere(t *testing.T) {
	f := newFixture(t)
	ctx := context.Background()
	var ids []int64
	for _, name := range []string{"a", "b", "c"} {
		ids = append(ids, f.mustCreate(t, user.Input{Name: name, InboundIDs: f.ids(inbound.VMess)}).ID)
	}
	if _, err := f.svc.SetEnabled(ctx, ids[0], false); err != nil {
		t.Fatal(err)
	}
	applies := f.tx.applies

	res, err := f.svc.Batch(ctx, user.BatchDisable, ids)
	if err != nil || res != (user.BatchResult{Changed: 2, Skipped: 1}) || f.tx.applies != applies+1 || len(f.active(t)) != 0 {
		t.Fatalf("disable = %+v, %v, applies +%d, active %v", res, err, f.tx.applies-applies, f.active(t))
	}
	// 重复的 id 只算一次；什么都不用改时不 Apply。
	res, err = f.svc.Batch(ctx, user.BatchDisable, append(ids, ids[0]))
	if err != nil || res != (user.BatchResult{Skipped: 3}) || f.tx.applies != applies+1 {
		t.Fatalf("disable again = %+v, %v, applies +%d", res, err, f.tx.applies-applies)
	}
	res, err = f.svc.Batch(ctx, user.BatchEnable, ids)
	if err != nil || res != (user.BatchResult{Changed: 3}) || len(f.active(t)) != 3 {
		t.Fatalf("enable = %+v, %v, active %v", res, err, f.active(t))
	}
}

func TestBatchDeleteRefusedWhenAnyUserIsInARule(t *testing.T) {
	f := newFixture(t)
	ctx := context.Background()
	a := f.mustCreate(t, user.Input{Name: "a", InboundIDs: f.ids(inbound.VLESS)})
	b := f.mustCreate(t, user.Input{Name: "b", InboundIDs: f.ids(inbound.VLESS)})
	rules := store.NewRouteRules(f.db)
	vip, err := rules.Create(ctx, route.Rule{Name: "vip", Enabled: true, Action: route.ActionRoute, Outbound: "direct", Match: route.Match{Users: []int64{b.ID}}})
	if err != nil {
		t.Fatal(err)
	}
	applies := f.tx.applies

	var conflict *user.ConflictError
	_, err = f.svc.Batch(ctx, user.BatchDelete, []int64{a.ID, b.ID})
	if !errors.As(err, &conflict) || !strings.Contains(err.Error(), `user "b" is used by route rule 1 ("vip")`) {
		t.Fatalf("err = %v", err)
	}
	if users, _ := f.svc.List(ctx); len(users) != 2 || f.tx.applies != applies {
		t.Fatalf("a refused delete removed users or applied: %+v", users)
	}

	if err := rules.Delete(ctx, vip.ID); err != nil {
		t.Fatal(err)
	}
	res, err := f.svc.Batch(ctx, user.BatchDelete, []int64{a.ID, b.ID})
	if err != nil || res != (user.BatchResult{Changed: 2}) || f.tx.applies != applies+1 {
		t.Fatalf("delete = %+v, %v, applies +%d", res, err, f.tx.applies-applies)
	}
	if users, _ := f.svc.List(ctx); len(users) != 0 {
		t.Errorf("users left: %+v", users)
	}
}

func TestBatchRollsBackWhenApplyFails(t *testing.T) {
	f := newFixture(t)
	ctx := context.Background()
	a := f.mustCreate(t, user.Input{Name: "a", InboundIDs: f.ids(inbound.VLESS)})
	f.tx.applyErr = errors.New("core rejected the config")
	if _, err := f.svc.Batch(ctx, user.BatchDelete, []int64{a.ID}); !errors.Is(err, f.tx.applyErr) {
		t.Fatalf("err = %v", err)
	}
	if _, err := f.svc.Get(ctx, a.ID); err != nil {
		t.Errorf("the user is gone although the config was not applied: %v", err)
	}
}

// 清零只动本周期累计：超额暂停的恢复，到期的仍暂停，停用的仍停用，按天的历史不动。
func TestBatchResetTraffic(t *testing.T) {
	f := newFixture(t)
	ctx := context.Background()
	past := f.now.Add(-time.Hour)
	q := f.mustCreate(t, user.Input{Name: "q", QuotaBytes: gb, InboundIDs: f.ids(inbound.VMess)})
	e := f.mustCreate(t, user.Input{Name: "e", ExpiresAt: &past, InboundIDs: f.ids(inbound.VMess)})
	d := f.mustCreate(t, user.Input{Name: "d", QuotaBytes: gb, InboundIDs: f.ids(inbound.VMess)})
	ids := []int64{q.ID, e.ID, d.ID}
	for _, id := range ids {
		f.record(t, id, 2*gb, f.now)
	}
	if err := f.svc.Enforce(ctx); err != nil {
		t.Fatal(err)
	}
	if _, err := f.svc.SetEnabled(ctx, d.ID, false); err != nil {
		t.Fatal(err)
	}
	daily := func() (n int64) {
		t.Helper()
		if err := f.db.QueryRowContext(ctx, "SELECT SUM(down_bytes) FROM traffic_daily").Scan(&n); err != nil {
			t.Fatal(err)
		}
		return n
	}
	history, applies, alerts := daily(), f.tx.applies, len(f.changes)

	res, err := f.svc.Batch(ctx, user.BatchResetTraffic, ids)
	if err != nil || res != (user.BatchResult{Changed: 3}) {
		t.Fatalf("reset = %+v, %v", res, err)
	}
	users, err := f.svc.List(ctx)
	if err != nil {
		t.Fatal(err)
	}
	for i, want := range []user.Suspension{user.NotSuspended, user.SuspendedExpired, user.NotSuspended} {
		if users[i].Used != 0 || users[i].Suspended != want {
			t.Errorf("%s: used %d, suspended %q, want 0, %q", users[i].Name, users[i].Used, users[i].Suspended, want)
		}
	}
	if users[2].Enabled || !slices.Equal(f.active(t), []int64{q.ID}) {
		t.Errorf("active = %v, d enabled = %v; want only q", f.active(t), users[2].Enabled)
	}
	// 管理员自己做的不告警。
	if daily() != history || f.tx.applies != applies+1 || len(f.changes) != alerts {
		t.Errorf("history %d -> %d, applies +%d, alerts %d -> %d", history, daily(), f.tx.applies-applies, alerts, len(f.changes))
	}
}
