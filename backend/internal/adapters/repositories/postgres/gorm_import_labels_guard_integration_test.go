package postgres

// Run against the local throwaway testdb only; see gorm_import_job_integration_test.go.

import (
	"context"
	"fmt"
	"testing"
	"time"

	"github.com/CodeWarrior-debug/perspectize/backend/internal/core/domain"
	"github.com/stretchr/testify/assert"
	"github.com/stretchr/testify/require"
)

// labelsGuardFixture is a file import with one staged row per id. Rows whose ids
// are in sharedURL stage the same page, which already exists.
type labelsGuardFixture struct {
	*importJobFixture
	jobID, sourceID int
	pageURL         string
}

func newLabelsGuardFixture(t *testing.T, ids []string, sharedURL ...string) labelsGuardFixture {
	t.Helper()
	f := newImportJobFixture(t)
	ctx := context.Background()
	job, err := f.repo.CreateJob(ctx, &domain.ImportJob{
		UserID: f.admin,
		Name:   "blog",
		Sources: []*domain.ImportSource{
			{SourceType: domain.ImportSourceCandidateFile, SourceRef: "blog", DestinationType: domain.ContentTypeWebPage},
		},
	})
	require.NoError(t, err)
	out := labelsGuardFixture{
		importJobFixture: f,
		jobID:            job.ID,
		sourceID:         job.Sources[0].ID,
		pageURL:          fmt.Sprintf("https://blog.example/%d/shared", f.salt),
	}
	shared := map[string]bool{}
	for _, id := range sharedURL {
		shared[id] = true
	}
	var staged []*domain.ImportItemWithDetails
	for i, id := range ids {
		url := fmt.Sprintf("https://blog.example/%d/%s", f.salt, id)
		if shared[id] {
			url = out.pageURL
		}
		staged = append(staged, &domain.ImportItemWithDetails{Item: domain.ImportItem{
			JobID: job.ID, SourceID: out.sourceID, ExternalID: id, DestinationType: domain.ContentTypeWebPage,
			CanonicalURL: url, Title: "Title " + id, Position: i, StatsFetchedAt: time.Now().UTC(),
			Facts: domain.ImportFacts{Kind: domain.ImportItemKindPage},
		}})
	}
	require.NoError(t, f.repo.UpsertItems(ctx, staged))
	require.NoError(t, f.db.Exec(
		`INSERT INTO content (name, url, content_type, added_by_user_id, response) VALUES (?, ?, 'web_page', ?, '{"domain":"blog.example"}')`,
		fmt.Sprintf("page-%d", f.salt), out.pageURL, f.admin).Error)
	return out
}

// assertNothingWritten fails if any staged row or the page carries labels.
func (f labelsGuardFixture) assertNothingWritten(t *testing.T) {
	t.Helper()
	var labelled int
	require.NoError(t, f.db.Raw("SELECT count(*) FROM import_job_items WHERE source_id = ? AND facts -> 'labels' IS NOT NULL", f.sourceID).Scan(&labelled).Error)
	assert.Zero(t, labelled, "staged rows")
	var response string
	require.NoError(t, f.db.Raw("SELECT response::text FROM content WHERE url = ?", f.pageURL).Scan(&response).Error)
	assert.JSONEq(t, `{"domain":"blog.example"}`, response, "page")
}

func TestImportJobIntegration_SetItemLabels_ClosedImportIsReadOnly(t *testing.T) {
	f := newLabelsGuardFixture(t, []string{"a"}, "a")
	ctx := context.Background()
	now := time.Now().UTC()
	require.NoError(t, f.repo.SetClosed(ctx, f.jobID, &now))

	_, err := f.repo.SetItemLabels(ctx, f.sourceID, []domain.ItemLabels{{ExternalID: "a", Labels: []string{"Family"}}})

	require.ErrorIs(t, err, domain.ErrInvalidInput)
	assert.Contains(t, err.Error(), "this import is closed")
	f.assertNothingWritten(t)
}

func TestImportJobIntegration_SetItemLabels_UnknownSource(t *testing.T) {
	f := newImportJobFixture(t)

	_, err := f.repo.SetItemLabels(context.Background(), 2_000_000_000, []domain.ItemLabels{{ExternalID: "a", Labels: []string{"Family"}}})

	require.ErrorIs(t, err, domain.ErrNotFound)
}

func TestImportJobIntegration_SetItemLabels_RowsSharingAPage(t *testing.T) {
	ctx := context.Background()

	t.Run("different labels refuse the whole request", func(t *testing.T) {
		f := newLabelsGuardFixture(t, []string{"a", "b", "c"}, "a", "b")

		_, err := f.repo.SetItemLabels(ctx, f.sourceID, []domain.ItemLabels{
			{ExternalID: "a", Labels: []string{"Family"}},
			{ExternalID: "b", Labels: []string{"Political"}},
			{ExternalID: "c", Labels: []string{"History"}},
		})

		require.ErrorIs(t, err, domain.ErrInvalidInput)
		assert.Contains(t, err.Error(), `"a", "b"`)
		f.assertNothingWritten(t)
	})

	t.Run("the same labels write the page once", func(t *testing.T) {
		f := newLabelsGuardFixture(t, []string{"a", "b"}, "a", "b")

		got, err := f.repo.SetItemLabels(ctx, f.sourceID, []domain.ItemLabels{
			{ExternalID: "a", Labels: []string{"Family"}},
			{ExternalID: "b", Labels: []string{"Family"}},
		})

		require.NoError(t, err)
		assert.Equal(t, 2, got.ItemsUpdated)
		assert.Equal(t, 1, got.PagesUpdated)
	})
}
