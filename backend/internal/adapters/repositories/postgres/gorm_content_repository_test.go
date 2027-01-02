package postgres

import (
	"context"
	"encoding/json"
	"errors"
	"testing"
	"time"

	"github.com/CodeWarrior-debug/perspectize/backend/internal/core/domain"
	"github.com/CodeWarrior-debug/perspectize/backend/internal/perf/querycount"
	"github.com/DATA-DOG/go-sqlmock"
	"github.com/stretchr/testify/assert"
	"github.com/stretchr/testify/require"
)

var contentRepoTime = time.Date(2026, 7, 8, 9, 10, 11, 0, time.UTC)

func cStr(s string) *string { return &s }
func cInt(i int) *int       { return &i }

func contentRows() *sqlmock.Rows {
	return sqlmock.NewRows([]string{
		"id", "name", "url", "content_type", "added_by_user_id",
		"length", "length_units", "response", "primary_category_id",
		"created_at", "updated_at",
	})
}

func TestGormContentRepository_GetByID(t *testing.T) {
	ctx := context.Background()

	t.Run("returns mapped content with uppercased content type", func(t *testing.T) {
		db, mock := newMockDB(t)
		mock.ExpectQuery(`SELECT \* FROM "content"`).
			WillReturnRows(contentRows().AddRow(
				11, "Some Video", "https://youtu.be/abc", "youtube_video", 4,
				300, "seconds", []byte(`{"items":[]}`), 9,
				contentRepoTime, contentRepoTime))

		got, err := NewGormContentRepository(db).GetByID(ctx, 11)
		require.NoError(t, err)
		require.NotNil(t, got)
		assert.Equal(t, 11, got.ID)
		assert.Equal(t, "Some Video", got.Name)
		assert.Equal(t, domain.ContentTypeYouTubeVideo, got.ContentType)
		assert.Equal(t, 4, got.AddedByUserID)
		require.NotNil(t, got.Length)
		assert.Equal(t, 300, *got.Length)
		require.NotNil(t, got.PrimaryCategoryID)
		assert.Equal(t, 9, *got.PrimaryCategoryID)
		assert.JSONEq(t, `{"items":[]}`, string(got.Response))
		assertAllExpectationsMet(t, mock)
	})

	t.Run("maps empty result to domain.ErrNotFound", func(t *testing.T) {
		db, mock := newMockDB(t)
		mock.ExpectQuery(`SELECT \* FROM "content"`).WillReturnRows(contentRows())

		got, err := NewGormContentRepository(db).GetByID(ctx, 404)
		assert.Nil(t, got)
		assert.True(t, errors.Is(err, domain.ErrNotFound), "expected domain.ErrNotFound, got %v", err)
		assertAllExpectationsMet(t, mock)
	})

	t.Run("wraps other errors with context", func(t *testing.T) {
		db, mock := newMockDB(t)
		mock.ExpectQuery(`SELECT \* FROM "content"`).WillReturnError(errors.New("get boom"))

		got, err := NewGormContentRepository(db).GetByID(ctx, 11)
		assert.Nil(t, got)
		require.Error(t, err)
		assert.Contains(t, err.Error(), "failed to get content by id")
		assert.Contains(t, err.Error(), "get boom")
		assertAllExpectationsMet(t, mock)
	})
}

func TestGormContentRepository_GetByURL(t *testing.T) {
	ctx := context.Background()

	t.Run("returns mapped content", func(t *testing.T) {
		db, mock := newMockDB(t)
		mock.ExpectQuery(`SELECT \* FROM "content" WHERE url`).
			WillReturnRows(contentRows().AddRow(
				11, "Some Video", "https://youtu.be/abc", "claim", 4,
				nil, nil, nil, nil, contentRepoTime, contentRepoTime))

		got, err := NewGormContentRepository(db).GetByURL(ctx, "https://youtu.be/abc")
		require.NoError(t, err)
		require.NotNil(t, got)
		assert.Equal(t, domain.ContentTypeClaim, got.ContentType)
		assert.Nil(t, got.Length)
		assert.Nil(t, got.PrimaryCategoryID)
		assertAllExpectationsMet(t, mock)
	})

	t.Run("maps empty result to domain.ErrNotFound", func(t *testing.T) {
		db, mock := newMockDB(t)
		mock.ExpectQuery(`SELECT \* FROM "content"`).WillReturnRows(contentRows())

		got, err := NewGormContentRepository(db).GetByURL(ctx, "https://missing")
		assert.Nil(t, got)
		assert.True(t, errors.Is(err, domain.ErrNotFound), "expected domain.ErrNotFound, got %v", err)
		assertAllExpectationsMet(t, mock)
	})

	t.Run("wraps other errors with context", func(t *testing.T) {
		db, mock := newMockDB(t)
		mock.ExpectQuery(`SELECT \* FROM "content"`).WillReturnError(errors.New("url boom"))

		got, err := NewGormContentRepository(db).GetByURL(ctx, "https://x")
		assert.Nil(t, got)
		require.Error(t, err)
		assert.Contains(t, err.Error(), "failed to get content by url")
		assertAllExpectationsMet(t, mock)
	})
}

func TestGormContentRepository_Create(t *testing.T) {
	ctx := context.Background()

	t.Run("returns created content with GORM-populated id", func(t *testing.T) {
		db, mock := newMockDB(t)
		mock.ExpectQuery(`INSERT INTO "content"`).
			WillReturnRows(sqlmock.NewRows([]string{"id", "created_at", "updated_at"}).AddRow(21, contentRepoTime, contentRepoTime))

		got, err := NewGormContentRepository(db).Create(ctx, &domain.Content{
			Name: "New", URL: cStr("https://x"), ContentType: domain.ContentTypeYouTubeVideo, AddedByUserID: 4,
		})
		require.NoError(t, err)
		require.NotNil(t, got)
		assert.Equal(t, 21, got.ID)
		assert.Equal(t, "New", got.Name)
		assert.Equal(t, domain.ContentTypeYouTubeVideo, got.ContentType)
		assertAllExpectationsMet(t, mock)
	})

	t.Run("wraps insert errors", func(t *testing.T) {
		db, mock := newMockDB(t)
		mock.ExpectQuery(`INSERT INTO "content"`).WillReturnError(errors.New("ins boom"))

		got, err := NewGormContentRepository(db).Create(ctx, &domain.Content{Name: "New"})
		assert.Nil(t, got)
		require.Error(t, err)
		assert.Contains(t, err.Error(), "failed to insert content")
		assert.Contains(t, err.Error(), "ins boom")
		assertAllExpectationsMet(t, mock)
	})
}

func TestGormContentRepository_GetOrCreateByURL(t *testing.T) {
	ctx := context.Background()
	newContent := func() *domain.Content {
		return &domain.Content{Name: "New", URL: cStr("https://x"), ContentType: domain.ContentTypeYouTubeVideo, AddedByUserID: 4}
	}

	t.Run("fresh insert returns the RETURNING row and reports alreadyExisted=false", func(t *testing.T) {
		db, mock := newMockDB(t)
		mock.ExpectQuery(`INSERT INTO "content" .* ON CONFLICT .* RETURNING \*`).
			WillReturnRows(contentRows().AddRow(21, "New", "https://x", "youtube_video", 4, nil, nil, nil, nil, contentRepoTime, contentRepoTime))

		got, existed, err := NewGormContentRepository(db).GetOrCreateByURL(ctx, newContent(), true)
		require.NoError(t, err)
		assert.False(t, existed)
		require.NotNil(t, got)
		assert.Equal(t, 21, got.ID)
		assertAllExpectationsMet(t, mock)
	})

	t.Run("insert names length_display and reads it back from RETURNING", func(t *testing.T) {
		db, mock := newMockDB(t)
		// Inserts name every column, so migration 000030 must be applied before this deploys.
		mock.ExpectQuery(`INSERT INTO "content" \(.*"length_display".*\) .* ON CONFLICT .* RETURNING \*`).
			WillReturnRows(sqlmock.NewRows([]string{"id", "name", "content_type", "length", "length_units", "length_display", "created_at", "updated_at"}).
				AddRow(22, "Film", "movie", 8520, "seconds", []byte(`{"source":"tmdb","precision":"minutes"}`), contentRepoTime, contentRepoTime))

		c := newContent()
		c.ContentType = domain.ContentTypeMovie
		c.LengthDisplay = domain.TMDBLengthDisplay()
		got, _, err := NewGormContentRepository(db).GetOrCreateByURL(ctx, c, true)
		require.NoError(t, err)
		assert.Equal(t, &domain.LengthDisplay{Source: "tmdb", Precision: domain.LengthPrecisionMinutes}, got.LengthDisplay)
		assertAllExpectationsMet(t, mock)
	})

	t.Run("DO UPDATE refresh of an existing row reports alreadyExisted=true", func(t *testing.T) {
		db, mock := newMockDB(t)
		// The refresh moves updated_at but keeps the original created_at.
		mock.ExpectQuery(`INSERT INTO "content" .* ON CONFLICT .* DO UPDATE .* RETURNING \*`).
			WillReturnRows(contentRows().AddRow(19, "Existing", "https://x", "youtube_video", 4, nil, nil, nil, nil, contentRepoTime, contentRepoTime.Add(time.Hour)))

		got, existed, err := NewGormContentRepository(db).GetOrCreateByURL(ctx, newContent(), true)
		require.NoError(t, err)
		assert.True(t, existed)
		require.NotNil(t, got)
		assert.Equal(t, 19, got.ID)
		assertAllExpectationsMet(t, mock)
	})

	t.Run("conflict with zero rows affected falls back to lookup by URL and reports alreadyExisted=true", func(t *testing.T) {
		db, mock := newMockDB(t)
		mock.ExpectQuery(`INSERT INTO "content" .* ON CONFLICT`).
			WillReturnRows(sqlmock.NewRows([]string{"id"}))
		mock.ExpectQuery(`SELECT \* FROM "content" WHERE url`).
			WillReturnRows(contentRows().AddRow(19, "Existing", "https://x", "youtube_video", 4, nil, nil, nil, nil, contentRepoTime, contentRepoTime))

		got, existed, err := NewGormContentRepository(db).GetOrCreateByURL(ctx, newContent(), false)
		require.NoError(t, err)
		assert.True(t, existed)
		require.NotNil(t, got)
		assert.Equal(t, 19, got.ID)
		assert.Equal(t, "Existing", got.Name)
		assertAllExpectationsMet(t, mock)
	})

	t.Run("wraps upsert errors", func(t *testing.T) {
		db, mock := newMockDB(t)
		mock.ExpectQuery(`INSERT INTO "content"`).WillReturnError(errors.New("conflict boom"))

		got, existed, err := NewGormContentRepository(db).GetOrCreateByURL(ctx, newContent(), true)
		assert.Nil(t, got)
		assert.False(t, existed)
		require.Error(t, err)
		assert.Contains(t, err.Error(), "failed to upsert content")
		assertAllExpectationsMet(t, mock)
	})

	t.Run("wraps post-conflict lookup errors", func(t *testing.T) {
		db, mock := newMockDB(t)
		mock.ExpectQuery(`INSERT INTO "content"`).WillReturnRows(sqlmock.NewRows([]string{"id"}))
		mock.ExpectQuery(`SELECT \* FROM "content"`).WillReturnRows(contentRows())

		got, existed, err := NewGormContentRepository(db).GetOrCreateByURL(ctx, newContent(), false)
		assert.Nil(t, got)
		assert.False(t, existed)
		require.Error(t, err)
		assert.Contains(t, err.Error(), "failed to fetch existing content after conflict")
		assertAllExpectationsMet(t, mock)
	})

}

func TestGormContentRepository_UpdateMetadata(t *testing.T) {
	ctx := context.Background()

	t.Run("returns the updated row from RETURNING", func(t *testing.T) {
		db, mock := newMockDB(t)
		mock.ExpectQuery(`UPDATE "content" SET .* RETURNING \*`).
			WillReturnRows(contentRows().AddRow(11, "Refreshed", "https://x", "youtube_video", 4, 420, "seconds", []byte(`{"a":1}`), nil, contentRepoTime, contentRepoTime))

		got, err := NewGormContentRepository(db).UpdateMetadata(ctx, 11, "Refreshed", json.RawMessage(`{"a":1}`), cInt(420), nil, nil)
		require.NoError(t, err)
		require.NotNil(t, got)
		assert.Equal(t, "Refreshed", got.Name)
		require.NotNil(t, got.Length)
		assert.Equal(t, 420, *got.Length)
		assertAllExpectationsMet(t, mock)
	})

	t.Run("zero rows affected means domain.ErrNotFound", func(t *testing.T) {
		db, mock := newMockDB(t)
		mock.ExpectQuery(`UPDATE "content" SET`).WillReturnRows(contentRows())

		got, err := NewGormContentRepository(db).UpdateMetadata(ctx, 404, "Refreshed", json.RawMessage(`{}`), nil, nil, nil)
		assert.Nil(t, got)
		assert.True(t, errors.Is(err, domain.ErrNotFound), "expected domain.ErrNotFound, got %v", err)
		assertAllExpectationsMet(t, mock)
	})

	t.Run("wraps update errors", func(t *testing.T) {
		db, mock := newMockDB(t)
		mock.ExpectQuery(`UPDATE "content" SET`).WillReturnError(errors.New("meta boom"))

		got, err := NewGormContentRepository(db).UpdateMetadata(ctx, 11, "x", json.RawMessage(`{}`), nil, nil, nil)
		assert.Nil(t, got)
		require.Error(t, err)
		assert.Contains(t, err.Error(), "failed to update content metadata")
		assertAllExpectationsMet(t, mock)
	})

}

// The length units and display columns are written only when given, so a refresh that
// has no runtime to report leaves them as they are.
func TestGormContentRepository_UpdateMetadataLengthColumns(t *testing.T) {
	ctx := context.Background()

	t.Run("writes length units and display when given", func(t *testing.T) {
		db, mock := newMockDB(t)
		mock.ExpectQuery(`UPDATE "content" SET .*"length_display".*"length_units".* RETURNING \*`).
			WillReturnRows(contentRows().AddRow(11, "Refreshed", "https://x", "movie", 4, 8160, "seconds", []byte(`{}`), nil, contentRepoTime, contentRepoTime))

		units := "seconds"
		got, err := NewGormContentRepository(db).UpdateMetadata(ctx, 11, "Refreshed", json.RawMessage(`{}`), cInt(8160), &units, domain.TMDBLengthDisplay())
		require.NoError(t, err)
		require.NotNil(t, got)
		assertAllExpectationsMet(t, mock)
	})

	t.Run("leaves units and display out of the statement when nil", func(t *testing.T) {
		db, mock := newMockDB(t)
		mock.ExpectQuery(`UPDATE "content" SET "length"=\$1,"name"=\$2,"response"=\$3,"updated_at"=\$4 WHERE .* RETURNING \*`).
			WillReturnRows(contentRows().AddRow(11, "Refreshed", "https://x", "movie", 4, 8160, "seconds", []byte(`{}`), nil, contentRepoTime, contentRepoTime))

		_, err := NewGormContentRepository(db).UpdateMetadata(ctx, 11, "Refreshed", json.RawMessage(`{}`), cInt(8160), nil, nil)
		require.NoError(t, err)
		assertAllExpectationsMet(t, mock)
	})
}

func TestGormContentRepository_ReassignByUser(t *testing.T) {
	ctx := context.Background()

	t.Run("succeeds even when no rows match", func(t *testing.T) {
		db, mock := newMockDB(t)
		mock.ExpectExec(`UPDATE "content" SET`).WillReturnResult(sqlmock.NewResult(0, 0))

		assert.NoError(t, NewGormContentRepository(db).ReassignByUser(ctx, 4, 5))
		assertAllExpectationsMet(t, mock)
	})

	t.Run("propagates errors", func(t *testing.T) {
		db, mock := newMockDB(t)
		mock.ExpectExec(`UPDATE "content" SET`).WillReturnError(errors.New("reassign boom"))

		err := NewGormContentRepository(db).ReassignByUser(ctx, 4, 5)
		require.Error(t, err)
		assert.Contains(t, err.Error(), "reassign boom")
		assertAllExpectationsMet(t, mock)
	})
}

func TestGormContentRepository_UpdatePrimaryCategoryID(t *testing.T) {
	ctx := context.Background()

	t.Run("returns the updated row from RETURNING", func(t *testing.T) {
		db, mock := newMockDB(t)
		mock.ExpectQuery(`UPDATE "content" SET .* RETURNING \*`).
			WillReturnRows(contentRows().AddRow(11, "c", "https://x", "youtube_video", 4, nil, nil, nil, 9, contentRepoTime, contentRepoTime))

		got, err := NewGormContentRepository(db).UpdatePrimaryCategoryID(ctx, 11, cInt(9), 4)
		require.NoError(t, err)
		require.NotNil(t, got.PrimaryCategoryID)
		assert.Equal(t, 9, *got.PrimaryCategoryID)
		assertAllExpectationsMet(t, mock)
	})

	t.Run("nil category id clears the FK", func(t *testing.T) {
		db, mock := newMockDB(t)
		mock.ExpectQuery(`UPDATE "content" SET`).
			WillReturnRows(contentRows().AddRow(11, "c", "https://x", "youtube_video", 4, nil, nil, nil, nil, contentRepoTime, contentRepoTime))

		got, err := NewGormContentRepository(db).UpdatePrimaryCategoryID(ctx, 11, nil, 4)
		require.NoError(t, err)
		assert.Nil(t, got.PrimaryCategoryID)
		assertAllExpectationsMet(t, mock)
	})

	t.Run("zero rows affected means domain.ErrNotFound", func(t *testing.T) {
		db, mock := newMockDB(t)
		mock.ExpectQuery(`UPDATE "content" SET`).WillReturnRows(contentRows())

		_, err := NewGormContentRepository(db).UpdatePrimaryCategoryID(ctx, 404, cInt(9), 4)
		assert.True(t, errors.Is(err, domain.ErrNotFound), "expected domain.ErrNotFound, got %v", err)
		assertAllExpectationsMet(t, mock)
	})

	t.Run("wraps update errors", func(t *testing.T) {
		db, mock := newMockDB(t)
		mock.ExpectQuery(`UPDATE "content" SET`).WillReturnError(errors.New("cat fk boom"))

		_, err := NewGormContentRepository(db).UpdatePrimaryCategoryID(ctx, 11, cInt(9), 4)
		require.Error(t, err)
		assert.Contains(t, err.Error(), "failed to update primary category")
		assertAllExpectationsMet(t, mock)
	})
}

// The category UPDATE is scoped to rows the viewer may read: public rows, or
// rows they own. One statement either way; a miss is domain.ErrNotFound.
func TestGormContentRepository_UpdatePrimaryCategoryID_ViewerScope(t *testing.T) {
	ctx := context.Background()

	t.Run("one scoped UPDATE ... RETURNING binding the viewer id", func(t *testing.T) {
		db, mock := newMockDB(t)
		mock.ExpectQuery(`UPDATE "content" SET .* WHERE id = .* AND \(privacy = .* OR added_by_user_id = .*\) RETURNING`).
			WithArgs(int64(9), sqlmock.AnyArg(), int64(11), "public", int64(7)).
			WillReturnRows(contentRows().AddRow(11, "claim", nil, "claim", 7, nil, nil, nil, 9, contentRepoTime, contentRepoTime))

		c := querycount.Attach(t, db)
		got, err := NewGormContentRepository(db).UpdatePrimaryCategoryID(ctx, 11, cInt(9), 7)
		require.NoError(t, err)
		require.NotNil(t, got.PrimaryCategoryID)
		assert.Equal(t, 9, *got.PrimaryCategoryID)
		c.AssertExactly(t, 1)
		assertAllExpectationsMet(t, mock)
	})

	t.Run("zero rows (missing or another user's private row) is ErrNotFound in one statement", func(t *testing.T) {
		db, mock := newMockDB(t)
		mock.ExpectQuery(`UPDATE "content" SET .* WHERE id = .* AND \(privacy = .* OR added_by_user_id = .*\) RETURNING`).
			WithArgs(int64(9), sqlmock.AnyArg(), int64(11), "public", int64(8)).
			WillReturnRows(contentRows())

		c := querycount.Attach(t, db)
		_, err := NewGormContentRepository(db).UpdatePrimaryCategoryID(ctx, 11, cInt(9), 8)
		assert.True(t, errors.Is(err, domain.ErrNotFound), "expected domain.ErrNotFound, got %v", err)
		c.AssertExactly(t, 1)
		assertAllExpectationsMet(t, mock)
	})
}

func TestGormContentRepository_UpdateClaim(t *testing.T) {
	ctx := context.Background()
	fields := json.RawMessage(`{"effectiveDate":"2026-10-23"}`)

	t.Run("one owner-scoped UPDATE ... RETURNING statement", func(t *testing.T) {
		db, mock := newMockDB(t)
		mock.ExpectQuery(`UPDATE "content" SET .* WHERE id = .* AND added_by_user_id = .* AND content_type = .* RETURNING`).
			WillReturnRows(contentRows().AddRow(11, "Rates rose", nil, "claim", 7, nil, nil,
				[]byte(`{"text":"Rates rose","html":"Rates rose"}`), nil, contentRepoTime, contentRepoTime))

		c := querycount.Attach(t, db)
		got, err := NewGormContentRepository(db).UpdateClaim(ctx, 11, 7, "Rates rose", "Rates rose", fields, nil)
		require.NoError(t, err)
		c.AssertExactly(t, 1)
		assert.Equal(t, 11, got.ID)
		assert.Equal(t, 7, got.AddedByUserID)
		assert.Equal(t, domain.ContentTypeClaim, got.ContentType)
		assertAllExpectationsMet(t, mock)
	})

	t.Run("zero rows (missing row or not the owner) is domain.ErrNotFound in one statement", func(t *testing.T) {
		db, mock := newMockDB(t)
		mock.ExpectQuery(`UPDATE "content" SET .* WHERE id = .* AND added_by_user_id = .* AND content_type = .* RETURNING`).
			WillReturnRows(contentRows())

		c := querycount.Attach(t, db)
		_, err := NewGormContentRepository(db).UpdateClaim(ctx, 11, 8, "Rates rose", "Rates rose", fields, nil)
		assert.True(t, errors.Is(err, domain.ErrNotFound), "expected domain.ErrNotFound, got %v", err)
		c.AssertExactly(t, 1)
		assertAllExpectationsMet(t, mock)
	})
}

func TestGormContentRepository_List(t *testing.T) {
	ctx := context.Background()

	t.Run("LIKE_COUNT sort is one page query with the cast guarded", func(t *testing.T) {
		db, mock := newMockDB(t)
		mock.ExpectQuery(`CASE WHEN \(response->'items'->0->'statistics'->>'likeCount'\) ~ '\^\[0-9\]\+\$' THEN`).
			WillReturnRows(contentRows().AddRow(11, "A", "https://a", "youtube_video", 4, nil, nil, nil, nil, contentRepoTime, contentRepoTime))

		c := querycount.Attach(t, db)
		got, err := NewGormContentRepository(db).List(ctx, domain.ContentListParams{
			SortBy:    domain.ContentSortByLikeCount,
			SortOrder: domain.SortOrderAsc,
		})
		require.NoError(t, err)
		c.AssertExactly(t, 1)
		require.Len(t, got.Items, 1)
		assertAllExpectationsMet(t, mock)
	})

	t.Run("no filter, default limit, maps rows to domain", func(t *testing.T) {
		db, mock := newMockDB(t)
		mock.ExpectQuery(`SELECT \* FROM "content"`).
			WillReturnRows(contentRows().
				AddRow(11, "A", "https://a", "youtube_video", 4, nil, nil, nil, nil, contentRepoTime, contentRepoTime).
				AddRow(12, "B", "https://b", "claim", 4, nil, nil, nil, nil, contentRepoTime, contentRepoTime))

		got, err := NewGormContentRepository(db).List(ctx, domain.ContentListParams{
			SortBy:    domain.ContentSortByCreatedAt,
			SortOrder: domain.SortOrderDesc,
		})
		require.NoError(t, err)
		require.NotNil(t, got)
		require.Len(t, got.Items, 2)
		assert.Equal(t, "A", got.Items[0].Name)
		assert.Equal(t, domain.ContentTypeClaim, got.Items[1].ContentType)
		assert.Nil(t, got.TotalCount, "TotalCount must stay nil when IncludeTotalCount is false")
		assertAllExpectationsMet(t, mock)
	})

	t.Run("IncludeTotalCount rides in the page query as a scalar subquery", func(t *testing.T) {
		db, mock := newMockDB(t)
		mock.ExpectQuery(`SELECT content\.\*, \(SELECT COUNT\(\*\) FROM "content" WHERE content\.privacy = \$1\) AS total_count FROM "content" WHERE content\.privacy = \$2`).
			WillReturnRows(sqlmock.NewRows([]string{
				"id", "name", "url", "content_type", "added_by_user_id",
				"length", "length_units", "response", "primary_category_id",
				"created_at", "updated_at", "total_count",
			}).AddRow(11, "A", "https://a", "youtube_video", 4, nil, nil, nil, nil, contentRepoTime, contentRepoTime, 37))

		got, err := NewGormContentRepository(db).List(ctx, domain.ContentListParams{
			SortBy:            domain.ContentSortByCreatedAt,
			SortOrder:         domain.SortOrderDesc,
			IncludeTotalCount: true,
		})
		require.NoError(t, err)
		require.NotNil(t, got.TotalCount)
		assert.Equal(t, 37, *got.TotalCount)
		assertAllExpectationsMet(t, mock)
	})

	t.Run("an empty first page means a total of 0 without another query", func(t *testing.T) {
		db, mock := newMockDB(t)
		mock.ExpectQuery(`AS total_count FROM "content"`).WillReturnRows(contentRows())

		got, err := NewGormContentRepository(db).List(ctx, domain.ContentListParams{IncludeTotalCount: true})
		require.NoError(t, err)
		require.NotNil(t, got.TotalCount)
		assert.Equal(t, 0, *got.TotalCount)
		assertAllExpectationsMet(t, mock)
	})

	t.Run("page query failure with a count is wrapped", func(t *testing.T) {
		db, mock := newMockDB(t)
		mock.ExpectQuery(`AS total_count FROM "content"`).WillReturnError(errors.New("page boom"))

		got, err := NewGormContentRepository(db).List(ctx, domain.ContentListParams{IncludeTotalCount: true})
		assert.Nil(t, got)
		require.Error(t, err)
		assert.Contains(t, err.Error(), "failed to list content")
		assertAllExpectationsMet(t, mock)
	})

	t.Run("pagination query failure is wrapped", func(t *testing.T) {
		db, mock := newMockDB(t)
		mock.ExpectQuery(`SELECT \* FROM "content"`).WillReturnError(errors.New("page boom"))

		got, err := NewGormContentRepository(db).List(ctx, domain.ContentListParams{})
		assert.Nil(t, got)
		require.Error(t, err)
		assert.Contains(t, err.Error(), "failed to list content")
		assertAllExpectationsMet(t, mock)
	})

	// Each subtest below drives exactly one branch of the ~20-branch filter chain and
	// asserts the generated SQL contains that branch's predicate. This is the whole
	// point of these tests: they are the only thing standing between a typo in a
	// JSONB path and a silently wrong query.
	filterCases := []struct {
		name      string
		filter    *domain.ContentFilter
		wantSQLRe string
	}{
		// Only the WHERE-clause shape is matched here, not the bound argument value
		// — contentTypeToDBValue's lowercasing is asserted directly in
		// helpers_test.go; this case only proves the filter is wired into the query.
		{"content type", &domain.ContentFilter{ContentType: func() *domain.ContentType { ct := domain.ContentTypeYouTubeVideo; return &ct }()}, `content_type = `},
		{"content types", &domain.ContentFilter{ContentTypes: []domain.ContentType{domain.ContentTypeYouTubeVideo, domain.ContentTypeClaim}}, `content_type IN \(`},
		{"empty content types is ignored", &domain.ContentFilter{ContentTypes: []domain.ContentType{}}, `SELECT \* FROM "content"`},
		{"min length", &domain.ContentFilter{MinLengthSeconds: cInt(60)}, `length >= `},
		{"max length", &domain.ContentFilter{MaxLengthSeconds: cInt(600)}, `length <= `},
		{"name search", &domain.ContentFilter{Search: cStr("go")}, `name ILIKE `},
		{"empty name search is ignored", &domain.ContentFilter{Search: cStr("")}, `SELECT \* FROM "content"`},
		{"min view count", &domain.ContentFilter{MinViewCount: cInt(1000)}, `'statistics'->>'viewCount'.*>= `},
		{"max view count", &domain.ContentFilter{MaxViewCount: cInt(9000)}, `'statistics'->>'viewCount'.*<= `},
		{"min like count", &domain.ContentFilter{MinLikeCount: cInt(10)}, `'statistics'->>'likeCount'.*>= `},
		{"max like count", &domain.ContentFilter{MaxLikeCount: cInt(90)}, `'statistics'->>'likeCount'.*<= `},
		// The filter reads the same published-date expression as the sort, so a web page filters by its own date.
		{"published after", &domain.ContentFilter{PublishedAfter: cStr("2026-01-01")}, `THEN response->>'publishedAt' ELSE response->'items'->0->'snippet'->>'publishedAt' END >= `},
		{"published before", &domain.ContentFilter{PublishedBefore: cStr("2026-12-31")}, `THEN response->>'publishedAt' ELSE response->'items'->0->'snippet'->>'publishedAt' END <= `},
		// The Site column shows the domain when a page declares no site name, so the filter matches it too.
		{"web page site", &domain.ContentFilter{WebPageSiteContains: cStr("verge")}, `content_type = 'web_page' AND COALESCE\(NULLIF\(response->>'siteName', ''\), response->>'domain'\) ILIKE `},
		{"channel title", &domain.ContentFilter{ChannelTitle: cStr("chan")}, `'snippet'->>'channelTitle' ILIKE `},
		{"tag contains", &domain.ContentFilter{TagContains: cStr("tag")}, `'snippet'->'tags'.*ILIKE `},
		{"description search", &domain.ContentFilter{DescriptionSearch: cStr("desc")}, `'snippet'->>'description' ILIKE `},
		{"added by username", &domain.ContentFilter{AddedByUsername: cStr("ann")}, `added_by_user_id IN \(SELECT id FROM users WHERE username ILIKE `},
		{"empty added by username is ignored", &domain.ContentFilter{AddedByUsername: cStr("")}, `SELECT \* FROM "content"`},
		{"created after", &domain.ContentFilter{CreatedAfter: cStr("2026-01-01")}, `created_at >= `},
		{"created before", &domain.ContentFilter{CreatedBefore: cStr("2026-12-31")}, `created_at <= `},
		{"updated after", &domain.ContentFilter{UpdatedAfter: cStr("2026-01-01")}, `updated_at >= `},
		{"updated before", &domain.ContentFilter{UpdatedBefore: cStr("2026-12-31")}, `updated_at <= `},
	}

	for _, fc := range filterCases {
		t.Run("filter: "+fc.name, func(t *testing.T) {
			db, mock := newMockDB(t)
			mock.ExpectQuery(fc.wantSQLRe).WillReturnRows(contentRows())

			got, err := NewGormContentRepository(db).List(ctx, domain.ContentListParams{
				First:     cInt(5),
				SortBy:    domain.ContentSortByCreatedAt,
				SortOrder: domain.SortOrderDesc,
				Filter:    fc.filter,
			})
			require.NoError(t, err)
			require.NotNil(t, got)
			assert.Len(t, got.Items, 0)
			assert.False(t, got.HasNext)
			assert.False(t, got.HasPrev)
			assertAllExpectationsMet(t, mock)
		})
	}

	// MinPerspectiveCount counts only perspectives the viewer may see, and runs
	// in the WHERE so it applies before the page limit.
	perspectiveCountCases := []struct {
		name      string
		viewerID  *int
		min       int
		wantSQLRe string
	}{
		{"anonymous counts public only", nil, 2,
			`WHERE \(\(SELECT COUNT\(\*\) FROM perspectives WHERE perspectives.content_id = content.id AND \(privacy = \$1\)\) >= \$2\) AND content.privacy = \$3`},
		{"signed in counts public or own", cInt(7), 2,
			`WHERE \(\(SELECT COUNT\(\*\) FROM perspectives WHERE perspectives.content_id = content.id AND \(privacy = \$1 OR user_id = \$2\)\) >= \$3\) AND \(\(content.privacy = \$4 OR content.added_by_user_id = \$5\)\)`},
		{"zero is no filter", nil, 0, `SELECT \* FROM "content"`},
	}
	for _, pc := range perspectiveCountCases {
		t.Run("min perspective count: "+pc.name, func(t *testing.T) {
			db, mock := newMockDB(t)
			mock.ExpectQuery(pc.wantSQLRe).WillReturnRows(contentRows())

			_, err := NewGormContentRepository(db).List(ctx, domain.ContentListParams{
				First:     cInt(5),
				SortBy:    domain.ContentSortByUpdatedAt,
				SortOrder: domain.SortOrderDesc,
				ViewerID:  pc.viewerID,
				Filter:    &domain.ContentFilter{MinPerspectiveCount: cInt(pc.min)},
			})
			require.NoError(t, err)
			assertAllExpectationsMet(t, mock)
		})
	}

	// SearchFields scopes the free-text Search term to specific columns, OR'd
	// together — distinct from the other filter fields above, which are each
	// independently ANDed in. These cases are the contract for that OR grouping.
	searchScopeCases := []struct {
		name      string
		fields    []domain.ContentSearchField
		wantSQLRe string
	}{
		{"omitted defaults to title only", nil, `WHERE name ILIKE \$1`},
		{"explicit TITLE only", []domain.ContentSearchField{domain.ContentSearchFieldTitle}, `WHERE name ILIKE \$1`},
		{
			"TITLE and DESCRIPTION are OR'd",
			[]domain.ContentSearchField{domain.ContentSearchFieldTitle, domain.ContentSearchFieldDescription},
			`WHERE \(name ILIKE \$1 OR response->'items'->0->'snippet'->>'description' ILIKE \$2\) AND content\.privacy = \$3`,
		},
		{
			"all four fields are OR'd",
			[]domain.ContentSearchField{
				domain.ContentSearchFieldTitle, domain.ContentSearchFieldDescription,
				domain.ContentSearchFieldChannelTitle, domain.ContentSearchFieldTags,
			},
			`WHERE \(name ILIKE \$1 OR response->'items'->0->'snippet'->>'description' ILIKE \$2 OR response->'items'->0->'snippet'->>'channelTitle' ILIKE \$3 OR \(response->'items'->0->'snippet'->'tags'\)::text ILIKE \$4\) AND content\.privacy = \$5`,
		},
		{
			"CHANNEL_TITLE and TAGS only (title/description excluded)",
			[]domain.ContentSearchField{domain.ContentSearchFieldChannelTitle, domain.ContentSearchFieldTags},
			`WHERE \(response->'items'->0->'snippet'->>'channelTitle' ILIKE \$1 OR \(response->'items'->0->'snippet'->'tags'\)::text ILIKE \$2\) AND content\.privacy = \$3`,
		},
	}

	for _, sc := range searchScopeCases {
		t.Run("searchFields: "+sc.name, func(t *testing.T) {
			db, mock := newMockDB(t)
			mock.ExpectQuery(sc.wantSQLRe).WillReturnRows(contentRows())

			got, err := NewGormContentRepository(db).List(ctx, domain.ContentListParams{
				SortBy:    domain.ContentSortByCreatedAt,
				SortOrder: domain.SortOrderDesc,
				Filter:    &domain.ContentFilter{Search: cStr("term"), SearchFields: sc.fields},
			})
			require.NoError(t, err)
			require.NotNil(t, got)
			assertAllExpectationsMet(t, mock)
		})
	}

	t.Run("all filters combined produce a single query", func(t *testing.T) {
		db, mock := newMockDB(t)
		ct := domain.ContentTypeYouTubeVideo
		// View-count sort is a computed key, so the page also selects it for the cursor.
		mock.ExpectQuery(`SELECT content\.\*, .* AS view_count FROM "content" WHERE`).WillReturnRows(contentRows())

		got, err := NewGormContentRepository(db).List(ctx, domain.ContentListParams{
			First:     cInt(3),
			SortBy:    domain.ContentSortByViewCount,
			SortOrder: domain.SortOrderAsc,
			Filter: &domain.ContentFilter{
				ContentType: &ct, MinLengthSeconds: cInt(1), MaxLengthSeconds: cInt(2),
				Search: cStr("s"), MinViewCount: cInt(3), MaxViewCount: cInt(4),
				MinLikeCount: cInt(5), MaxLikeCount: cInt(6),
				PublishedAfter: cStr("2026-01-01"), PublishedBefore: cStr("2026-12-31"),
				ChannelTitle: cStr("c"), TagContains: cStr("t"), DescriptionSearch: cStr("d"),
				CreatedAfter: cStr("2026-01-01"), CreatedBefore: cStr("2026-12-31"),
				UpdatedAfter: cStr("2026-01-01"), UpdatedBefore: cStr("2026-12-31"),
			},
		})
		require.NoError(t, err)
		require.NotNil(t, got)
		assert.Len(t, got.Items, 0)
		assertAllExpectationsMet(t, mock)
	})
}

func TestGormContentRepository_SetDisplayTitleIfEmpty(t *testing.T) {
	ctx := context.Background()

	t.Run("first writer wins and gets own title", func(t *testing.T) {
		db, mock := newMockDB(t)
		mock.ExpectExec(`UPDATE content SET display_title = \$1 WHERE id = \$2 AND display_title IS NULL`).
			WithArgs("Creation", 7).
			WillReturnResult(sqlmock.NewResult(0, 1))

		got, err := NewGormContentRepository(db).SetDisplayTitleIfEmpty(ctx, 7, "Creation")
		require.NoError(t, err)
		assert.Equal(t, "Creation", got)
		assertAllExpectationsMet(t, mock)
	})

	t.Run("losing writer gets the winning title, not an error", func(t *testing.T) {
		db, mock := newMockDB(t)
		mock.ExpectExec(`UPDATE content SET display_title`).WillReturnResult(sqlmock.NewResult(0, 0))
		mock.ExpectQuery(`SELECT "display_title" FROM "content"`).
			WillReturnRows(sqlmock.NewRows([]string{"display_title"}).AddRow("Creation"))

		got, err := NewGormContentRepository(db).SetDisplayTitleIfEmpty(ctx, 7, "The Beginning")
		require.NoError(t, err)
		assert.Equal(t, "Creation", got)
		assertAllExpectationsMet(t, mock)
	})

	t.Run("missing row is ErrNotFound", func(t *testing.T) {
		db, mock := newMockDB(t)
		mock.ExpectExec(`UPDATE content SET display_title`).WillReturnResult(sqlmock.NewResult(0, 0))
		mock.ExpectQuery(`SELECT "display_title" FROM "content"`).
			WillReturnRows(sqlmock.NewRows([]string{"display_title"}))

		_, err := NewGormContentRepository(db).SetDisplayTitleIfEmpty(ctx, 404, "x")
		assert.ErrorIs(t, err, domain.ErrNotFound)
		assertAllExpectationsMet(t, mock)
	})

	t.Run("wraps update errors", func(t *testing.T) {
		db, mock := newMockDB(t)
		mock.ExpectExec(`UPDATE content SET display_title`).WillReturnError(errors.New("boom"))

		_, err := NewGormContentRepository(db).SetDisplayTitleIfEmpty(ctx, 7, "x")
		require.Error(t, err)
		assert.Contains(t, err.Error(), "failed to set display title")
	})
}

func TestGormContentRepository_ClearDisplayTitle(t *testing.T) {
	ctx := context.Background()

	t.Run("clears title", func(t *testing.T) {
		db, mock := newMockDB(t)
		mock.ExpectExec(`UPDATE content SET display_title = NULL WHERE id = \$1`).
			WithArgs(7).WillReturnResult(sqlmock.NewResult(0, 1))

		require.NoError(t, NewGormContentRepository(db).ClearDisplayTitle(ctx, 7))
		assertAllExpectationsMet(t, mock)
	})

	t.Run("missing row is ErrNotFound", func(t *testing.T) {
		db, mock := newMockDB(t)
		mock.ExpectExec(`UPDATE content SET display_title = NULL`).WillReturnResult(sqlmock.NewResult(0, 0))

		assert.ErrorIs(t, NewGormContentRepository(db).ClearDisplayTitle(ctx, 404), domain.ErrNotFound)
	})
}

func TestGormContentRepository_List_Visibility(t *testing.T) {
	ctx := context.Background()
	params := func(viewer *int) domain.ContentListParams {
		return domain.ContentListParams{
			SortBy:    domain.ContentSortByCreatedAt,
			SortOrder: domain.SortOrderDesc,
			ViewerID:  viewer,
		}
	}

	t.Run("anonymous sees public only", func(t *testing.T) {
		db, mock := newMockDB(t)
		mock.ExpectQuery(`SELECT \* FROM "content" WHERE content\.privacy = \$1 ORDER BY`).
			WithArgs("public", int64(11)).WillReturnRows(contentRows())
		_, err := NewGormContentRepository(db).List(ctx, params(nil))
		require.NoError(t, err)
		assertAllExpectationsMet(t, mock)
	})

	t.Run("viewer sees public plus own private", func(t *testing.T) {
		db, mock := newMockDB(t)
		viewer := 42
		mock.ExpectQuery(`WHERE \(content\.privacy = \$1 OR content\.added_by_user_id = \$2\) ORDER BY`).
			WithArgs("public", 42, int64(11)).WillReturnRows(contentRows())
		_, err := NewGormContentRepository(db).List(ctx, params(&viewer))
		require.NoError(t, err)
		assertAllExpectationsMet(t, mock)
	})

	t.Run("total count uses the same predicate", func(t *testing.T) {
		db, mock := newMockDB(t)
		viewer := 42
		p := params(&viewer)
		p.IncludeTotalCount = true
		// The count rides in the page query as a scalar subquery; both the
		// subquery and the page carry the visibility predicate.
		mock.ExpectQuery(`\(SELECT COUNT\(\*\) FROM "content" WHERE \(content\.privacy = \$1 OR content\.added_by_user_id = \$2\)\) AS total_count FROM "content" WHERE \(content\.privacy = \$3 OR content\.added_by_user_id = \$4\)`).
			WithArgs("public", 42, "public", 42, int64(11)).WillReturnRows(contentRows())
		_, err := NewGormContentRepository(db).List(ctx, p)
		require.NoError(t, err)
		assertAllExpectationsMet(t, mock)
	})
}
