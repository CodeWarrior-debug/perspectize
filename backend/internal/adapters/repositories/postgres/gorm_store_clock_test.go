package postgres

import (
	"context"
	"encoding/json"
	"errors"
	"testing"
	"time"

	"github.com/CodeWarrior-debug/perspectize/backend/internal/core/domain"
	"github.com/stretchr/testify/assert"
	"github.com/stretchr/testify/require"
	"gorm.io/gorm"
)

// storeClockAt is the injected time each store must write.
var storeClockAt = time.Date(2026, 3, 4, 5, 6, 7, 0, time.UTC)

// recordWrites captures the bound values of every write statement on db. The
// callbacks run after the statement is built, and a failed statement still
// runs them, so a test can make the mock fail and still inspect what was bound.
func recordWrites(db *gorm.DB) *[]any {
	var vars []any
	capture := func(tx *gorm.DB) { vars = append(vars, tx.Statement.Vars...) }
	db.Callback().Create().After("gorm:create").Register("test:record_writes_create", capture)
	db.Callback().Update().After("gorm:update").Register("test:record_writes_update", capture)
	return &vars
}

// boundAt reports whether one of the bound values is the time want.
func boundAt(vars []any, want time.Time) bool {
	for _, v := range vars {
		if ts, ok := v.(time.Time); ok && ts.Equal(want) {
			return true
		}
	}
	return false
}

func TestGormStores_WriteWithInjectedClock(t *testing.T) {
	ctx := context.Background()
	clock := WithStoreClock(func() time.Time { return storeClockAt })
	failAfterCapture := errors.New("stop after capture")

	t.Run("category upsert stamps updated_at", func(t *testing.T) {
		db, mock := newMockDB(t)
		mock.ExpectQuery(`INSERT INTO "categories"`).WillReturnError(failAfterCapture)
		vars := recordWrites(db)

		_, err := NewGormCategoryRepository(db, clock).Upsert(ctx, &domain.Category{
			WikidataQID: "Q42", Label: "Douglas Adams", Description: "English author", EntityType: "human",
		})

		require.Error(t, err)
		assert.True(t, boundAt(*vars, storeClockAt), "updated_at should be the injected time")
	})

	t.Run("content metadata update stamps updated_at", func(t *testing.T) {
		db, mock := newMockDB(t)
		mock.ExpectQuery(`UPDATE "contents"`).WillReturnError(failAfterCapture)
		vars := recordWrites(db)

		_, err := NewGormContentRepository(db, clock).UpdateMetadata(ctx, 1, "name", json.RawMessage(`{}`), nil, nil, nil)

		require.Error(t, err)
		assert.True(t, boundAt(*vars, storeClockAt), "updated_at should be the injected time")
	})

	t.Run("import outcome stamps imported_at", func(t *testing.T) {
		db, mock := newMockDB(t)
		mock.ExpectExec(`UPDATE`).WillReturnError(failAfterCapture)
		vars := recordWrites(db)

		err := NewGormImportJobRepository(db, clock).RecordOutcome(ctx, 3, domain.ImportItemStatusImported, nil, nil)

		require.Error(t, err)
		assert.True(t, boundAt(*vars, storeClockAt), "imported_at should be the injected time")
	})
}
