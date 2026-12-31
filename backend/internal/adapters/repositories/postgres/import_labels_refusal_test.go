package postgres

import (
	"context"
	"testing"

	"github.com/DATA-DOG/go-sqlmock"
	"github.com/stretchr/testify/assert"
	"github.com/stretchr/testify/require"

	"github.com/CodeWarrior-debug/perspectize/backend/internal/core/domain"
	"github.com/CodeWarrior-debug/perspectize/backend/internal/perf/querycount"
)

func TestImportSetItemLabels_Refusals(t *testing.T) {
	cases := map[string]struct {
		open        any
		conflicting any
		want        error
		message     string
	}{
		"no such source": {open: nil, want: domain.ErrNotFound, message: "import source 3"},
		"closed import":  {open: false, want: domain.ErrInvalidInput, message: "this import is closed"},
		"one page, different labels": {
			open: true, conflicting: []byte(`["a","b","c","d","e","f"]`),
			want: domain.ErrInvalidInput, message: `"a", "b", "c", "d", "e" are the same page`,
		},
	}
	for name, tc := range cases {
		t.Run(name, func(t *testing.T) {
			db, mock := newMockDB(t)
			mock.ExpectQuery(`UPDATE import_job_items`).
				WillReturnRows(sqlmock.NewRows([]string{"open", "conflicting", "items_updated", "pages_updated", "unknown"}).
					AddRow(tc.open, tc.conflicting, 0, 0, []byte(`["a"]`)))

			c := querycount.Attach(t, db)

			got, err := NewGormImportJobRepository(db).SetItemLabels(context.Background(), 3,
				[]domain.ItemLabels{{ExternalID: "a", Labels: []string{"History"}}})

			c.AssertExactly(t, 1)
			require.ErrorIs(t, err, tc.want)
			assert.Contains(t, err.Error(), tc.message)
			assert.Equal(t, domain.SetLabelsResult{}, got)
			assertAllExpectationsMet(t, mock)
		})
	}
}
