package resolvers

import (
	"context"
	"testing"

	"github.com/stretchr/testify/assert"
	"github.com/stretchr/testify/require"

	"github.com/CodeWarrior-debug/perspectize/backend/internal/adapters/graphql/model"
	"github.com/CodeWarrior-debug/perspectize/backend/internal/core/domain"
	portservices "github.com/CodeWarrior-debug/perspectize/backend/internal/core/ports/services"
)

func stageInput(facts, details map[string]any) model.StageImportFromFileInput {
	return model.StageImportFromFileInput{
		Name: "Blog",
		Items: []*model.StageImportItemInput{{
			ExternalID: "a", URL: "https://example.com/a", Title: "A", Position: 0, Facts: facts, Details: details,
		}},
	}
}

func TestModelToStageImportFileInput_DecodesFactsAndDetails(t *testing.T) {
	in, err := modelToStageImportFileInput(stageInput(
		map[string]any{"kind": "PAGE", "webPageRoles": []any{"BLOG_POST"}, "wordCount": 812, "publishedAt": "2026-05-01T00:00:00Z"},
		map[string]any{"tags": []any{"x"}, "people": []any{map[string]any{"name": "Jo", "role": "author"}}},
	))
	require.NoError(t, err)
	f := in.Items[0].Facts
	assert.Equal(t, domain.ImportItemKindPage, f.Kind)
	assert.Equal(t, []string{"BLOG_POST"}, f.WebPageRoles)
	require.NotNil(t, f.WordCount)
	assert.Equal(t, 812, *f.WordCount)
	require.NotNil(t, f.PublishedAt)
	assert.Equal(t, []string{"x"}, in.Items[0].Details.Tags)
	assert.Equal(t, "Jo", in.Items[0].Details.People[0].Name)
}

// GraphQL cannot send a null row (items is non-null per row), so this guards the
// mapper directly. The message must name the row's position, not its index.
func TestModelToStageImportFileInput_NullRowNamesItsPosition(t *testing.T) {
	valid := &model.StageImportItemInput{ExternalID: "a", URL: "https://example.com/a", Title: "A", Position: 0, Facts: map[string]any{"kind": "PAGE"}}
	in := model.StageImportFromFileInput{Name: "Blog", Items: []*model.StageImportItemInput{valid, nil}}
	_, err := modelToStageImportFileInput(in)
	require.ErrorIs(t, err, domain.ErrInvalidInput)
	assert.Equal(t, "invalid input: row 2 is empty", err.Error())
}

func TestModelToStageImportFileInput_RejectsUnknownKeys(t *testing.T) {
	_, err := modelToStageImportFileInput(stageInput(map[string]any{"kind": "PAGE", "wordCnt": 3}, nil))
	require.ErrorIs(t, err, domain.ErrInvalidInput)
	assert.Contains(t, err.Error(), "row 1")

	_, err = modelToStageImportFileInput(stageInput(map[string]any{"kind": "PAGE"}, map[string]any{"bogus": true}))
	require.ErrorIs(t, err, domain.ErrInvalidInput)

	_, err = modelToStageImportFileInput(stageInput(map[string]any{"wordCount": "many"}, nil))
	require.ErrorIs(t, err, domain.ErrInvalidInput)
}

// stageNoImports never runs: the resolver must refuse a caller with no actor
// before it reaches the service. The directive normally stops this earlier, so
// the resolver's own check is only reachable by calling it directly.
type stageNoImports struct {
	portservices.ImportService
	calls int
}

func (s *stageNoImports) StageImportFromFile(context.Context, *domain.AuthenticatedUser, domain.StageImportFileInput) (*domain.ImportJob, error) {
	s.calls++
	return nil, nil
}

func TestStageImportFromFile_ResolverRefusesWithoutActor(t *testing.T) {
	svc := &stageNoImports{}
	r := &Resolver{ImportService: svc}
	job, err := r.Mutation().StageImportFromFile(context.Background(), stageInput(map[string]any{"kind": "PAGE"}, nil))
	require.Error(t, err)
	assert.Nil(t, job)
	assert.Equal(t, "access denied: authentication required", err.Error())
	assert.Equal(t, 0, svc.calls, "a caller with no actor must not reach the service")
}
