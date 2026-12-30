package postgres

import (
	"context"
	"fmt"
	"testing"

	"github.com/DATA-DOG/go-sqlmock"
	"github.com/stretchr/testify/assert"
	"github.com/stretchr/testify/require"

	"github.com/CodeWarrior-debug/perspectize/backend/internal/core/domain"
	"github.com/CodeWarrior-debug/perspectize/backend/internal/perf/querycount"
)

func TestQueryCount_ImportSetItemLabels_IsOneStatementForAnyBatchSize(t *testing.T) {
	for _, n := range []int{1, 50} {
		db, mock := newMockDB(t)
		mock.ExpectQuery(`UPDATE import_job_items`).
			WillReturnRows(sqlmock.NewRows([]string{"open", "conflicting", "items_updated", "pages_updated", "unknown"}).
				AddRow(true, nil, 2, 1, []byte(`["gone"]`)))
		items := make([]domain.ItemLabels, n)
		for i := range items {
			items[i] = domain.ItemLabels{ExternalID: fmt.Sprint(i), Labels: []string{"History"}}
		}

		c := querycount.Attach(t, db)
		got, err := NewGormImportJobRepository(db).SetItemLabels(context.Background(), 3, items)
		require.NoError(t, err)

		c.AssertExactly(t, 1)
		assert.Equal(t, domain.SetLabelsResult{ItemsUpdated: 2, PagesUpdated: 1, UnknownExternalIDs: []string{"gone"}}, got)
		assertAllExpectationsMet(t, mock)
	}
}

func TestQueryCount_ImportSetItemLabels_EmptyInputIssuesNothing(t *testing.T) {
	db, mock := newMockDB(t)
	c := querycount.Attach(t, db)
	_, err := NewGormImportJobRepository(db).SetItemLabels(context.Background(), 3, nil)
	require.NoError(t, err)
	c.AssertExactly(t, 0)
	assertAllExpectationsMet(t, mock)
}
