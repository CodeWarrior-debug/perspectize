package services_test

import (
	"context"
	"fmt"
	"testing"

	"github.com/stretchr/testify/assert"
	"github.com/stretchr/testify/require"

	"github.com/CodeWarrior-debug/perspectize/backend/internal/core/domain"
)

func TestStageImportFromFile_NormalisesLabels(t *testing.T) {
	svc, repo := newFileStagingService()
	rows := fileRows(1)
	rows[0].Facts.Labels = []string{" History ", "History"}

	_, err := svc.StageImportFromFile(context.Background(), importAdmin, domain.StageImportFileInput{Name: "x", Items: rows})
	require.NoError(t, err)
	assert.Equal(t, []string{"History"}, repo.lastUpsert[0].Item.Facts.Labels)

	rows[0].Facts.Labels = []string{""}
	_, err = svc.StageImportFromFile(context.Background(), importAdmin, domain.StageImportFileInput{Name: "x", Items: rows})
	require.ErrorIs(t, err, domain.ErrInvalidInput)
	assert.Contains(t, err.Error(), "row 1")
}

func TestImportWebPage_CopiesLabelsToThePage(t *testing.T) {
	repo := newFakeImportRepo()
	creator := &pageCreator{fakeCreator: &fakeCreator{}}
	job, ids := stagePages(t, repo, []*string{nil}, 1)
	repo.items[ids[0][0]].Item.Facts.Labels = []string{"Political"}

	_, err := newPageImportService(repo, creator).ImportItems(context.Background(), importAdmin, job.ID, ids[0])
	require.NoError(t, err)

	_, pages := creator.calls()
	require.Len(t, pages, 1)
	assert.Equal(t, []string{"Political"}, pages[0].Prefetched.Labels)
}

func TestSetImportItemLabels_AdminOnly(t *testing.T) {
	svc, repo := newFileStagingService()
	_, err := svc.SetImportItemLabels(context.Background(), importUser, 1, []domain.ItemLabels{{ExternalID: "a"}})
	assert.ErrorIs(t, err, domain.ErrForbidden)
	_, err = svc.SetImportItemLabels(context.Background(), nil, 1, []domain.ItemLabels{{ExternalID: "a"}})
	assert.ErrorIs(t, err, domain.ErrForbidden)
	assert.Zero(t, repo.labelCalls)
}

func TestSetImportItemLabels_RefusesTheWholeRequest(t *testing.T) {
	tooMany := make([]domain.ItemLabels, domain.MaxStagedFileItems+1)
	for i := range tooMany {
		tooMany[i] = domain.ItemLabels{ExternalID: fmt.Sprint(i)}
	}
	cases := map[string][]domain.ItemLabels{
		"no entries":      nil,
		"too many":        tooMany,
		"blank id":        {{ExternalID: " "}},
		"id twice":        {{ExternalID: "a"}, {ExternalID: "a"}},
		"bad later label": {{ExternalID: "a", Labels: []string{"ok"}}, {ExternalID: "b", Labels: []string{""}}},
	}
	for name, items := range cases {
		t.Run(name, func(t *testing.T) {
			svc, repo := newFileStagingService()
			_, err := svc.SetImportItemLabels(context.Background(), importAdmin, 1, items)
			assert.ErrorIs(t, err, domain.ErrInvalidInput)
			assert.Zero(t, repo.labelCalls)
		})
	}
}

func TestSetImportItemLabels_SendsNormalisedLabels(t *testing.T) {
	svc, repo := newFileStagingService()
	_, err := svc.SetImportItemLabels(context.Background(), importAdmin, 7, []domain.ItemLabels{
		{ExternalID: "a", Labels: []string{" Family", "Family"}},
		{ExternalID: "b", Labels: []string{}},
	})
	require.NoError(t, err)
	assert.Equal(t, 1, repo.labelCalls)
	assert.Equal(t, 7, repo.labelSource)
	assert.Equal(t, []domain.ItemLabels{{ExternalID: "a", Labels: []string{"Family"}}, {ExternalID: "b", Labels: []string{}}}, repo.labelItems)
}
