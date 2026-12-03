package dataloader

// Call-count and owner-isolation guards for the owned-todo loader that backs
// Content.myTodos: N rows resolve in ONE service call, and a todo only ever
// reaches the user who holds it.

import (
	"context"
	"sync"
	"sync/atomic"
	"testing"

	"github.com/stretchr/testify/assert"
	"github.com/stretchr/testify/require"

	"github.com/CodeWarrior-debug/perspectize/backend/internal/core/domain"
	portservices "github.com/CodeWarrior-debug/perspectize/backend/internal/core/ports/services"
)

// fakeOwnedTodoService answers ListOwnedByContentIDs. It deliberately ignores
// the owner and returns every todo on the requested rows, so the loader's own
// owner check is what keeps another user's todo out of a result.
type fakeOwnedTodoService struct {
	portservices.UserTodoService
	calls atomic.Int32

	mu     sync.Mutex
	owners []int // the owner each call was made for
}

// Todos: 1 and 2 belong to user 7 (content 11 and 12); 3 belongs to user 8 on content 11.
var ownedTodoRows = []*domain.UserTodo{
	{ID: 1, UserID: 7, ContentID: planIntPtr(11), ActionID: 1, Status: domain.UserTodoStatusNotStarted, Privacy: domain.PrivacyPublic},
	{ID: 2, UserID: 7, ContentID: planIntPtr(12), ActionID: 1, Status: domain.UserTodoStatusDone, Privacy: domain.PrivacyPrivate},
	{ID: 3, UserID: 8, ContentID: planIntPtr(11), ActionID: 1, Status: domain.UserTodoStatusInProgress, Privacy: domain.PrivacyPrivate},
}

func (f *fakeOwnedTodoService) ListOwnedByContentIDs(_ context.Context, ownerID int, contentIDs []int) ([]*domain.UserTodo, error) {
	f.calls.Add(1)
	f.mu.Lock()
	f.owners = append(f.owners, ownerID)
	f.mu.Unlock()

	var out []*domain.UserTodo
	for _, t := range ownedTodoRows {
		if planHasID(contentIDs, *t.ContentID) {
			out = append(out, t)
		}
	}
	return out, nil
}

func planIntPtr(n int) *int { return &n }

func planHasID(ids []int, want int) bool {
	for _, id := range ids {
		if id == want {
			return true
		}
	}
	return false
}

// Fifty concurrent loads (one per content row, one viewer) make ONE service call.
func TestOwnedTodosLoader_BatchesRowsIntoOneServiceCall(t *testing.T) {
	svc := &fakeOwnedTodoService{}
	loaders := NewLoaders(Services{UserTodo: svc})

	const n = 50
	var wg sync.WaitGroup
	for id := 1; id <= n; id++ {
		wg.Add(1)
		go func(contentID int) {
			defer wg.Done()
			_, err := loaders.OwnedTodosByContent.Load(context.Background(), OwnedTodosKey{UserID: 7, ContentID: contentID})
			assert.NoError(t, err)
		}(id)
	}
	wg.Wait()

	assert.Equal(t, int32(1), svc.calls.Load())
	assert.Equal(t, []int{7}, svc.owners)
}

// Viewer 7 and viewer 8 both load content 11. Each sees only their own todo.
func TestOwnedTodosLoader_NeverReturnsAnotherOwnersTodo(t *testing.T) {
	svc := &fakeOwnedTodoService{}
	loaders := NewLoaders(Services{UserTodo: svc})
	ctx := context.Background()

	mine, err := loaders.OwnedTodosByContent.Load(ctx, OwnedTodosKey{UserID: 7, ContentID: 11})
	require.NoError(t, err)
	require.Len(t, mine, 1)
	assert.Equal(t, 1, mine[0].ID)

	theirs, err := loaders.OwnedTodosByContent.Load(ctx, OwnedTodosKey{UserID: 8, ContentID: 11})
	require.NoError(t, err)
	require.Len(t, theirs, 1)
	assert.Equal(t, 3, theirs[0].ID)
}

// A signed-out key (user 0) resolves to no todos and never reaches the service.
// A key with no rows resolves to an empty slice, not not-found.
func TestOwnedTodosLoader_SignedOutAndEmptyKeys(t *testing.T) {
	svc := &fakeOwnedTodoService{}
	loaders := NewLoaders(Services{UserTodo: svc})
	ctx := context.Background()

	anon, err := loaders.OwnedTodosByContent.Load(ctx, OwnedTodosKey{UserID: 0, ContentID: 11})
	require.NoError(t, err)
	assert.Empty(t, anon)
	assert.Equal(t, int32(0), svc.calls.Load())

	none, err := loaders.OwnedTodosByContent.Load(ctx, OwnedTodosKey{UserID: 7, ContentID: 999})
	require.NoError(t, err)
	assert.NotNil(t, none)
	assert.Empty(t, none)
}
