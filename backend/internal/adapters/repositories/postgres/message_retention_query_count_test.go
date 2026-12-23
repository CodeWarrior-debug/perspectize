package postgres

import (
	"context"
	"errors"
	"testing"

	"github.com/DATA-DOG/go-sqlmock"
	"github.com/stretchr/testify/assert"
	"github.com/stretchr/testify/require"

	"github.com/CodeWarrior-debug/perspectize/backend/internal/perf/querycount"
)

// One prune sweep is a single DELETE ... USING statement, whatever the number
// of threads it touches. A disabled sweep never reaches the database.
func TestQueryCount_PruneToNewest_IsOneStatementOnEveryPath(t *testing.T) {
	ctx := context.Background()

	t.Run("sweep deletes in one statement", func(t *testing.T) {
		db, mock := newMockDB(t)
		mock.ExpectExec(`DELETE FROM messages`).WithArgs(10).WillReturnResult(sqlmock.NewResult(0, 3))

		c := querycount.Attach(t, db)
		n, err := NewGormMessageRepository(db).PruneToNewest(ctx, 10)

		require.NoError(t, err)
		assert.Equal(t, int64(3), n)
		c.AssertExactly(t, 1)
		assertAllExpectationsMet(t, mock)
	})

	t.Run("statement error is one statement", func(t *testing.T) {
		db, mock := newMockDB(t)
		mock.ExpectExec(`DELETE FROM messages`).WithArgs(10).WillReturnError(errors.New("boom"))

		c := querycount.Attach(t, db)
		_, err := NewGormMessageRepository(db).PruneToNewest(ctx, 10)

		require.Error(t, err)
		c.AssertExactly(t, 1)
		assertAllExpectationsMet(t, mock)
	})

	t.Run("non-positive bound issues no statement", func(t *testing.T) {
		for _, max := range []int{0, -1} {
			db, mock := newMockDB(t)

			c := querycount.Attach(t, db)
			n, err := NewGormMessageRepository(db).PruneToNewest(ctx, max)

			require.NoError(t, err)
			assert.Equal(t, int64(0), n)
			c.AssertExactly(t, 0)
			assertAllExpectationsMet(t, mock)
		}
	})
}
