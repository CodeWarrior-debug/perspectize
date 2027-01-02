package telemetry_test

import (
	"context"
	"errors"
	"testing"
	"time"

	"github.com/stretchr/testify/assert"

	"github.com/CodeWarrior-debug/perspectize/backend/pkg/telemetry"
)

func TestShutdownAll_SlowProviderLeavesOthersTheirBudget(t *testing.T) {
	ctx, cancel := context.WithTimeout(context.Background(), 200*time.Millisecond)
	defer cancel()

	// A provider whose export never completes: it holds on until the deadline.
	slow := func(ctx context.Context) error {
		<-ctx.Done()
		return ctx.Err()
	}
	var metricsCtxErr, logsCtxErr error
	metrics := func(ctx context.Context) error {
		metricsCtxErr = ctx.Err()
		return nil
	}
	logs := func(ctx context.Context) error {
		logsCtxErr = ctx.Err()
		return nil
	}

	err := telemetry.ShutdownAll(ctx, slow, metrics, logs)

	assert.NoError(t, metricsCtxErr, "metrics shutdown started after the deadline")
	assert.NoError(t, logsCtxErr, "log shutdown started after the deadline")
	assert.ErrorIs(t, err, context.DeadlineExceeded)
}

func TestShutdownAll_JoinsEveryError(t *testing.T) {
	first := errors.New("first")
	second := errors.New("second")

	err := telemetry.ShutdownAll(context.Background(),
		func(context.Context) error { return first },
		func(context.Context) error { return nil },
		func(context.Context) error { return second },
	)

	assert.ErrorIs(t, err, first)
	assert.ErrorIs(t, err, second)
}
