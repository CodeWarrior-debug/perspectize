package resolvers_test

import (
	"context"
	"net/http/httptest"
	"testing"

	"github.com/99designs/gqlgen/graphql/handler"
	"github.com/stretchr/testify/assert"
	"github.com/stretchr/testify/require"

	"github.com/CodeWarrior-debug/perspectize/backend/internal/adapters/graphql/dataloader"
	"github.com/CodeWarrior-debug/perspectize/backend/internal/adapters/graphql/directives"
	"github.com/CodeWarrior-debug/perspectize/backend/internal/adapters/graphql/generated"
	"github.com/CodeWarrior-debug/perspectize/backend/internal/adapters/graphql/resolvers"
	"github.com/CodeWarrior-debug/perspectize/backend/internal/core/domain"
	"github.com/CodeWarrior-debug/perspectize/backend/internal/core/services"
)

// setupTestServerWithLoaders mirrors setupTestServer but installs the
// per-request dataloader middleware, so relatedContent takes the loader path.
func setupTestServerWithLoaders(repo *mockContentRepository) *httptest.Server {
	contentService := services.NewContentService(repo, &mockYouTubeClient{}, nil)
	perspectiveRepo := &mockPerspectiveRepository{}
	userRepo := &mockUserRepository{}
	userService := services.NewUserService(userRepo, repo, perspectiveRepo, nil, nil, nil)
	perspectiveService := services.NewPerspectiveService(perspectiveRepo, userRepo)
	categoryService := services.NewCategoryService(&mockCategoryRepository{}, repo, &mockWikidataClient{})
	resolver := resolvers.NewResolver(contentService, userService, perspectiveService, categoryService, nil, nil, nil, nil)
	directiveRoot := directives.NewDirectiveRoot(contentService, perspectiveService)
	srv := handler.NewDefaultServer(generated.NewExecutableSchema(generated.Config{
		Resolvers: resolver,
		Directives: generated.DirectiveRoot{
			Auth:  directiveRoot.Auth,
			Owner: directiveRoot.Owner,
		},
	}))
	loaders := dataloader.Middleware(dataloader.Services{Content: contentService})
	return httptest.NewServer(loaders(injectAuthMiddleware(srv)))
}

// Through the loader: a deleted item (absent from the batch) and a hidden item
// are skipped, and the readable one is returned with no error.
func TestRelatedContent_LoaderSkipsDeletedAndHiddenItems(t *testing.T) {
	repo := &mockContentRepository{
		getByIDFn: func(ctx context.Context, id int) (*domain.Content, error) {
			switch id {
			case 5:
				return claimOwnedBy(5, 1, `{"relatedContentIds":[7,8,9]}`), nil
			case 7:
				return plainContent(7, 2), nil
			case 8:
				hidden := plainContent(8, 2)
				hidden.Privacy = domain.PrivacyPrivate
				return hidden, nil
			}
			return nil, domain.ErrNotFound // 9 was deleted
		},
	}
	server := setupTestServerWithLoaders(repo)
	defer server.Close()

	result := executeGraphQL(t, server, `{ contentByID(id: "5") { relatedContent { id } } }`)
	require.Empty(t, result.Errors)
	assert.JSONEq(t, `{"contentByID": {"relatedContent": [{"id": "7"}]}}`, string(result.Data))
}
