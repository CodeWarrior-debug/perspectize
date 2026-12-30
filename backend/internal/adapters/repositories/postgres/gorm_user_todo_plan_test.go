package postgres

import (
	"context"
	"fmt"
	"testing"

	"github.com/CodeWarrior-debug/perspectize/backend/internal/perf/querycount"
	"github.com/DATA-DOG/go-sqlmock"
	"github.com/stretchr/testify/assert"
	"github.com/stretchr/testify/require"
)

// ownedTodosSQL matches the owner-scoped batch read: the owner predicate is
// bound first, then the content id array.
const ownedTodosSQL = `FROM "user_todos" WHERE user_id = \$1 AND content_id = ANY\(CAST\(\$2 AS bigint\[\]\)\)`

// One statement whatever the number of content rows: 1 row and 50 rows both
// cost exactly one query.
func TestListOwnedByContentIDs_OneQueryForAnyRowCount(t *testing.T) {
	for _, n := range []int{1, 50} {
		t.Run(fmt.Sprintf("%d content rows", n), func(t *testing.T) {
			db, mock := newMockDB(t)
			mock.ExpectQuery(ownedTodosSQL).
				WithArgs(7, sqlmock.AnyArg()).
				WillReturnRows(addUserTodoRow(userTodoRows(), 1))

			c := querycount.Attach(t, db)
			todos, err := NewGormUserTodoRepository(db).ListOwnedByContentIDs(context.Background(), 7, seqIDs(n))
			require.NoError(t, err)
			require.Len(t, todos, 1)
			c.AssertExactly(t, 1)
			require.NoError(t, mock.ExpectationsWereMet())
		})
	}
}

// The owner id is the bound user_id argument, so a query for viewer 9 can only
// ever read viewer 9's rows. The mock rejects any other bound value.
func TestListOwnedByContentIDs_BindsOnlyTheOwner(t *testing.T) {
	db, mock := newMockDB(t)
	mock.ExpectQuery(ownedTodosSQL).
		WithArgs(9, sqlmock.AnyArg()).
		WillReturnRows(userTodoRows())

	todos, err := NewGormUserTodoRepository(db).ListOwnedByContentIDs(context.Background(), 9, []int{11})
	require.NoError(t, err)
	assert.Empty(t, todos)
	require.NoError(t, mock.ExpectationsWereMet())
}

// A signed-out caller (owner 0) and an empty batch issue no statement at all.
func TestListOwnedByContentIDs_NoQueryWithoutOwnerOrContent(t *testing.T) {
	cases := []struct {
		name      string
		ownerID   int
		contentID []int
	}{
		{name: "signed out", ownerID: 0, contentID: []int{11}},
		{name: "empty batch", ownerID: 7, contentID: nil},
	}
	for _, tc := range cases {
		t.Run(tc.name, func(t *testing.T) {
			db, mock := newMockDB(t)
			c := querycount.Attach(t, db)

			todos, err := NewGormUserTodoRepository(db).ListOwnedByContentIDs(context.Background(), tc.ownerID, tc.contentID)
			require.NoError(t, err)
			assert.Empty(t, todos)
			c.AssertExactly(t, 0)
			require.NoError(t, mock.ExpectationsWereMet())
		})
	}
}
