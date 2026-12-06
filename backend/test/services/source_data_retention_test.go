package services_test

import (
	"context"
	"errors"
	"testing"
	"time"

	"github.com/CodeWarrior-debug/perspectize/backend/internal/core/domain"
	"github.com/CodeWarrior-debug/perspectize/backend/internal/core/services"
	"github.com/stretchr/testify/assert"
	"github.com/stretchr/testify/require"
)

// fakeSourceDataRepo records what the service asks the repository to clear.
type fakeSourceDataRepo struct {
	calls []fakeClearCall
	rows  int64
	err   error
}

type fakeClearCall struct {
	target domain.SourceDataTarget
	cutoff time.Time
}

func (f *fakeSourceDataRepo) ClearOlderThan(_ context.Context, target domain.SourceDataTarget, cutoff time.Time) (int64, error) {
	f.calls = append(f.calls, fakeClearCall{target, cutoff})
	return f.rows, f.err
}

func TestSourceDataRetention_PurgeRefusesNonAdmins(t *testing.T) {
	repo := &fakeSourceDataRepo{}
	s := services.NewSourceDataRetention(repo)
	for _, actor := range []*domain.AuthenticatedUser{nil, {ID: 1, Role: domain.UserRoleDefault}} {
		_, err := s.Purge(context.Background(), actor, domain.SourceDataTargetYouTubeStatistics, 30)
		assert.ErrorIs(t, err, domain.ErrForbidden)
	}
	assert.Empty(t, repo.calls, "a refused request never reaches the repository")
}

func TestSourceDataRetention_PurgeValidatesArguments(t *testing.T) {
	repo := &fakeSourceDataRepo{}
	s := services.NewSourceDataRetention(repo)
	admin := &domain.AuthenticatedUser{ID: 1, Role: domain.UserRoleAdmin}
	_, err := s.Purge(context.Background(), admin, domain.SourceDataTarget("NOPE"), 30)
	assert.ErrorIs(t, err, domain.ErrInvalidInput)
	for _, days := range []int{0, -3} {
		_, err = s.Purge(context.Background(), admin, domain.SourceDataTargetYouTubeStatistics, days)
		assert.ErrorIs(t, err, domain.ErrInvalidInput, "days=%d", days)
	}
	assert.Empty(t, repo.calls)
}

func TestSourceDataRetention_PurgeClearsEverythingOlderThanTheGivenDays(t *testing.T) {
	repo := &fakeSourceDataRepo{rows: 4}
	s := services.NewSourceDataRetention(repo)
	admin := &domain.AuthenticatedUser{ID: 1, Role: domain.UserRoleAdmin}

	n, err := s.Purge(context.Background(), admin, domain.SourceDataTargetYouTubeStatistics, 30)

	require.NoError(t, err)
	assert.EqualValues(t, 4, n)
	require.Len(t, repo.calls, 1)
	assert.Equal(t, domain.SourceDataTargetYouTubeStatistics, repo.calls[0].target)
	want := time.Now().Add(-30 * 24 * time.Hour)
	assert.WithinDuration(t, want, repo.calls[0].cutoff, time.Minute)
}

func TestSourceDataRetention_PurgePassesRepositoryErrorsThrough(t *testing.T) {
	boom := errors.New("connection reset")
	s := services.NewSourceDataRetention(&fakeSourceDataRepo{err: boom})
	admin := &domain.AuthenticatedUser{ID: 1, Role: domain.UserRoleAdmin}

	_, err := s.Purge(context.Background(), admin, domain.SourceDataTargetYouTubeStatistics, 30)

	assert.ErrorIs(t, err, boom)
}
