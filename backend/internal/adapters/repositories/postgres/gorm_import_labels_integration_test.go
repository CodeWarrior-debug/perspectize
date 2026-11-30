package postgres

// Run against the local throwaway testdb only; see gorm_import_job_integration_test.go.

import (
	"context"
	"fmt"
	"testing"
	"time"

	"github.com/CodeWarrior-debug/perspectize/backend/internal/core/domain"
	"github.com/CodeWarrior-debug/perspectize/backend/internal/perf/querycount"
	"github.com/stretchr/testify/assert"
	"github.com/stretchr/testify/require"
)

func TestImportJobIntegration_SetItemLabels(t *testing.T) {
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
	source := job.Sources[0].ID

	pageURL := func(id string) string { return fmt.Sprintf("https://blog.example/%d/%s", f.salt, id) }
	var staged []*domain.ImportItemWithDetails
	for i, id := range []string{"a", "b"} {
		staged = append(staged, &domain.ImportItemWithDetails{Item: domain.ImportItem{
			JobID: job.ID, SourceID: source, ExternalID: id, DestinationType: domain.ContentTypeWebPage,
			CanonicalURL: pageURL(id), Title: "Title " + id, Position: i, StatsFetchedAt: time.Now().UTC(),
			Facts: domain.ImportFacts{Kind: domain.ImportItemKindPage},
		}})
	}
	require.NoError(t, f.repo.UpsertItems(ctx, staged))
	require.NoError(t, f.db.Exec(
		`INSERT INTO content (name, url, content_type, added_by_user_id, response) VALUES (?, ?, 'web_page', ?, '{"domain":"blog.example"}')`,
		fmt.Sprintf("page-%d", f.salt), pageURL("a"), f.admin).Error)

	response := func() string {
		var out string
		require.NoError(t, f.db.Raw("SELECT response::text FROM content WHERE url = ?", pageURL("a")).Scan(&out).Error)
		return out
	}

	c := querycount.Attach(t, f.db)
	got, err := f.repo.SetItemLabels(ctx, source, []domain.ItemLabels{
		{ExternalID: "a", Labels: []string{"Family", "History"}},
		{ExternalID: "b", Labels: []string{"Political"}},
		{ExternalID: "gone", Labels: []string{"History"}},
	})
	require.NoError(t, err)
	c.AssertExactly(t, 1)
	assert.Equal(t, domain.SetLabelsResult{ItemsUpdated: 2, PagesUpdated: 1, UnknownExternalIDs: []string{"gone"}}, got)

	items, err := f.repo.ListItems(ctx, job.ID)
	require.NoError(t, err)
	require.Len(t, items, 2)
	assert.Equal(t, []string{"Family", "History"}, items[0].Facts.Labels)
	assert.Equal(t, domain.ImportItemKindPage, items[0].Facts.Kind, "other facts are kept")
	assert.Equal(t, "Title a", items[0].Title)
	assert.Nil(t, items[0].ImportStatus)
	assert.Equal(t, []string{"Political"}, items[1].Facts.Labels)
	assert.JSONEq(t, `{"domain":"blog.example","labels":["Family","History"]}`, response())

	got, err = f.repo.SetItemLabels(ctx, source, []domain.ItemLabels{{ExternalID: "a", Labels: []string{}}})
	require.NoError(t, err)
	assert.Equal(t, 1, got.PagesUpdated)
	assert.Empty(t, got.UnknownExternalIDs)
	assert.JSONEq(t, `{"domain":"blog.example"}`, response())
	var facts string
	require.NoError(t, f.db.Raw("SELECT facts::text FROM import_job_items WHERE source_id = ? AND external_id = 'a'", source).Scan(&facts).Error)
	assert.NotContains(t, facts, "labels")
}
