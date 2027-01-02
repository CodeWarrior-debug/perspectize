package resolvers_test

import (
	"context"
	"encoding/json"
	"errors"
	"fmt"
	"net/http/httptest"
	"testing"

	"github.com/99designs/gqlgen/graphql/handler"
	"github.com/stretchr/testify/assert"
	"github.com/stretchr/testify/require"

	"github.com/CodeWarrior-debug/perspectize/backend/internal/adapters/graphql/directives"
	"github.com/CodeWarrior-debug/perspectize/backend/internal/adapters/graphql/generated"
	"github.com/CodeWarrior-debug/perspectize/backend/internal/adapters/graphql/resolvers"
	"github.com/CodeWarrior-debug/perspectize/backend/internal/core/domain"
	portservices "github.com/CodeWarrior-debug/perspectize/backend/internal/core/ports/services"
	"github.com/CodeWarrior-debug/perspectize/backend/internal/core/services"
)

// stageImportStub is a hand-written ImportService. Only StageImportFromFile is
// implemented: the embedded nil interface panics if a test reaches any other
// method, which would be a test wiring mistake.
type stageImportStub struct {
	portservices.ImportService
	calls int
	got   domain.StageImportFileInput
	job   *domain.ImportJob
	err   error
}

func (s *stageImportStub) StageImportFromFile(_ context.Context, _ *domain.AuthenticatedUser, in domain.StageImportFileInput) (*domain.ImportJob, error) {
	s.calls++
	s.got = in
	return s.job, s.err
}

// setupStageImportServer wires the resolver with svc as its ImportService. A nil
// svc leaves imports unconfigured, as a server started without them runs. The
// auth-injecting middleware is skipped when signedIn is false.
func setupStageImportServer(svc portservices.ImportService, signedIn bool) *httptest.Server {
	contentRepo := &mockContentRepository{}
	perspectiveRepo := &mockPerspectiveRepository{}
	userRepo := &mockUserRepository{}
	contentService := services.NewContentService(contentRepo, &mockYouTubeClient{}, nil)
	userService := services.NewUserService(userRepo, contentRepo, perspectiveRepo, nil, nil, nil)
	perspectiveService := services.NewPerspectiveService(perspectiveRepo, userRepo)
	categoryService := services.NewCategoryService(&mockCategoryRepository{}, contentRepo, &mockWikidataClient{})
	resolver := resolvers.NewResolver(contentService, userService, perspectiveService, categoryService, nil, nil, nil)
	resolver.ImportService = svc
	directiveRoot := directives.NewDirectiveRoot(contentService, perspectiveService)
	srv := handler.NewDefaultServer(generated.NewExecutableSchema(generated.Config{
		Resolvers:  resolver,
		Directives: generated.DirectiveRoot{Auth: directiveRoot.Auth, Owner: directiveRoot.Owner},
	}))
	if !signedIn {
		return httptest.NewServer(srv)
	}
	return httptest.NewServer(injectAuthMiddleware(srv))
}

const stageImportMutation = `mutation Stage($input: StageImportFromFileInput!) { stageImportFromFile(input: $input) { id } }`

// stageImportVars builds a two-row file. The second row's facts and details are
// caller-supplied so a test can break exactly that row.
func stageImportVars(row2Facts, row2Details any) map[string]any {
	return map[string]any{"input": map[string]any{
		"name": "Blog",
		"items": []any{
			map[string]any{"externalId": "a", "url": "https://example.com/a", "title": "A", "position": 0, "facts": map[string]any{"kind": "PAGE"}},
			map[string]any{"externalId": "b", "url": "https://example.com/b", "title": "B", "position": 1, "facts": row2Facts, "details": row2Details},
		},
	}}
}

func TestStageImportFromFile_ImportsNotConfiguredIsRefused(t *testing.T) {
	server := setupStageImportServer(nil, true)
	defer server.Close()

	result := executeGraphQLVars(t, server, stageImportMutation, stageImportVars(map[string]any{"kind": "PAGE"}, nil))
	require.NotEmpty(t, result.Errors)
	assert.Equal(t, "imports are not configured on this server", result.Errors[0].Message)
}

func TestStageImportFromFile_UnauthenticatedIsRefusedBeforeTheService(t *testing.T) {
	stub := &stageImportStub{job: &domain.ImportJob{ID: 1}}
	server := setupStageImportServer(stub, false)
	defer server.Close()

	result := executeGraphQLVars(t, server, stageImportMutation, stageImportVars(map[string]any{"kind": "PAGE"}, nil))
	require.NotEmpty(t, result.Errors)
	assert.Equal(t, "access denied: authentication required", result.Errors[0].Message)
	assert.Equal(t, 0, stub.calls, "a refused caller must not reach the service")
}

func TestStageImportFromFile_UnknownFactsKeyNamesItsRow(t *testing.T) {
	stub := &stageImportStub{job: &domain.ImportJob{ID: 1}}
	server := setupStageImportServer(stub, true)
	defer server.Close()

	result := executeGraphQLVars(t, server, stageImportMutation, stageImportVars(map[string]any{"kind": "PAGE", "wordCnt": 3}, nil))
	require.NotEmpty(t, result.Errors)
	assert.Equal(t, `invalid input: row 2: facts: json: unknown field "wordCnt"`, result.Errors[0].Message)
	assert.Equal(t, 0, stub.calls, "a bad file must not reach the service")
}

func TestStageImportFromFile_UnknownDetailsKeyNamesItsRow(t *testing.T) {
	stub := &stageImportStub{job: &domain.ImportJob{ID: 1}}
	server := setupStageImportServer(stub, true)
	defer server.Close()

	result := executeGraphQLVars(t, server, stageImportMutation, stageImportVars(
		map[string]any{"kind": "PAGE"},
		map[string]any{"tags": []any{}, "bogus": true},
	))
	require.NotEmpty(t, result.Errors)
	assert.Equal(t, `invalid input: row 2: details: json: unknown field "bogus"`, result.Errors[0].Message)
	assert.Equal(t, 0, stub.calls, "a bad file must not reach the service")
}

func TestStageImportFromFile_ServiceInvalidInputIsShownAsIs(t *testing.T) {
	stub := &stageImportStub{err: fmt.Errorf("%w: file has duplicate externalId", domain.ErrInvalidInput)}
	server := setupStageImportServer(stub, true)
	defer server.Close()

	result := executeGraphQLVars(t, server, stageImportMutation, stageImportVars(map[string]any{"kind": "PAGE"}, nil))
	require.NotEmpty(t, result.Errors)
	assert.Equal(t, "invalid input: file has duplicate externalId", result.Errors[0].Message)
	assert.Equal(t, 1, stub.calls)
}

func TestStageImportFromFile_ServiceUnexpectedErrorIsGeneric(t *testing.T) {
	stub := &stageImportStub{err: errors.New("pool exhausted: 10.0.0.5")}
	server := setupStageImportServer(stub, true)
	defer server.Close()

	result := executeGraphQLVars(t, server, stageImportMutation, stageImportVars(map[string]any{"kind": "PAGE"}, nil))
	require.NotEmpty(t, result.Errors)
	assert.Equal(t, "failed to process import", result.Errors[0].Message, "internal detail must not leak")
}

func TestStageImportFromFile_HappyPathReturnsTheStagedJob(t *testing.T) {
	stub := &stageImportStub{job: &domain.ImportJob{ID: 5, Name: "Blog"}}
	server := setupStageImportServer(stub, true)
	defer server.Close()

	result := executeGraphQLVars(t, server, stageImportMutation, stageImportVars(
		map[string]any{"kind": "PAGE", "wordCount": 812},
		map[string]any{"tags": []any{"x"}},
	))
	require.Empty(t, result.Errors)
	var data struct {
		StageImportFromFile struct {
			ID string `json:"id"`
		} `json:"stageImportFromFile"`
	}
	require.NoError(t, json.Unmarshal(result.Data, &data))
	assert.Equal(t, "5", data.StageImportFromFile.ID)

	require.Equal(t, 1, stub.calls)
	require.Len(t, stub.got.Items, 2)
	assert.Equal(t, "b", stub.got.Items[1].ExternalID)
	assert.Equal(t, []string{"x"}, stub.got.Items[1].Details.Tags)
}
