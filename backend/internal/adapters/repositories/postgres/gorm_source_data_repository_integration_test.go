package postgres

// Run against the local throwaway testdb only: the connection goes through
// openLocalUserTodoTestDB's guard (see gorm_user_todo_integration_test.go), then
// the test works in a private schema holding a minimal content table, so it
// never touches real rows.

import (
	"context"
	"fmt"
	"net/url"
	"os"
	"testing"
	"time"

	"github.com/CodeWarrior-debug/perspectize/backend/internal/core/domain"
	"github.com/CodeWarrior-debug/perspectize/backend/internal/perf/querycount"
	"github.com/stretchr/testify/assert"
	"github.com/stretchr/testify/require"
	gormpg "gorm.io/driver/postgres"
	"gorm.io/gorm"
	"gorm.io/gorm/logger"
)

// newSourceDataTestDB returns a connection whose search_path is a private schema
// containing only a content table with the columns the sweep reads.
func newSourceDataTestDB(t *testing.T) *gorm.DB {
	t.Helper()
	admin := openLocalUserTodoTestDB(t)
	schema := fmt.Sprintf("sdr_test_%d", time.Now().UnixNano())
	require.NoError(t, admin.Exec("CREATE SCHEMA "+schema).Error)
	t.Cleanup(func() { admin.Exec("DROP SCHEMA " + schema + " CASCADE") })

	u, err := url.Parse(os.Getenv("DATABASE_URL"))
	require.NoError(t, err)
	q := u.Query()
	q.Set("search_path", schema)
	u.RawQuery = q.Encode()
	db, err := gorm.Open(gormpg.Open(u.String()), &gorm.Config{
		SkipDefaultTransaction: true,
		Logger:                 logger.Default.LogMode(logger.Silent),
	})
	require.NoError(t, err)
	sqlDB, err := db.DB()
	require.NoError(t, err)
	t.Cleanup(func() { _ = sqlDB.Close() })

	require.NoError(t, db.Exec(`CREATE TABLE content (
		id serial PRIMARY KEY, content_type text NOT NULL, response jsonb,
		created_at timestamptz NOT NULL DEFAULT now(), updated_at timestamptz NOT NULL DEFAULT now())`).Error)
	return db
}

func TestGormSourceDataRepositoryIntegration_ClearsOnlyOldYouTubeCounts(t *testing.T) {
	db := newSourceDataTestDB(t)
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
	legacyType := row("", 40, 100, true) // rows from before the type was filled in
	movie := row("movie", 40, 100, true)
	cleared := row("youtube_video", 40, 100, false)

	repo := NewGormSourceDataRepository(db)
	counter := querycount.Attach(t, db)
	cutoff := now.AddDate(0, 0, -30)
	n, err := repo.ClearOlderThan(context.Background(), domain.SourceDataTargetYouTubeStatistics, cutoff)
	require.NoError(t, err)
	assert.EqualValues(t, 3, n, "the stale stamped row, the stale unstamped row and the stale legacy-type row")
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
	assert.False(t, hasStats(legacyType))
	assert.True(t, hasStats(movie), "other content types are untouched")
	assert.False(t, hasStats(cleared))

	var title string
	require.NoError(t, db.Raw(`SELECT response->'items'->0->'snippet'->>'title' FROM content WHERE id = ?`, old).Scan(&title).Error)
	assert.Equal(t, "x", title, "only the counts go; the rest of the response stays")

	var updated time.Time
	require.NoError(t, db.Raw(`SELECT updated_at FROM content WHERE id = ?`, old).Scan(&updated).Error)
	assert.WithinDuration(t, now.AddDate(0, 0, -1), updated, time.Minute, "a clear is not a refresh")

	again, err := repo.ClearOlderThan(context.Background(), domain.SourceDataTargetYouTubeStatistics, cutoff)
	require.NoError(t, err)
	assert.EqualValues(t, 0, again, "running it twice changes nothing")
}

// A stamp of the empty string must read as "no stamp" (fall back to created_at),
// not abort the statement with a cast error.
func TestGormSourceDataRepositoryIntegration_EmptyStampFallsBackToCreatedAt(t *testing.T) {
	db := newSourceDataTestDB(t)
	now := time.Now().UTC()
	var id int
	require.NoError(t, db.Raw(`INSERT INTO content (content_type, response, created_at)
		VALUES ('youtube_video', '{"perspectizeFetchedAt":"","items":[{"statistics":{"viewCount":"1"}}]}'::jsonb, ?) RETURNING id`,
		now.AddDate(0, 0, -100)).Scan(&id).Error)

	n, err := NewGormSourceDataRepository(db).ClearOlderThan(context.Background(), domain.SourceDataTargetYouTubeStatistics, now.AddDate(0, 0, -30))

	require.NoError(t, err)
	assert.EqualValues(t, 1, n)
}
