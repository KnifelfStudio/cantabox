package sysinfo

import (
	"slices"
	"time"
)

const (
	// HistoryStep 是历史里一格的时长。总览的曲线只有几百像素宽，再细也画不出来。
	HistoryStep = 5 * time.Minute
	// HistorySpan 是历史保留多久。
	HistorySpan = 24 * time.Hour
)

// HistoryPoint 是一格的汇总：平均值，CPU 与下行另带峰值（平均会把几秒钟的尖峰抹平）。
// 整格都没读出来的指标是 nil，不是 0。
type HistoryPoint struct {
	At           time.Time // 这一格的起点
	CPU, CPUPeak *float64  // 0–100
	Memory       *float64  // 0–100
	Rx, RxPeak   *float64  // 字节/秒
	Tx           *float64
}

// history 把快照按格汇总，只留最近 HistorySpan。只在内存里：面板重启就重新积累，
// 换来的是不必每隔几秒往数据库里写一次。并发由 Sampler 的锁保护。
type history struct{ slots []slot }

type slot struct {
	at                  time.Time
	cpu, memory, rx, tx mean
}

// mean 累加一格里的读数。
type mean struct {
	sum, max float64
	n        int
}

func (m *mean) add(v float64) {
	m.sum += v
	m.max = max(m.max, v)
	m.n++
}

func (m mean) avg() *float64 {
	if m.n == 0 {
		return nil
	}
	v := m.sum / float64(m.n)
	return &v
}

func (m mean) peak() *float64 {
	if m.n == 0 {
		return nil
	}
	return &m.max
}

func (h *history) add(now time.Time, s Snapshot) {
	at := now.Truncate(HistoryStep)
	// 时钟被往回调（开机后 NTP 才对上时）：丢掉“将来”的格子，列表才始终按时间升序。
	for len(h.slots) > 0 && h.slots[len(h.slots)-1].at.After(at) {
		h.slots = h.slots[:len(h.slots)-1]
	}
	if len(h.slots) == 0 || h.slots[len(h.slots)-1].at.Before(at) {
		h.slots = append(h.slots, slot{at: at})
	}
	oldest := at.Add(-HistorySpan)
	h.slots = slices.DeleteFunc(h.slots, func(p slot) bool { return p.at.Before(oldest) })

	cur := &h.slots[len(h.slots)-1]
	readable := func(m Metric) bool { return !slices.Contains(s.Unavailable, m) }
	if readable(MetricCPU) {
		cur.cpu.add(s.CPUPercent)
	}
	if readable(MetricMemory) && s.Memory.Total > 0 {
		cur.memory.add(float64(s.Memory.Used) / float64(s.Memory.Total) * 100)
	}
	if readable(MetricNetwork) {
		cur.rx.add(float64(s.RxRate))
		cur.tx.add(float64(s.TxRate))
	}
}

func (h *history) list() []HistoryPoint {
	out := make([]HistoryPoint, 0, len(h.slots))
	for _, p := range h.slots {
		out = append(out, HistoryPoint{
			At:  p.at,
			CPU: p.cpu.avg(), CPUPeak: p.cpu.peak(),
			Memory: p.memory.avg(),
			Rx:     p.rx.avg(), RxPeak: p.rx.peak(),
			Tx: p.tx.avg(),
		})
	}
	return out
}
