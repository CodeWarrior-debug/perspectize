package postgres

import (
	"context"
	"encoding/json"
	"errors"
	"testing"

	"github.com/DATA-DOG/go-sqlmock"
	"github.com/stretchr/testify/assert"
	"github.com/stretchr/testify/require"

	"github.com/CodeWarrior-debug/perspectize/backend/internal/core/domain"
	"github.com/CodeWarrior-debug/perspectize/backend/internal/perf/querycount"
)

// UpdateMetadata is one UPDATE ... RETURNING on every path. Optional fields add
// SET columns to that statement; they never add a round trip.
func TestQueryCount_ContentUpdateMetadata_IsOneStatementOnEveryPath(t *testing.T) {
	ctx := context.Background()
	units := "minutes"
	display := domain.LengthDisplay{}

	t.Run("updated row returns in the same statement", func(t *testing.T) {
		db, mock := newMockDB(t)
		mock.ExpectQuery(`UPDATE "content"`).
			WillReturnRows(sqlmock.NewRows([]string{"id", "name"}).AddRow(1, "renamed"))

		c := querycount.Attach(t, db)
		got, err := NewGormContentRepository(db).UpdateMetadata(ctx, 1, "renamed", json.RawMessage(`{}`), nil, &units, &display)

		require.NoError(t, err)
		c.AssertExactly(t, 1)
		assert.Equal(t, 1, got.ID)
		assertAllExpectationsMet(t, mock)
	})

	t.Run("missing row answers not found from the same statement", func(t *testing.T) {
		db, mock := newMockDB(t)
		mock.ExpectQuery(`UPDATE "content"`).
			WillReturnRows(sqlmock.NewRows([]string{"id", "name"}))

		c := querycount.Attach(t, db)
		_, err := NewGormContentRepository(db).UpdateMetadata(ctx, 404, "x", json.RawMessage(`{}`), nil, nil, nil)

		require.ErrorIs(t, err, domain.ErrNotFound)
		c.AssertExactly(t, 1)
		assertAllExpectationsMet(t, mock)
	})

	t.Run("statement error is one statement", func(t *testing.T) {
		db, mock := newMockDB(t)
		mock.ExpectQuery(`UPDATE "content"`).WillReturnError(errors.New("boom"))

		c := querycount.Attach(t, db)
		_, err := NewGormContentRepository(db).UpdateMetadata(ctx, 1, "x", json.RawMessage(`{}`), nil, nil, nil)

		require.Error(t, err)
		c.AssertExactly(t, 1)
		assertAllExpectationsMet(t, mock)
	})
}

// RecordOutcome is one UPDATE on every path. Only the values map differs
// (imported_at, content_id), so the count stays at one.
func TestQueryCount_ImportRecordOutcome_IsOneStatementOnEveryPath(t *testing.T) {
	ctx := context.Background()
	contentID := 7
	msg := "bad row"

	cases := []struct {
		name      string
		status    domain.ImportItemStatus
		errMsg    *string
		contentID *int
	}{
		{"imported stamps imported_at and content id", domain.ImportItemStatusImported, nil, &contentID},
		{"skipped stamps imported_at", domain.ImportItemStatusSkipped, nil, nil},
		{"failed skips the stamp", domain.ImportItemStatusFailed, &msg, nil},
	}
	for _, tc := range cases {
		t.Run(tc.name, func(t *testing.T) {
			db, mock := newMockDB(t)
			mock.ExpectExec(`UPDATE "import_job_items"`).WillReturnResult(sqlmock.NewResult(0, 1))

			c := querycount.Attach(t, db)
			err := NewGormImportJobRepository(db).RecordOutcome(ctx, 3, tc.status, tc.errMsg, tc.contentID)

			require.NoError(t, err)
			c.AssertExactly(t, 1)
			assertAllExpectationsMet(t, mock)
		})
	}

	t.Run("statement error is one statement", func(t *testing.T) {
		db, mock := newMockDB(t)
		mock.ExpectExec(`UPDATE "import_job_items"`).WillReturnError(errors.New("boom"))

		c := querycount.Attach(t, db)
		err := NewGormImportJobRepository(db).RecordOutcome(ctx, 3, domain.ImportItemStatusImported, nil, nil)

		require.Error(t, err)
		c.AssertExactly(t, 1)
		assertAllExpectationsMet(t, mock)
	})
}
