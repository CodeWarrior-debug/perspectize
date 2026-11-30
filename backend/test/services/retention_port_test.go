package services_test

import (
	"context"
	"errors"
	"testing"

	"github.com/CodeWarrior-debug/perspectize/backend/internal/core/services"
	"github.com/stretchr/testify/assert"
	"github.com/stretchr/testify/require"
)

// recordingPruner is a MessageRetentionRepository that records each prune call.
type recordingPruner struct {
	calls []int
	n     int64
	err   error
}

func (p *recordingPruner) PruneToNewest(_ context.Context, keep int) (int64, error) {
	p.calls = append(p.calls, keep)
	return p.n, p.err
}

func TestRetentionSweeper_DisabledNeverReachesTheRepository(t *testing.T) {
	p := &recordingPruner{n: 5}
	sw := services.NewRetentionSweeper(p, 0, 0)
	deleted, err := sw.SweepOnce(context.Background())
	require.NoError(t, err)
	assert.Zero(t, deleted)
	assert.Empty(t, p.calls, "a disabled sweep must not issue a prune")
}

func TestRetentionSweeper_ForwardsMaxPerThreadAndReturnsDeletedCount(t *testing.T) {
	p := &recordingPruner{n: 7}
	sw := services.NewRetentionSweeper(p, 10, 0)
	deleted, err := sw.SweepOnce(context.Background())
	require.NoError(t, err)
	assert.Equal(t, int64(7), deleted)
	assert.Equal(t, []int{10}, p.calls)
}

func TestRetentionSweeper_PropagatesRepositoryError(t *testing.T) {
	boom := errors.New("boom")
	sw := services.NewRetentionSweeper(&recordingPruner{err: boom}, 3, 0)
	deleted, err := sw.SweepOnce(context.Background())
	require.ErrorIs(t, err, boom)
	assert.Zero(t, deleted)
}
