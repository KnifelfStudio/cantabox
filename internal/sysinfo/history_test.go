package sysinfo

import (
	"context"
	"errors"
	"testing"
	"time"
)

func val(p *float64) any {
	if p == nil {
		return nil
	}
	return *p
}

func TestHistory(t *testing.T) {
	start := time.Date(2027, 1, 1, 10, 2, 0, 0, time.UTC)
	slot := start.Truncate(HistoryStep)
	snap := func(cpu float64, rx uint64) Snapshot {
		return Snapshot{CPUPercent: cpu, RxRate: rx, TxRate: rx / 2, Memory: Usage{1, 4}}
	}

	t.Run("同一格里取平均，并记下峰值", func(t *testing.T) {
		var h history
		h.add(start, snap(10, 100))
		h.add(start.Add(2*time.Second), snap(30, 300))
		got := h.list()
		if len(got) != 1 || !got[0].At.Equal(slot) {
			t.Fatalf("points = %+v, want one at %v", got, slot)
		}
		p := got[0]
		if val(p.CPU) != 20.0 || val(p.CPUPeak) != 30.0 || val(p.Memory) != 25.0 || val(p.Rx) != 200.0 || val(p.RxPeak) != 300.0 || val(p.Tx) != 100.0 {
			t.Errorf("point = cpu %v/%v memory %v rx %v/%v tx %v", val(p.CPU), val(p.CPUPeak), val(p.Memory), val(p.Rx), val(p.RxPeak), val(p.Tx))
		}
	})

	t.Run("读不出来的指标不拖低平均，整格都没有就是空", func(t *testing.T) {
		var h history
		bad := snap(0, 0)
		bad.Unavailable = []Metric{MetricCPU, MetricNetwork}
		h.add(start, snap(40, 100))
		h.add(start.Add(2*time.Second), bad)
		h.add(start.Add(HistoryStep), bad)
		got := h.list()
		if len(got) != 2 || val(got[0].CPU) != 40.0 || val(got[0].Rx) != 100.0 {
			t.Fatalf("points = %+v, want the failed reading ignored", got)
		}
		if got[1].CPU != nil || got[1].CPUPeak != nil || got[1].Rx != nil || got[1].RxPeak != nil || got[1].Tx != nil || val(got[1].Memory) != 25.0 {
			t.Errorf("second point = %+v, want only memory", got[1])
		}
	})

	t.Run("只留最近 24 小时", func(t *testing.T) {
		var h history
		n := int(HistorySpan/HistoryStep) + 10
		for i := range n {
			h.add(start.Add(time.Duration(i)*HistoryStep), snap(1, 1))
		}
		got := h.list()
		newest := slot.Add(time.Duration(n-1) * HistoryStep)
		if !got[len(got)-1].At.Equal(newest) || newest.Sub(got[0].At) != HistorySpan {
			t.Errorf("%d points from %v to %v, want exactly %v ending at %v", len(got), got[0].At, got[len(got)-1].At, HistorySpan, newest)
		}
	})

	t.Run("时钟被往回调时丢掉“将来”的点，仍按时间升序", func(t *testing.T) {
		var h history
		h.add(start, snap(1, 1))
		h.add(start.Add(3*HistoryStep), snap(2, 2))
		h.add(start.Add(HistoryStep), snap(3, 3))
		got := h.list()
		if len(got) != 2 || !got[0].At.Equal(slot) || !got[1].At.Equal(slot.Add(HistoryStep)) || val(got[1].CPU) != 3.0 {
			t.Errorf("points = %+v", got)
		}
	})
}

// 采样器每算出一份快照就记进历史；全部读不出来的那一轮没有快照，也就不留点。
func TestSamplerHistory(t *testing.T) {
	src := &fakeSource{readings: []Reading{{CPUTotal: 0}, {CPUBusy: 1, CPUTotal: 4}}}
	now := time.Date(2027, 1, 1, 0, 0, 0, 0, time.UTC)
	s, err := NewSampler(SamplerConfig{Source: src, Now: func() time.Time { return now }})
	if err != nil {
		t.Fatal(err)
	}
	if err := s.Tick(context.Background()); err != nil {
		t.Fatal(err)
	}
	if got := s.History(); got == nil || len(got) != 0 {
		t.Errorf("before the first snapshot: %#v, want an empty list", got)
	}
	now = now.Add(2 * time.Second)
	if err := s.Tick(context.Background()); err != nil {
		t.Fatal(err)
	}
	src.err = errors.New("boom")
	now = now.Add(HistoryStep)
	_ = s.Tick(context.Background())
	if got := s.History(); len(got) != 1 || val(got[0].CPU) != 25.0 {
		t.Errorf("history = %+v, want the single successful sample", got)
	}
}
