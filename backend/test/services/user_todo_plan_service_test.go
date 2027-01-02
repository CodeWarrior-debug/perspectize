package services_test

import (
	"context"
	"testing"

	"github.com/CodeWarrior-debug/perspectize/backend/internal/core/domain"
	"github.com/CodeWarrior-debug/perspectize/backend/internal/core/ports/repositories"
	"github.com/CodeWarrior-debug/perspectize/backend/internal/core/services"
	"github.com/stretchr/testify/assert"
	"github.com/stretchr/testify/require"
)

// planOwnedRepo records ListOwnedByContentIDs calls and answers with the rows
// it was given, whatever the owner: the service must not add a privacy filter
// that hides the owner's own PRIVATE rows, and must not reach the repository
// for a signed-out caller.
type planOwnedRepo struct {
	repositories.UserTodoRepository
	calls  int
	owner  int
	ids    []int
	result []*domain.UserTodo
}

func (r *planOwnedRepo) ListOwnedByContentIDs(_ context.Context, ownerID int, contentIDs []int) ([]*domain.UserTodo, error) {
	r.calls++
	r.owner = ownerID
	r.ids = contentIDs
	return r.result, nil
}

func planIntPtr(n int) *int { return &n }

func TestListOwnedByContentIDs_OwnerSeesPrivateRows(t *testing.T) {
	private := &domain.UserTodo{ID: 1, UserID: 7, ContentID: planIntPtr(11), Privacy: domain.PrivacyPrivate}
	repo := &planOwnedRepo{result: []*domain.UserTodo{private}}
	svc := services.NewUserTodoService(repo, nil, nil)

	got, err := svc.ListOwnedByContentIDs(context.Background(), 7, []int{11, 0, -3, 11})
	require.NoError(t, err)
	assert.Equal(t, []*domain.UserTodo{private}, got)
	assert.Equal(t, 1, repo.calls)
	assert.Equal(t, 7, repo.owner)
	assert.Equal(t, []int{11, 11}, repo.ids, "non-positive ids are dropped before the query")
}

func TestListOwnedByContentIDs_SignedOutOrEmptyNeverQueries(t *testing.T) {
	cases := []struct {
		name    string
		ownerID int
		ids     []int
	}{
		{name: "signed out", ownerID: 0, ids: []int{11}},
		{name: "empty batch", ownerID: 7, ids: nil},
		{name: "only invalid ids", ownerID: 7, ids: []int{0, -1}},
	}
	for _, tc := range cases {
		t.Run(tc.name, func(t *testing.T) {
			repo := &planOwnedRepo{}
			svc := services.NewUserTodoService(repo, nil, nil)

			got, err := svc.ListOwnedByContentIDs(context.Background(), tc.ownerID, tc.ids)
			require.NoError(t, err)
			assert.Empty(t, got)
			assert.Equal(t, 0, repo.calls)
		})
	}
}
