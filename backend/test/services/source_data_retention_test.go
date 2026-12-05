package services_test

import (
	"context"
	"encoding/json"
	"fmt"
	"net/url"
	"os"
	"testing"
	"time"

	"github.com/CodeWarrior-debug/perspectize/backend/internal/core/domain"
	"github.com/CodeWarrior-debug/perspectize/backend/internal/core/services"
	"github.com/CodeWarrior-debug/perspectize/backend/internal/perf/querycount"
	"github.com/CodeWarrior-debug/perspectize/backend/pkg/database"
	"github.com/stretchr/testify/assert"
	"github.com/stretchr/testify/require"
	"gorm.io/gorm"
)

func TestSourceDataRetention_PurgeRefusesNonAdmins(t *testing.T) {
	s := services.NewSourceDataRetention(nil, nil) // never reaches the database
	for _, actor := range []*domain.AuthenticatedUser{nil, {ID: 1, Role: domain.UserRoleDefault}} {
		_, err := s.Purge(context.Background(), actor, domain.SourceDataTargetYouTubeStatistics, 30)
		assert.ErrorIs(t, err, domain.ErrForbidden)
	}
}

func TestSourceDataRetention_PurgeValidatesArguments(t *testing.T) {
	s := services.NewSourceDataRetention(nil, nil)
	admin := &domain.AuthenticatedUser{ID: 1, Role: domain.UserRoleAdmin}
	_, err := s.Purge(context.Background(), admin, domain.SourceDataTarget("NOPE"), 30)
	assert.ErrorIs(t, err, domain.ErrInvalidInput)
	for _, days := range []int{0, -3} {
		_, err = s.Purge(context.Background(), admin, domain.SourceDataTargetYouTubeStatistics, days)
		assert.ErrorIs(t, err, domain.ErrInvalidInput, "days=%d", days)
	}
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

// Runs the real clearing SQL in a private schema, so it never touches real rows.
func TestSourceDataRetention_PurgeClearsOnlyOldYouTubeCounts(t *testing.T) {
	db := newPrivateContentDB(t)

	now := time.Now().UTC()
	stats := `"statistics":{"viewCount":"9","likeCount":"3"}`
	// fetchedDaysAgo < 0 stores no fetch stamp at all.
	row := func(ct string, fetchedDaysAgo, createdDaysAgo int, withStats bool) int {
		s := ""
		if withStats {
			s = "," + stats
		}
		resp := fmt.Sprintf(`{"items":[{"snippet":{"title":"x"}%s}],"perspectizeFetchedAt":"%s"}`,
			s, now.AddDate(0, 0, -fetchedDaysAgo).Format(time.RFC3339))
		if fetchedDaysAgo < 0 {
			resp = fmt.Sprintf(`{"items":[{"snippet":{"title":"x"}%s}]}`, s)
		}
		var id int
		require.NoError(t, db.Raw(`INSERT INTO content (content_type, response, created_at, updated_at)
			VALUES (?, ?::jsonb, ?, ?) RETURNING id`, ct, resp, now.AddDate(0, 0, -createdDaysAgo), now.AddDate(0, 0, -1)).Scan(&id).Error)
		return id
	}
	old := row("youtube_video", 40, 100, true)
	fresh := row("youtube_video", 5, 100, true)         // old row, recently refreshed
	unstampedOld := row("youtube_video", -1, 100, true) // ages from created_at
	unstampedNew := row("youtube_video", -1, 3, true)
	movie := row("movie", 40, 100, true)
	cleared := row("youtube_video", 40, 100, false)

	svc := services.NewSourceDataRetention(db, nil)
	counter := querycount.Attach(t, db)
	adminUser := &domain.AuthenticatedUser{ID: 1, Role: domain.UserRoleAdmin}
	n, err := svc.Purge(context.Background(), adminUser, domain.SourceDataTargetYouTubeStatistics, 30)
	require.NoError(t, err)
	assert.EqualValues(t, 2, n, "the stale stamped row and the stale unstamped row")
	counter.AssertExactly(t, 1) // one UPDATE, however many rows qualify

	hasStats := func(id int) bool {
		var ok bool
		require.NoError(t, db.Raw(`SELECT response #> '{items,0,statistics}' IS NOT NULL FROM content WHERE id = ?`, id).Scan(&ok).Error)
		return ok
	}
	assert.False(t, hasStats(old))
	assert.True(t, hasStats(fresh))
	assert.False(t, hasStats(unstampedOld))
	assert.True(t, hasStats(unstampedNew))
	assert.True(t, hasStats(movie), "other content types are untouched")
	assert.False(t, hasStats(cleared))

	var title string
	require.NoError(t, db.Raw(`SELECT response->'items'->0->'snippet'->>'title' FROM content WHERE id = ?`, old).Scan(&title).Error)
	assert.Equal(t, "x", title, "only the counts go; the rest of the response stays")

	var updated time.Time
	require.NoError(t, db.Raw(`SELECT updated_at FROM content WHERE id = ?`, old).Scan(&updated).Error)
	assert.WithinDuration(t, now.AddDate(0, 0, -1), updated, time.Minute, "a clear is not a refresh")

	again, err := svc.Purge(context.Background(), adminUser, domain.SourceDataTargetYouTubeStatistics, 30)
	require.NoError(t, err)
	assert.EqualValues(t, 0, again, "running it twice changes nothing")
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

	svc := services.NewSourceDataRetention(db, nil)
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
