package services_test

import (
	"context"
	"encoding/json"
	"errors"
	"fmt"
	"net/url"
	"os"
	"testing"
	"time"

	"github.com/CodeWarrior-debug/perspectize/backend/internal/adapters/repositories/postgres"
	"github.com/CodeWarrior-debug/perspectize/backend/internal/core/domain"
	"github.com/CodeWarrior-debug/perspectize/backend/internal/core/services"
	"github.com/CodeWarrior-debug/perspectize/backend/pkg/database"
	"github.com/stretchr/testify/assert"
	"github.com/stretchr/testify/require"
	"gorm.io/gorm"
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
	s := services.NewSourceDataRetention(repo, nil)
	for _, actor := range []*domain.AuthenticatedUser{nil, {ID: 1, Role: domain.UserRoleDefault}} {
		_, err := s.Purge(context.Background(), actor, domain.SourceDataTargetYouTubeStatistics, 30)
		assert.ErrorIs(t, err, domain.ErrForbidden)
	}
	assert.Empty(t, repo.calls, "a refused request never reaches the repository")
}

func TestSourceDataRetention_PurgeValidatesArguments(t *testing.T) {
	repo := &fakeSourceDataRepo{}
	s := services.NewSourceDataRetention(repo, nil)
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
	s := services.NewSourceDataRetention(repo, nil)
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
	s := services.NewSourceDataRetention(&fakeSourceDataRepo{err: boom}, nil)
	admin := &domain.AuthenticatedUser{ID: 1, Role: domain.UserRoleAdmin}

	_, err := s.Purge(context.Background(), admin, domain.SourceDataTargetYouTubeStatistics, 30)

	assert.ErrorIs(t, err, boom)
}

// newPrivateContentDB returns a connection whose search_path is a fresh private
// schema holding a minimal content table, so a test never touches real rows.
// It skips without DATABASE_URL.
func newPrivateContentDB(t *testing.T) *gorm.DB {
	t.Helper()
	dsn := os.Getenv("DATABASE_URL")
	if dsn == "" {
		t.Skip("Skipping - PostgreSQL not available")
	}
	schema := fmt.Sprintf("sdr_test_%d", time.Now().UnixNano())
	admin, err := database.ConnectGORM(dsn, database.DefaultPoolConfig())
	if err != nil {
		t.Skip("Skipping - PostgreSQL not available")
	}
	require.NoError(t, admin.Exec("CREATE SCHEMA "+schema).Error)
	t.Cleanup(func() { admin.Exec("DROP SCHEMA " + schema + " CASCADE") })

	u, err := url.Parse(dsn)
	require.NoError(t, err)
	q := u.Query()
	q.Set("search_path", schema)
	u.RawQuery = q.Encode()
	db, err := database.ConnectGORM(u.String(), database.DefaultPoolConfig())
	require.NoError(t, err)
	require.NoError(t, db.Exec(`CREATE TABLE content (
		id serial PRIMARY KEY, content_type text NOT NULL, response jsonb,
		created_at timestamptz NOT NULL DEFAULT now(), updated_at timestamptz NOT NULL DEFAULT now())`).Error)
	return db
}

// The promise: counts are shown for at least 28 full days, then hidden at once
// and deleted by the next sweep. Rows are placed on both sides of the boundary
// and the sweep (SQL) and the read path (Go) must agree on every one.
func TestSourceDataRetention_SweepKeepsCountsUntil28FullDaysHavePassed(t *testing.T) {
	db := newPrivateContentDB(t)
	withMaxAgeDays(t, domain.DefaultSourceDataMaxAgeDays)

	now := time.Now().UTC()
	const day = 24 * time.Hour
	cases := []struct {
		name       string
		fetchedAgo time.Duration
		keep       bool
	}{
		{"just fetched", time.Hour, true},
		{"27 days 23 hours", 27*day + 23*time.Hour, true},
		{"a minute short of 28 days", 28*day - time.Minute, true},
		{"a minute past 28 days", 28*day + time.Minute, false},
		{"28 days 23 hours (waiting for tomorrow's sweep, but already hidden)", 28*day + 23*time.Hour, false},
		{"29 days 23 hours (one missed night, still gone before day 30)", 29*day + 23*time.Hour, false},
	}

	type seeded struct {
		id       int
		response json.RawMessage
	}
	rows := make([]seeded, len(cases))
	for i, c := range cases {
		resp := fmt.Sprintf(`{"items":[{"snippet":{"title":"x"},"statistics":{"viewCount":"9"}}],"perspectizeFetchedAt":"%s"}`,
			now.Add(-c.fetchedAgo).Format(time.RFC3339))
		require.NoError(t, db.Raw(`INSERT INTO content (content_type, response, created_at)
			VALUES ('youtube_video', ?::jsonb, ?) RETURNING id`, resp, now.AddDate(0, 0, -200)).Scan(&rows[i].id).Error)
		rows[i].response = json.RawMessage(resp)
	}

	// The read path hides exactly the rows the sweep is about to delete.
	for i, c := range cases {
		hidden := domain.YouTubeStatisticsExpired(rows[i].response, now.AddDate(0, 0, -200), now, domain.SourceDataMaxAge())
		assert.Equal(t, !c.keep, hidden, "read path: %s", c.name)
	}

	svc := services.NewSourceDataRetention(postgres.NewGormSourceDataRepository(db), nil)
	res, err := svc.Sweep(context.Background(), services.SweepTriggerSchedule)
	require.NoError(t, err)
	assert.Equal(t, 28, res.MaxAgeDays)
	assert.EqualValues(t, 3, res.RowsCleared, "the three rows past 28 days")

	for i, c := range cases {
		var has bool
		require.NoError(t, db.Raw(`SELECT response #> '{items,0,statistics}' IS NOT NULL FROM content WHERE id = ?`, rows[i].id).Scan(&has).Error)
		assert.Equal(t, c.keep, has, "sweep: %s", c.name)
	}

	again, err := svc.Sweep(context.Background(), services.SweepTriggerSchedule)
	require.NoError(t, err)
	assert.EqualValues(t, 0, again.RowsCleared, "a second run the same night changes nothing")
}
