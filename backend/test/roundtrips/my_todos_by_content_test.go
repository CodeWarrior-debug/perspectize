package roundtrips

import (
	"context"
	"testing"

	"github.com/stretchr/testify/require"

	"github.com/CodeWarrior-debug/perspectize/backend/internal/adapters/repositories/postgres"
	"github.com/CodeWarrior-debug/perspectize/backend/internal/core/domain"
)

const myTodosByContentRoundTripQuery = `query($ids: [IntID!]!) {
  myTodosByContent(contentIds: $ids) { id content { id } }
}`

// TestMyTodosByContentRoundTrips pins two statements for the batch: one SELECT
// for the viewer's todos and one batched ContentByID SELECT for their content.
func TestMyTodosByContentRoundTrips(t *testing.T) {
	h := newHarness(t)
	owner, token := h.user("my-todos")
	h.warm(token)

	ctx := context.Background()
	todos := postgres.NewGormUserTodoRepository(h.db)
	actionID := presetActionID(t, h, "consume")
	name := "plan"
	var ids []any
	for i := 0; i < 5; i++ {
		contentID := h.content(owner, "my-todos-seed")
		_, err := todos.Create(ctx, &domain.UserTodo{
			UserID:    owner,
			ContentID: &contentID,
			Name:      &name,
			ActionID:  actionID,
			Status:    domain.UserTodoStatusNotStarted,
			Privacy:   domain.PrivacyPublic,
		})
		require.NoError(t, err)
		ids = append(ids, contentID)
	}

	data := h.roundTrips(2, token, myTodosByContentRoundTripQuery, map[string]any{"ids": ids})
	require.Contains(t, string(data["myTodosByContent"]), `"id"`)
}
