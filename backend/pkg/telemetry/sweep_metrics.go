package telemetry

import (
	"context"
	"fmt"
	"sync/atomic"
	"time"

	"go.opentelemetry.io/otel/attribute"
	"go.opentelemetry.io/otel/metric"
)

// SweepMetrics records the outcome of the source-data sweep so Grafana can
// alert on a failed or missing run. It implements services.SweepRecorder.
//
// Instruments (Prometheus names in parentheses):
//   - source_data.sweep.runs, labelled trigger and outcome
//     (source_data_sweep_runs_total)
//   - source_data.sweep.rows_cleared (source_data_sweep_rows_cleared_total)
//   - source_data.sweep.last_success, Unix seconds of the latest successful run
//     (source_data_sweep_last_success_seconds). It is absent until this process
//     has seen a success; alert queries read it over a multi-day range so a
//     restart does not lose it.
//
// Attribute values are fixed constants, so cardinality is trigger x outcome.
type SweepMetrics struct {
	runs        metric.Int64Counter
	rowsCleared metric.Int64Counter
	lastSuccess atomic.Int64 // Unix seconds; 0 until the first success
}

// NewSweepMetrics creates the instruments on m. triggers names every trigger
// value RecordSweep will be called with; each is created at zero for both
// outcomes at startup. A counter that first appears already at 1 would give a
// PromQL increase() of 0, so the first failure of the first day would go
// unseen without this.
func NewSweepMetrics(m metric.Meter, triggers ...string) (*SweepMetrics, error) {
	runs, err := m.Int64Counter(
		"source_data.sweep.runs",
		metric.WithUnit("{run}"),
		metric.WithDescription("Source-data sweep runs, by trigger (schedule|manual) and outcome (success|failure)."),
	)
	if err != nil {
		return nil, fmt.Errorf("telemetry: creating source_data.sweep.runs: %w", err)
	}
	rows, err := m.Int64Counter(
		"source_data.sweep.rows_cleared",
		metric.WithUnit("{row}"),
		metric.WithDescription("Rows whose stored source counts the sweep cleared."),
	)
	if err != nil {
		return nil, fmt.Errorf("telemetry: creating source_data.sweep.rows_cleared: %w", err)
	}
	s := &SweepMetrics{runs: runs, rowsCleared: rows}

	gauge, err := m.Float64ObservableGauge(
		"source_data.sweep.last_success",
		metric.WithUnit("s"),
		metric.WithDescription("Unix time of the latest successful source-data sweep in this process."),
	)
	if err != nil {
		return nil, fmt.Errorf("telemetry: creating source_data.sweep.last_success: %w", err)
	}
	if _, err := m.RegisterCallback(func(_ context.Context, o metric.Observer) error {
		if at := s.lastSuccess.Load(); at > 0 {
			o.ObserveFloat64(gauge, float64(at))
		}
		return nil
	}, gauge); err != nil {
		return nil, fmt.Errorf("telemetry: registering source_data.sweep.last_success callback: %w", err)
	}

	ctx := context.Background()
	for _, trigger := range triggers {
		for _, outcome := range []string{"success", "failure"} {
			runs.Add(ctx, 0, metric.WithAttributes(runAttrs(trigger, outcome)...))
		}
	}
	rows.Add(ctx, 0)
	return s, nil
}

// RecordSweep records one finished sweep.
func (s *SweepMetrics) RecordSweep(trigger string, ok bool, rowsCleared int64, at time.Time) {
	ctx := context.Background()
	outcome := "failure"
	if ok {
		outcome = "success"
		s.lastSuccess.Store(at.Unix())
	}
	s.runs.Add(ctx, 1, metric.WithAttributes(runAttrs(trigger, outcome)...))
	if rowsCleared > 0 {
		s.rowsCleared.Add(ctx, rowsCleared)
	}
}

func runAttrs(trigger, outcome string) []attribute.KeyValue {
	return []attribute.KeyValue{
		attribute.String("trigger", trigger),
		attribute.String("outcome", outcome),
	}
}
