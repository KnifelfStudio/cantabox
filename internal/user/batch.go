package user

import (
	"context"
	"fmt"
	"slices"
	"strings"
	"time"
)

// BatchAction 是批量操作的种类，值就是 API 里的 action。
type BatchAction string

const (
	BatchEnable       BatchAction = "enable"
	BatchDisable      BatchAction = "disable"
	BatchDelete       BatchAction = "delete"
	BatchResetTraffic BatchAction = "reset_traffic"
)

// BatchResult 是实际改了几个、因为已经是目标状态而跳过几个。
type BatchResult struct{ Changed, Skipped int }

// Batch 在一个事务里对一组用户做同一个操作：任何一个失败整批回滚，有改动时重新判定暂停状态并只 Apply 一次
// （核心至多重启一次）。有不存在的用户整批 ErrNotFound：调用方看到的列表已经过时，不能只做其中一部分。
func (s *Service) Batch(ctx context.Context, action BatchAction, userIDs []int64) (BatchResult, error) {
	switch action {
	case BatchEnable, BatchDisable, BatchDelete, BatchResetTraffic:
	default:
		return BatchResult{}, invalid(fmt.Sprintf("unknown action %q", action))
	}
	ids := slices.Compact(slices.Sorted(slices.Values(userIDs)))
	if len(ids) == 0 {
		return BatchResult{}, invalid("user_ids must not be empty")
	}
	var result BatchResult
	err := s.cfg.Tx.InTx(ctx, func(tx Tx, apply func(context.Context) error) error {
		users, err := pick(ctx, tx.Users, ids)
		if err != nil {
			return err
		}
		now := s.cfg.Now()
		var changed int
		switch action {
		case BatchEnable, BatchDisable:
			changed, err = setEnabled(ctx, tx.Users, users, action == BatchEnable)
		case BatchDelete:
			changed, err = len(users), deleteUsers(ctx, tx.Users, users)
		case BatchResetTraffic:
			changed, err = len(users), resetTraffic(ctx, tx.Usage, ids, now)
		}
		if err != nil {
			return err
		}
		result = BatchResult{Changed: changed, Skipped: len(users) - changed}
		if changed == 0 {
			return nil
		}
		if _, err := s.settle(ctx, tx, now); err != nil { // 超额暂停的随清零恢复
			return err
		}
		return apply(ctx)
	})
	if err != nil {
		return BatchResult{}, err
	}
	return result, nil
}

// pick 按 ids 的顺序返回这些用户；有任何一个不存在就是 ErrNotFound。
func pick(ctx context.Context, st Store, ids []int64) ([]User, error) {
	all, err := st.List(ctx)
	if err != nil {
		return nil, err
	}
	byID := make(map[int64]User, len(all))
	for _, u := range all {
		byID[u.ID] = u
	}
	out := make([]User, 0, len(ids))
	for _, id := range ids {
		u, ok := byID[id]
		if !ok {
			return nil, fmt.Errorf("user %d: %w", id, ErrNotFound)
		}
		out = append(out, u)
	}
	return out, nil
}

func setEnabled(ctx context.Context, st Store, users []User, enabled bool) (changed int, err error) {
	for _, u := range users {
		if u.Enabled == enabled {
			continue
		}
		u.Enabled = enabled
		if err := st.Update(ctx, u); err != nil {
			return 0, err
		}
		changed++
	}
	return changed, nil
}

// deleteUsers 先看完所有人有没有被路由规则引用（理由见 Service.Delete），一次把挡路的全列出来，再删。
func deleteUsers(ctx context.Context, st Store, users []User) error {
	var used []string
	for _, u := range users {
		refs, err := st.RulesUsing(ctx, u.ID)
		if err != nil {
			return fmt.Errorf("look up route rules: %w", err)
		}
		if len(refs) > 0 {
			used = append(used, fmt.Sprintf("user %q is used by %s", u.Name, strings.Join(refs, ", ")))
		}
	}
	if len(used) > 0 {
		return &ConflictError{Msg: strings.Join(used, "; ") + "; remove them from those rules first"}
	}
	for _, u := range users {
		if err := st.Delete(ctx, u.ID); err != nil {
			return err
		}
	}
	return nil
}

// resetTraffic 清零本周期累计；按天的历史不归 UsageStore 管，原样保留。
func resetTraffic(ctx context.Context, usage UsageStore, ids []int64, at time.Time) error {
	if err := usage.Reset(ctx, ids, at); err != nil {
		return fmt.Errorf("reset traffic: %w", err)
	}
	return nil
}
