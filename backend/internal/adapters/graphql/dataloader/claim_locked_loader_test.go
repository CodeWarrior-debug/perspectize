package dataloader

import (
	"context"
	"sync"
	"sync/atomic"
	"testing"

	"github.com/stretchr/testify/assert"
	"github.com/stretchr/testify/require"

	portservices "github.com/CodeWarrior-debug/perspectize/backend/internal/core/ports/services"
)

type countingLockService struct {
	portservices.ContentService // nil: any other method panics
	calls                       atomic.Int32
	lastIDs                     []int
	mu                          sync.Mutex
}

// LockedClaimIDs reports only the locked IDs, as the service does: unlocked
// claims are absent from the map.
func (s *countingLockService) LockedClaimIDs(_ context.Context, ids []int) (map[int]bool, error) {
	s.calls.Add(1)
	s.mu.Lock()
	s.lastIDs = append([]int(nil), ids...)
	s.mu.Unlock()
	locked := map[int]bool{}
	for _, id := range ids {
		if id%2 == 0 {
			locked[id] = true
		}
	}
	return locked, nil
}

func TestClaimLockedLoader_BatchesConcurrentLoadsIntoOneServiceCall(t *testing.T) {
	svc := &countingLockService{}
	loaders := NewLoaders(Services{Content: svc})

	const n = 50
	var wg sync.WaitGroup
	for id := 1; id <= n; id++ {
		wg.Add(1)
		go func(id int) {
			defer wg.Done()
			locked, err := loaders.ClaimLockedByID.Load(context.Background(), id)
			assert.NoError(t, err)
			assert.Equal(t, id%2 == 0, locked, "an unlocked claim loads as false, not as an error")
		}(id)
	}
	wg.Wait()

	assert.EqualValues(t, 1, svc.calls.Load(), "N isLocked loads must be one service call")
	assert.Len(t, svc.lastIDs, n)
}

func TestClaimLockedLoader_RepeatedKeyIsFetchedOnce(t *testing.T) {
	svc := &countingLockService{}
	loaders := NewLoaders(Services{Content: svc})
	ctx := context.Background()

	for i := 0; i < 5; i++ {
		locked, err := loaders.ClaimLockedByID.Load(ctx, 4)
		require.NoError(t, err)
		assert.True(t, locked)
	}
	assert.EqualValues(t, 1, svc.calls.Load())
}
