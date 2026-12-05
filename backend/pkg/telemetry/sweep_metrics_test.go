package telemetry_test

import (
	"context"
	"testing"
	"time"

	"github.com/stretchr/testify/assert"
	"github.com/stretchr/testify/require"
	"go.opentelemetry.io/otel/attribute"
	sdkmetric "go.opentelemetry.io/otel/sdk/metric"
	"go.opentelemetry.io/otel/sdk/metric/metricdata"

	"github.com/CodeWarrior-debug/perspectize/backend/pkg/telemetry"
)

func collect(t *testing.T, reader sdkmetric.Reader) metricdata.ResourceMetrics {
	t.Helper()
	var rm metricdata.ResourceMetrics
	require.NoError(t, reader.Collect(context.Background(), &rm))
	return rm
}

func find(rm metricdata.ResourceMetrics, name string) (metricdata.Metrics, bool) {
	for _, sm := range rm.ScopeMetrics {
		for _, m := range sm.Metrics {
			if m.Name == name {
				return m, true
			}
		}
	}
	return metricdata.Metrics{}, false
}

// runsByLabel returns source_data.sweep.runs as "trigger/outcome" -> value.
func runsByLabel(t *testing.T, rm metricdata.ResourceMetrics) map[string]int64 {
	t.Helper()
	m, ok := find(rm, "source_data.sweep.runs")
	require.True(t, ok, "source_data.sweep.runs should be present")
	sum, ok := m.Data.(metricdata.Sum[int64])
	require.True(t, ok)
	out := map[string]int64{}
	for _, dp := range sum.DataPoints {
		trigger, _ := dp.Attributes.Value(attribute.Key("trigger"))
		outcome, _ := dp.Attributes.Value(attribute.Key("outcome"))
		out[trigger.AsString()+"/"+outcome.AsString()] = dp.Value
	}
	return out
}

func newSweepMetrics(t *testing.T) (*telemetry.SweepMetrics, sdkmetric.Reader) {
	t.Helper()
	reader := sdkmetric.NewManualReader()
	mp := sdkmetric.NewMeterProvider(sdkmetric.WithReader(reader))
	sm, err := telemetry.NewSweepMetrics(mp.Meter("test"), "schedule", "manual")
	require.NoError(t, err)
	return sm, reader
}

func TestSweepMetrics_AllSeriesExistAtZeroBeforeAnySweep(t *testing.T) {
	// A counter that first appears already at 1 gives increase() == 0 in
	// PromQL, so the first failure would be invisible to the alert.
	_, reader := newSweepMetrics(t)
	rm := collect(t, reader)

	assert.Equal(t, map[string]int64{
		"schedule/success": 0, "schedule/failure": 0,
		"manual/success": 0, "manual/failure": 0,
	}, runsByLabel(t, rm))

	rows, ok := find(rm, "source_data.sweep.rows_cleared")
	require.True(t, ok)
	assert.EqualValues(t, 0, rows.Data.(metricdata.Sum[int64]).DataPoints[0].Value)

	// The last-success gauge reports nothing until a sweep has succeeded, so a
	// fresh process never claims a success it has not seen.
	g, ok := find(rm, "source_data.sweep.last_success")
	if ok {
		assert.Empty(t, g.Data.(metricdata.Gauge[float64]).DataPoints)
	}
}

func TestSweepMetrics_SuccessCountsRowsAndStampsLastSuccess(t *testing.T) {
	sm, reader := newSweepMetrics(t)
	at := time.Date(2026, 12, 6, 8, 0, 3, 0, time.UTC)
	sm.RecordSweep("schedule", true, 7, at)

	rm := collect(t, reader)
	assert.EqualValues(t, 1, runsByLabel(t, rm)["schedule/success"])
	assert.EqualValues(t, 0, runsByLabel(t, rm)["schedule/failure"])

	rows, _ := find(rm, "source_data.sweep.rows_cleared")
	assert.EqualValues(t, 7, rows.Data.(metricdata.Sum[int64]).DataPoints[0].Value)

	g, ok := find(rm, "source_data.sweep.last_success")
	require.True(t, ok)
	dps := g.Data.(metricdata.Gauge[float64]).DataPoints
	require.Len(t, dps, 1)
	assert.Equal(t, float64(at.Unix()), dps[0].Value)
}

func TestSweepMetrics_FailureIsCountedAndDoesNotMoveLastSuccess(t *testing.T) {
	sm, reader := newSweepMetrics(t)
	good := time.Date(2026, 12, 6, 8, 0, 0, 0, time.UTC)
	sm.RecordSweep("schedule", true, 0, good)
	sm.RecordSweep("manual", false, 0, good.Add(24*time.Hour))

	rm := collect(t, reader)
	assert.EqualValues(t, 1, runsByLabel(t, rm)["manual/failure"])

	g, _ := find(rm, "source_data.sweep.last_success")
	dps := g.Data.(metricdata.Gauge[float64]).DataPoints
	require.Len(t, dps, 1)
	assert.Equal(t, float64(good.Unix()), dps[0].Value, "a failed run is not a success")
}
