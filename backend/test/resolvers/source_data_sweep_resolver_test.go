package resolvers_test

import (
	"context"
	"errors"
	"testing"

	"github.com/CodeWarrior-debug/perspectize/backend/internal/adapters/auth"
	"github.com/CodeWarrior-debug/perspectize/backend/internal/adapters/graphql/resolvers"
	"github.com/CodeWarrior-debug/perspectize/backend/internal/core/domain"
	"github.com/stretchr/testify/assert"
	"github.com/stretchr/testify/require"
)

// fakeSourceData stands in for the retention service behind runSourceDataSweep.
type fakeSourceData struct {
	res   domain.SourceDataSweepResult
	err   error
	calls int
	actor *domain.AuthenticatedUser
}

func (f *fakeSourceData) Purge(context.Context, *domain.AuthenticatedUser, domain.SourceDataTarget, int) (int64, error) {
	return 0, nil
}

func (f *fakeSourceData) RunSweep(_ context.Context, actor *domain.AuthenticatedUser) (domain.SourceDataSweepResult, error) {
	f.calls++
	f.actor = actor
	return f.res, f.err
}

func TestRunSourceDataSweep_RequiresSignIn(t *testing.T) {
	fake := &fakeSourceData{}
	r := &resolvers.Resolver{SourceData: fake}
	_, err := r.Mutation().RunSourceDataSweep(context.Background())
	require.Error(t, err)
	assert.Zero(t, fake.calls)
}

func TestRunSourceDataSweep_NotConfigured(t *testing.T) {
	r := &resolvers.Resolver{}
	ctx := auth.WithAuthenticatedUser(context.Background(), &domain.AuthenticatedUser{ID: 1, Role: domain.UserRoleAdmin})
	_, err := r.Mutation().RunSourceDataSweep(ctx)
	require.Error(t, err)
	assert.Contains(t, err.Error(), "not configured")
}

func TestRunSourceDataSweep_ReturnsTheResultForAnAdmin(t *testing.T) {
	fake := &fakeSourceData{res: domain.SourceDataSweepResult{RowsCleared: 12, MaxAgeDays: 28}}
	r := &resolvers.Resolver{SourceData: fake}
	admin := &domain.AuthenticatedUser{ID: 7, Role: domain.UserRoleAdmin}
	ctx := auth.WithAuthenticatedUser(context.Background(), admin)

	got, err := r.Mutation().RunSourceDataSweep(ctx)
	require.NoError(t, err)
	assert.Equal(t, 12, got.RowsCleared)
	assert.Equal(t, 28, got.MaxAgeDays)
	assert.Equal(t, admin, fake.actor, "the actor comes from the request context, not from client input")
}

func TestRunSourceDataSweep_ForbiddenPassesThrough(t *testing.T) {
	fake := &fakeSourceData{err: domain.ErrForbidden}
	r := &resolvers.Resolver{SourceData: fake}
	ctx := auth.WithAuthenticatedUser(context.Background(), &domain.AuthenticatedUser{ID: 2, Role: domain.UserRoleDefault})

	_, err := r.Mutation().RunSourceDataSweep(ctx)
	assert.ErrorIs(t, err, domain.ErrForbidden)
}

func TestRunSourceDataSweep_InternalErrorsAreNotLeakedToTheClient(t *testing.T) {
	fake := &fakeSourceData{err: errors.New("pq: password authentication failed for user neondb_owner")}
	r := &resolvers.Resolver{SourceData: fake}
	ctx := auth.WithAuthenticatedUser(context.Background(), &domain.AuthenticatedUser{ID: 1, Role: domain.UserRoleAdmin})

	_, err := r.Mutation().RunSourceDataSweep(ctx)
	require.Error(t, err)
	assert.NotContains(t, err.Error(), "neondb_owner")
	assert.Contains(t, err.Error(), "failed to run source data sweep")
}
