package resolvers_test

import (
	"context"
	"encoding/json"
	"fmt"
	"net/http"
	"net/http/httptest"
	"strings"
	"testing"

	"github.com/99designs/gqlgen/graphql/handler"
	auth "github.com/CodeWarrior-debug/perspectize/backend/internal/adapters/auth"
	"github.com/CodeWarrior-debug/perspectize/backend/internal/adapters/graphql/directives"
	"github.com/CodeWarrior-debug/perspectize/backend/internal/adapters/graphql/generated"
	"github.com/CodeWarrior-debug/perspectize/backend/internal/adapters/graphql/resolvers"
	"github.com/CodeWarrior-debug/perspectize/backend/internal/core/domain"
	portservices "github.com/CodeWarrior-debug/perspectize/backend/internal/core/ports/services"
	"github.com/CodeWarrior-debug/perspectize/backend/internal/core/services"
	apiserver "github.com/CodeWarrior-debug/perspectize/backend/internal/server"
	"github.com/stretchr/testify/assert"
	"github.com/stretchr/testify/require"
)

// mockContentRepository implements repositories.ContentRepository for testing
type mockContentRepository struct {
	createFn           func(ctx context.Context, content *domain.Content) (*domain.Content, error)
	getByIDFn          func(ctx context.Context, id int) (*domain.Content, error)
	getByURLFn         func(ctx context.Context, url string) (*domain.Content, error)
	getOrCreateByURLFn func(ctx context.Context, content *domain.Content) (*domain.Content, bool, error)
	updateMetadataFn   func(ctx context.Context, id int, name string, response json.RawMessage, length *int, lengthUnits *string, lengthDisplay *domain.LengthDisplay) (*domain.Content, error)
	listFn             func(ctx context.Context, params domain.ContentListParams) (*domain.PaginatedContent, error)

	setDisplayTitleFn   func(ctx context.Context, contentID int, title string) (string, error)
	clearDisplayTitleFn func(ctx context.Context, contentID int) error

	createClaimFn      func(ctx context.Context, claim *domain.Content, linkedIDs []int) (*domain.Content, error)
	updateClaimFn      func(ctx context.Context, id, ownerID int, build func(current *domain.Content) (domain.ClaimChange, error)) (*domain.Content, error)
	deleteOwnedClaimFn func(ctx context.Context, id, ownerID int) error
	lockedClaimIDsFn   func(ctx context.Context, ids []int) (map[int]bool, error)
}

func (m *mockContentRepository) Create(ctx context.Context, content *domain.Content) (*domain.Content, error) {
	if m.createFn != nil {
		return m.createFn(ctx, content)
	}
	return content, nil
}

func (m *mockContentRepository) GetByID(ctx context.Context, id int) (*domain.Content, error) {
	if m.getByIDFn != nil {
		return m.getByIDFn(ctx, id)
	}
	return nil, domain.ErrNotFound
}

func (m *mockContentRepository) GetByIDs(ctx context.Context, ids []int) ([]*domain.Content, error) {
	out := []*domain.Content{}
	for _, id := range ids {
		if c, err := m.GetByID(ctx, id); err == nil && c != nil {
			out = append(out, c)
		}
	}
	return out, nil
}

func (m *mockContentRepository) GetByURL(ctx context.Context, url string) (*domain.Content, error) {
	if m.getByURLFn != nil {
		return m.getByURLFn(ctx, url)
	}
	return nil, domain.ErrNotFound
}

func (m *mockContentRepository) GetOrCreateByURL(ctx context.Context, content *domain.Content, refreshOnConflict bool) (*domain.Content, bool, error) {
	if m.getOrCreateByURLFn != nil {
		return m.getOrCreateByURLFn(ctx, content)
	}
	return content, false, nil
}

func (m *mockContentRepository) UpdateMetadata(ctx context.Context, id int, name string, response json.RawMessage, length *int, lengthUnits *string, lengthDisplay *domain.LengthDisplay) (*domain.Content, error) {
	if m.updateMetadataFn != nil {
		return m.updateMetadataFn(ctx, id, name, response, length, lengthUnits, lengthDisplay)
	}
	return nil, domain.ErrNotFound
}

func (m *mockContentRepository) List(ctx context.Context, params domain.ContentListParams) (*domain.PaginatedContent, error) {
	if m.listFn != nil {
		return m.listFn(ctx, params)
	}
	return &domain.PaginatedContent{Items: []*domain.Content{}}, nil
}

func (m *mockContentRepository) ReassignByUser(ctx context.Context, fromUserID, toUserID int) error {
	return nil
}

func (m *mockContentRepository) DeleteOwnedClaim(ctx context.Context, id, ownerID int) error {
	if m.deleteOwnedClaimFn != nil {
		return m.deleteOwnedClaimFn(ctx, id, ownerID)
	}
	return nil
}

func (m *mockContentRepository) AnonymizeOwnedClaim(ctx context.Context, id, ownerID int) error {
	return nil
}

func (m *mockContentRepository) UpdateClaim(ctx context.Context, id, ownerID int, build func(current *domain.Content) (domain.ClaimChange, error)) (*domain.Content, error) {
	if m.updateClaimFn != nil {
		return m.updateClaimFn(ctx, id, ownerID, build)
	}
	return nil, domain.ErrNotFound
}

func (m *mockContentRepository) LockedClaimIDs(ctx context.Context, ids []int) (map[int]bool, error) {
	if m.lockedClaimIDsFn != nil {
		return m.lockedClaimIDsFn(ctx, ids)
	}
	return map[int]bool{}, nil
}

func (m *mockContentRepository) CreateClaim(ctx context.Context, claim *domain.Content, linkedIDs []int) (*domain.Content, error) {
	if m.createClaimFn != nil {
		return m.createClaimFn(ctx, claim, linkedIDs)
	}
	return m.Create(ctx, claim)
}

// UpdatePrimaryCategoryID emulates UPDATE ... RETURNING against getByIDFn's
// row: missing content is ErrNotFound, otherwise the row with the new FK.
func (m *mockContentRepository) UpdatePrimaryCategoryID(ctx context.Context, contentID int, categoryID *int, viewerID int) (*domain.Content, error) {
	got, err := m.GetByID(ctx, contentID)
	if err != nil {
		return nil, err
	}
	if !got.VisibleTo(viewerID) {
		return nil, domain.ErrNotFound
	}
	cp := *got
	cp.PrimaryCategoryID = categoryID
	return &cp, nil
}

// mockYouTubeClient implements services.YouTubeClient for testing
type mockYouTubeClient struct {
	getVideoMetadataFn func(ctx context.Context, videoID string) (*portservices.VideoMetadata, error)
	extractVideoIDFn   func(url string) (string, error)
}

func (m *mockYouTubeClient) GetVideoMetadata(ctx context.Context, videoID string) (*portservices.VideoMetadata, error) {
	if m.getVideoMetadataFn != nil {
		return m.getVideoMetadataFn(ctx, videoID)
	}
	return nil, fmt.Errorf("not implemented")
}

func (m *mockYouTubeClient) ExtractVideoID(url string) (string, error) {
	if m.extractVideoIDFn != nil {
		return m.extractVideoIDFn(url)
	}
	// Default implementation for common test case
	return "dQw4w9WgXcQ", nil
}

// mockUserRepository implements repositories.UserRepository for testing
type mockUserRepository struct {
	createFn        func(ctx context.Context, user *domain.User) (*domain.User, error)
	getByIDFn       func(ctx context.Context, id int) (*domain.User, error)
	getByUsernameFn func(ctx context.Context, username string) (*domain.User, error)
	getByEmailFn    func(ctx context.Context, email string) (*domain.User, error)
	listAllFn       func(ctx context.Context) ([]*domain.User, error)
}

func (m *mockUserRepository) Create(ctx context.Context, user *domain.User) (*domain.User, error) {
	if m.createFn != nil {
		return m.createFn(ctx, user)
	}
	user.ID = 1
	return user, nil
}

func (m *mockUserRepository) GetByID(ctx context.Context, id int) (*domain.User, error) {
	if m.getByIDFn != nil {
		return m.getByIDFn(ctx, id)
	}
	return nil, domain.ErrNotFound
}

func (m *mockUserRepository) GetByIDs(ctx context.Context, ids []int) ([]*domain.User, error) {
	out := []*domain.User{}
	for _, id := range ids {
		if u, err := m.GetByID(ctx, id); err == nil && u != nil {
			out = append(out, u)
		}
	}
	return out, nil
}

func (m *mockUserRepository) GetByClerkID(ctx context.Context, clerkID string) (*domain.User, error) {
	return nil, domain.ErrNotFound
}

func (m *mockUserRepository) GetByUsername(ctx context.Context, username string) (*domain.User, error) {
	if m.getByUsernameFn != nil {
		return m.getByUsernameFn(ctx, username)
	}
	return nil, domain.ErrNotFound
}

func (m *mockUserRepository) GetByEmail(ctx context.Context, email string) (*domain.User, error) {
	if m.getByEmailFn != nil {
		return m.getByEmailFn(ctx, email)
	}
	return nil, domain.ErrNotFound
}

func (m *mockUserRepository) ListAll(ctx context.Context) ([]*domain.User, error) {
	if m.listAllFn != nil {
		return m.listAllFn(ctx)
	}
	return []*domain.User{}, nil
}

func (m *mockUserRepository) Update(ctx context.Context, user *domain.User) (*domain.User, error) {
	return user, nil
}

func (m *mockUserRepository) Delete(ctx context.Context, id int) error {
	return nil
}

func (m *mockUserRepository) CreateFromClerk(ctx context.Context, clerkID string, username string, email string) (*domain.User, error) {
	return nil, domain.ErrNotFound
}

func (m *mockUserRepository) UpdateByClerkID(ctx context.Context, clerkID string, username string, email string) error {
	return domain.ErrNotFound
}

func (m *mockUserRepository) DeactivateByClerkID(ctx context.Context, clerkID string) error {
	return domain.ErrNotFound
}

func (m *mockUserRepository) UpdateOnboarding(ctx context.Context, userID int, onboarding domain.UserOnboarding) (*domain.User, error) {
	return &domain.User{ID: userID, Onboarding: onboarding}, nil
}

func (m *mockUserRepository) SetOnboardingDisplayNextSession(ctx context.Context, userID int, display bool) (*domain.User, error) {
	u, err := m.GetByID(ctx, userID)
	if err != nil || u.IsSentinel() {
		return nil, domain.ErrNotFound // mirrors WHERE id = ? AND role <> 'sentinel'
	}
	u.Onboarding.DisplayNextSession = display
	return u, nil
}

// mockPerspectiveRepository implements repositories.PerspectiveRepository for testing
type mockPerspectiveRepository struct {
	createFn       func(ctx context.Context, p *domain.Perspective) (*domain.Perspective, error)
	getByIDFn      func(ctx context.Context, id int) (*domain.Perspective, error)
	updateFn       func(ctx context.Context, p *domain.Perspective, ownerUserID int) (*domain.Perspective, error)
	deleteFn       func(ctx context.Context, id int, ownerUserID int) error
	listFn         func(ctx context.Context, params domain.PerspectiveListParams) (*domain.PaginatedPerspectives, error)
	aggregateFn    func(ctx context.Context, contentIDs []int) (map[int]*domain.PerspectiveAggregate, error)
	visibleCountFn func(ctx context.Context, contentIDs []int, viewerID *int) (map[int]int, error)
}

func (m *mockPerspectiveRepository) Create(ctx context.Context, p *domain.Perspective) (*domain.Perspective, error) {
	if m.createFn != nil {
		return m.createFn(ctx, p)
	}
	p.ID = 1
	return p, nil
}

func (m *mockPerspectiveRepository) GetByID(ctx context.Context, id int) (*domain.Perspective, error) {
	if m.getByIDFn != nil {
		return m.getByIDFn(ctx, id)
	}
	return nil, domain.ErrNotFound
}

func (m *mockPerspectiveRepository) Update(ctx context.Context, p *domain.Perspective, ownerUserID int) (*domain.Perspective, error) {
	if m.updateFn != nil {
		return m.updateFn(ctx, p, ownerUserID)
	}
	return p, nil
}

func (m *mockPerspectiveRepository) Delete(ctx context.Context, id int, ownerUserID int) error {
	if m.deleteFn != nil {
		return m.deleteFn(ctx, id, ownerUserID)
	}
	return nil
}

func (m *mockPerspectiveRepository) List(ctx context.Context, params domain.PerspectiveListParams) (*domain.PaginatedPerspectives, error) {
	if m.listFn != nil {
		return m.listFn(ctx, params)
	}
	return &domain.PaginatedPerspectives{Items: []*domain.Perspective{}}, nil
}

func (m *mockPerspectiveRepository) ReassignByUser(ctx context.Context, fromUserID, toUserID int) error {
	return nil
}

func (m *mockPerspectiveRepository) AggregateByContentIDs(ctx context.Context, contentIDs []int) (map[int]*domain.PerspectiveAggregate, error) {
	if m.aggregateFn != nil {
		return m.aggregateFn(ctx, contentIDs)
	}
	return map[int]*domain.PerspectiveAggregate{}, nil
}

func (m *mockPerspectiveRepository) CountVisibleByContentIDs(ctx context.Context, contentIDs []int, viewerID *int) (map[int]int, error) {
	if m.visibleCountFn != nil {
		return m.visibleCountFn(ctx, contentIDs, viewerID)
	}
	return map[int]int{}, nil
}

func (m *mockPerspectiveRepository) FeelingStats(ctx context.Context, contentID *int, emoji string, label *string, viewerID *int) (*domain.FeelingStats, error) {
	return &domain.FeelingStats{Emoji: emoji, Label: label}, nil
}

func (m *mockPerspectiveRepository) CustomFieldStats(ctx context.Context, contentID *int, key string, viewerID *int) (*domain.CustomFieldStats, error) {
	return &domain.CustomFieldStats{Key: key}, nil
}

// mockCategoryRepository implements repositories.CategoryRepository for testing
type mockCategoryRepository struct{}

func (m *mockCategoryRepository) Upsert(ctx context.Context, category *domain.Category) (*domain.Category, error) {
	category.ID = 1
	return category, nil
}

func (m *mockCategoryRepository) GetByID(ctx context.Context, id int) (*domain.Category, error) {
	return nil, domain.ErrNotFound
}

func (m *mockCategoryRepository) GetByIDs(ctx context.Context, ids []int) ([]*domain.Category, error) {
	return []*domain.Category{}, nil
}

// mockWikidataClient implements services.WikidataClient for testing
type mockWikidataClient struct{}

func (m *mockWikidataClient) Search(ctx context.Context, query string, language string, limit int) ([]domain.WikidataSearchResult, error) {
	return []domain.WikidataSearchResult{}, nil
}

func (m *mockWikidataClient) GetWikipediaURL(ctx context.Context, qid string) (string, error) {
	return "", nil
}

// graphqlResponse represents a generic GraphQL JSON response
type graphqlResponse struct {
	Data   json.RawMessage `json:"data"`
	Errors []struct {
		Message    string         `json:"message"`
		Extensions map[string]any `json:"extensions"`
	} `json:"errors"`
}

// injectAuthMiddleware is a test HTTP middleware that injects an AuthenticatedUser
// into the context, simulating a logged-in user for directive tests.
func injectAuthMiddleware(next http.Handler) http.Handler {
	return http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		authUser := &domain.AuthenticatedUser{
			ID:       1,
			ClerkID:  "clerk_test_user",
			Username: "testuser",
			Email:    "test@example.com",
			Role:     domain.UserRoleDefault,
		}
		ctx := auth.WithAuthenticatedUser(r.Context(), authUser)
		next.ServeHTTP(w, r.WithContext(ctx))
	})
}

// setupTestServer creates a test GraphQL server with the given mock dependencies.
// Wires auth directives and injects an authenticated user context via auth middleware
// so mutation tests pass the @auth directive check.
func setupTestServer(repo *mockContentRepository, ytClient *mockYouTubeClient) *httptest.Server {
	return setupTestServerWithRepos(repo, ytClient, &mockPerspectiveRepository{}, &mockUserRepository{})
}

// setupTestServerWithRepos is like setupTestServer but lets the caller supply
// mockPerspectiveRepository/mockUserRepository (e.g. to assert on createPerspective
// calls or stub GetByID for the resolver's post-auth user lookup).
func setupTestServerWithRepos(repo *mockContentRepository, ytClient *mockYouTubeClient, perspectiveRepo *mockPerspectiveRepository, userRepo *mockUserRepository) *httptest.Server {
	categoryRepo := &mockCategoryRepository{}
	wikidataClient := &mockWikidataClient{}
	contentService := services.NewContentService(repo, ytClient, nil)
	userService := services.NewUserService(userRepo, repo, perspectiveRepo, nil, nil, nil)
	perspectiveService := services.NewPerspectiveService(perspectiveRepo, userRepo)
	categoryService := services.NewCategoryService(categoryRepo, repo, wikidataClient)
	resolver := resolvers.NewResolver(contentService, userService, perspectiveService, categoryService, nil, nil, nil, nil)
	directiveRoot := directives.NewDirectiveRoot(contentService, perspectiveService)
	gqlConfig := generated.Config{
		Resolvers: resolver,
		Directives: generated.DirectiveRoot{
			Auth:  directiveRoot.Auth,
			Owner: directiveRoot.Owner,
		},
	}
	apiserver.ApplyFieldComplexity(&gqlConfig)
	srv := handler.NewDefaultServer(generated.NewExecutableSchema(gqlConfig))

	// Wrap with test middleware that injects an authenticated user context
	authHandler := injectAuthMiddleware(srv)
	return httptest.NewServer(authHandler)
}

// executeGraphQL sends a GraphQL query to the test server and returns the response.
// Authentication is handled by the injectAuthMiddleware in the test server setup.
func executeGraphQL(t *testing.T, server *httptest.Server, query string) graphqlResponse {
	t.Helper()

	body := fmt.Sprintf(`{"query": %s}`, jsonString(query))
	req, err := http.NewRequest("POST", server.URL, strings.NewReader(body))
	require.NoError(t, err)
	req.Header.Set("Content-Type", "application/json")

	resp, err := http.DefaultClient.Do(req)
	require.NoError(t, err)
	defer resp.Body.Close()

	var result graphqlResponse
	err = json.NewDecoder(resp.Body).Decode(&result)
	require.NoError(t, err)

	return result
}

// jsonString encodes a string as a JSON string value
func jsonString(s string) string {
	b, _ := json.Marshal(s)
	return string(b)
}

// --- Content Query Tests ---

func TestContentQuery_Success(t *testing.T) {
	url := "https://youtube.com/watch?v=abc123"
	repo := &mockContentRepository{
		getByIDFn: func(ctx context.Context, id int) (*domain.Content, error) {
			return &domain.Content{
				ID:          1,
				Name:        "Test Video",
				URL:         &url,
				ContentType: domain.ContentTypeYouTubeVideo,
			}, nil
		},
	}

	server := setupTestServer(repo, &mockYouTubeClient{})
	defer server.Close()

	result := executeGraphQL(t, server, `{ contentByID(id: "1") { id name contentType url } }`)

	assert.Empty(t, result.Errors)

	var data struct {
		ContentByID struct {
			ID          string `json:"id"`
			Name        string `json:"name"`
			ContentType string `json:"contentType"`
			URL         string `json:"url"`
		} `json:"contentByID"`
	}
	err := json.Unmarshal(result.Data, &data)
	require.NoError(t, err)

	assert.Equal(t, "1", data.ContentByID.ID)
	assert.Equal(t, "Test Video", data.ContentByID.Name)
	assert.Equal(t, "YOUTUBE_VIDEO", data.ContentByID.ContentType)
	assert.Equal(t, url, data.ContentByID.URL)
}

// The aggregates-only shortcut skips the content row read, so existence comes
// from the aggregate query: an id it doesn't return is "content not found".
func TestContentByID_AggregatesOnly_UnknownIDReturnsNotFound(t *testing.T) {
	perspectiveRepo := &mockPerspectiveRepository{
		aggregateFn: func(ctx context.Context, ids []int) (map[int]*domain.PerspectiveAggregate, error) {
			return map[int]*domain.PerspectiveAggregate{}, nil
		},
	}
	server := setupTestServerWithRepos(&mockContentRepository{}, &mockYouTubeClient{}, perspectiveRepo, &mockUserRepository{})
	defer server.Close()

	result := executeGraphQL(t, server, `{ contentByID(id: "999") { id perspectiveCount averageRating qualityRatingCount } }`)

	require.NotEmpty(t, result.Errors, "Expected an error for an unknown id")
	assert.Contains(t, result.Errors[0].Message, "content not found")
}

func TestContentByID_AggregatesOnly_KnownIDWithoutPerspectivesResolvesNull(t *testing.T) {
	perspectiveRepo := &mockPerspectiveRepository{
		aggregateFn: func(ctx context.Context, ids []int) (map[int]*domain.PerspectiveAggregate, error) {
			return map[int]*domain.PerspectiveAggregate{1: {ContentID: 1}}, nil
		},
	}
	server := setupTestServerWithRepos(&mockContentRepository{}, &mockYouTubeClient{}, perspectiveRepo, &mockUserRepository{})
	defer server.Close()

	result := executeGraphQL(t, server, `{ contentByID(id: "1") { id perspectiveCount averageRating } }`)

	assert.Empty(t, result.Errors)
	var data struct {
		ContentByID struct {
			ID               string   `json:"id"`
			PerspectiveCount *int     `json:"perspectiveCount"`
			AverageRating    *float64 `json:"averageRating"`
		} `json:"contentByID"`
	}
	require.NoError(t, json.Unmarshal(result.Data, &data))
	assert.Equal(t, "1", data.ContentByID.ID)
	assert.Nil(t, data.ContentByID.PerspectiveCount)
	assert.Nil(t, data.ContentByID.AverageRating)
}

// visiblePerspectiveCount is viewer-scoped (public + the caller's own), unlike
// perspectiveCount which counts every row.
func TestContentByID_VisiblePerspectiveCount_UsesTheViewerAndDefaultsToZero(t *testing.T) {
	var gotViewer *int
	perspectiveRepo := &mockPerspectiveRepository{
		aggregateFn: func(ctx context.Context, ids []int) (map[int]*domain.PerspectiveAggregate, error) {
			// 5 perspectives exist in total, 3 of them private to others.
			return map[int]*domain.PerspectiveAggregate{1: {ContentID: 1, Count: 5}}, nil
		},
		visibleCountFn: func(ctx context.Context, ids []int, viewerID *int) (map[int]int, error) {
			gotViewer = viewerID
			return map[int]int{1: 2}, nil
		},
	}
	contentRepo := &mockContentRepository{
		getByIDFn: func(ctx context.Context, id int) (*domain.Content, error) {
			return &domain.Content{ID: 1, Name: "Test Video"}, nil
		},
	}
	server := setupTestServerWithRepos(contentRepo, &mockYouTubeClient{}, perspectiveRepo, &mockUserRepository{})
	defer server.Close()

	result := executeGraphQL(t, server, `{ contentByID(id: "1") { id perspectiveCount visiblePerspectiveCount } }`)

	assert.Empty(t, result.Errors)
	var data struct {
		ContentByID struct {
			PerspectiveCount        *int `json:"perspectiveCount"`
			VisiblePerspectiveCount *int `json:"visiblePerspectiveCount"`
		} `json:"contentByID"`
	}
	require.NoError(t, json.Unmarshal(result.Data, &data))
	require.NotNil(t, data.ContentByID.PerspectiveCount)
	assert.Equal(t, 5, *data.ContentByID.PerspectiveCount)
	require.NotNil(t, data.ContentByID.VisiblePerspectiveCount)
	assert.Equal(t, 2, *data.ContentByID.VisiblePerspectiveCount)
	require.NotNil(t, gotViewer, "the signed-in viewer must reach the repository")
	assert.Equal(t, 1, *gotViewer)
}

func TestContentQuery_NotFound_ReturnsError(t *testing.T) {
	repo := &mockContentRepository{
		getByIDFn: func(ctx context.Context, id int) (*domain.Content, error) {
			return nil, domain.ErrNotFound
		},
	}

	server := setupTestServer(repo, &mockYouTubeClient{})
	defer server.Close()

	result := executeGraphQL(t, server, `{ contentByID(id: "999") { id name } }`)

	// Should return an error, not a silent null
	require.NotEmpty(t, result.Errors, "Expected an error when content is not found")
	assert.Contains(t, result.Errors[0].Message, "content not found")
}

func TestContentQuery_InvalidID_NonNumeric(t *testing.T) {
	repo := &mockContentRepository{}

	server := setupTestServer(repo, &mockYouTubeClient{})
	defer server.Close()

	result := executeGraphQL(t, server, `{ contentByID(id: "abc") { id name } }`)

	require.NotEmpty(t, result.Errors)
	assert.Contains(t, result.Errors[0].Message, "invalid content ID")
}

func TestContentQuery_InvalidID_Zero(t *testing.T) {
	repo := &mockContentRepository{}

	server := setupTestServer(repo, &mockYouTubeClient{})
	defer server.Close()

	result := executeGraphQL(t, server, `{ contentByID(id: "0") { id name } }`)

	require.NotEmpty(t, result.Errors)
	assert.Contains(t, result.Errors[0].Message, "invalid content ID")
}

func TestContentQuery_InvalidID_Negative(t *testing.T) {
	repo := &mockContentRepository{}

	server := setupTestServer(repo, &mockYouTubeClient{})
	defer server.Close()

	result := executeGraphQL(t, server, `{ contentByID(id: "-1") { id name } }`)

	require.NotEmpty(t, result.Errors)
	assert.Contains(t, result.Errors[0].Message, "invalid content ID")
}

func TestContentQuery_DatabaseError(t *testing.T) {
	repo := &mockContentRepository{
		getByIDFn: func(ctx context.Context, id int) (*domain.Content, error) {
			return nil, fmt.Errorf("connection refused")
		},
	}

	server := setupTestServer(repo, &mockYouTubeClient{})
	defer server.Close()

	result := executeGraphQL(t, server, `{ contentByID(id: "1") { id name } }`)

	require.NotEmpty(t, result.Errors)
	assert.Contains(t, result.Errors[0].Message, "failed to get content")
}

// --- CreateContentFromYouTube Mutation Tests ---

func TestCreateContentFromYouTube_Success(t *testing.T) {
	metadata := &portservices.VideoMetadata{
		Title:       "Amazing Video",
		Description: "Description",
		Duration:    600,
		ChannelName: "Channel",
		Response:    json.RawMessage(`{"items":[]}`),
	}

	repo := &mockContentRepository{
		getByURLFn: func(ctx context.Context, url string) (*domain.Content, error) {
			return nil, domain.ErrNotFound
		},
		getOrCreateByURLFn: func(ctx context.Context, content *domain.Content) (*domain.Content, bool, error) {
			content.ID = 42
			return content, false, nil
		},
	}

	ytClient := &mockYouTubeClient{
		getVideoMetadataFn: func(ctx context.Context, videoID string) (*portservices.VideoMetadata, error) {
			return metadata, nil
		},
	}

	server := setupTestServer(repo, ytClient)
	defer server.Close()

	result := executeGraphQL(t, server, `mutation { createContentFromYouTube(input: { url: "https://www.youtube.com/watch?v=dQw4w9WgXcQ", userId: 1 }) { content { id name contentType } alreadyExisted } }`)

	assert.Empty(t, result.Errors)

	var data struct {
		CreateContentFromYouTube struct {
			Content struct {
				ID          string `json:"id"`
				Name        string `json:"name"`
				ContentType string `json:"contentType"`
			} `json:"content"`
			AlreadyExisted bool `json:"alreadyExisted"`
		} `json:"createContentFromYouTube"`
	}
	err := json.Unmarshal(result.Data, &data)
	require.NoError(t, err)

	assert.Equal(t, "42", data.CreateContentFromYouTube.Content.ID)
	assert.Equal(t, "Amazing Video", data.CreateContentFromYouTube.Content.Name)
	assert.Equal(t, "YOUTUBE_VIDEO", data.CreateContentFromYouTube.Content.ContentType)
	assert.False(t, data.CreateContentFromYouTube.AlreadyExisted)
}

func TestCreateContentFromYouTube_DerivesUserIDFromSession_WhenZero(t *testing.T) {
	metadata := &portservices.VideoMetadata{
		Title:       "Amazing Video",
		Description: "Description",
		Duration:    600,
		ChannelName: "Channel",
		Response:    json.RawMessage(`{"items":[]}`),
	}

	var capturedUserID int
	repo := &mockContentRepository{
		getByURLFn: func(ctx context.Context, url string) (*domain.Content, error) {
			return nil, domain.ErrNotFound
		},
		getOrCreateByURLFn: func(ctx context.Context, content *domain.Content) (*domain.Content, bool, error) {
			capturedUserID = content.AddedByUserID
			content.ID = 42
			return content, false, nil
		},
	}

	ytClient := &mockYouTubeClient{
		getVideoMetadataFn: func(ctx context.Context, videoID string) (*portservices.VideoMetadata, error) {
			return metadata, nil
		},
	}

	server := setupTestServer(repo, ytClient)
	defer server.Close()

	// userId: 0 is the "derive from my session" sentinel. setupTestServer's
	// injectAuthMiddleware authenticates as user ID 1.
	result := executeGraphQL(t, server, `mutation { createContentFromYouTube(input: { url: "https://www.youtube.com/watch?v=dQw4w9WgXcQ", userId: 0 }) { content { id } alreadyExisted } }`)

	assert.Empty(t, result.Errors)
	assert.Equal(t, 1, capturedUserID)
}

func TestCreateContentFromYouTube_RejectsSpoofedUserID(t *testing.T) {
	// A non-zero userId that doesn't match the authenticated
	// session must be rejected, not trusted verbatim.
	metadata := &portservices.VideoMetadata{
		Title:    "Amazing Video",
		Duration: 600,
		Response: json.RawMessage(`{"items":[]}`),
	}

	var createCalled bool
	repo := &mockContentRepository{
		getByURLFn: func(ctx context.Context, url string) (*domain.Content, error) {
			return nil, domain.ErrNotFound
		},
		getOrCreateByURLFn: func(ctx context.Context, content *domain.Content) (*domain.Content, bool, error) {
			createCalled = true
			content.ID = 42
			return content, false, nil
		},
	}

	ytClient := &mockYouTubeClient{
		getVideoMetadataFn: func(ctx context.Context, videoID string) (*portservices.VideoMetadata, error) {
			return metadata, nil
		},
	}

	server := setupTestServer(repo, ytClient)
	defer server.Close()

	// injectAuthMiddleware authenticates as user ID 1; userId: 2 attempts to
	// attribute the content to a different user.
	result := executeGraphQL(t, server, `mutation { createContentFromYouTube(input: { url: "https://www.youtube.com/watch?v=dQw4w9WgXcQ", userId: 2 }) { content { id } alreadyExisted } }`)

	require.NotEmpty(t, result.Errors, "Expected an error when userId doesn't match the authenticated session")
	assert.Contains(t, result.Errors[0].Message, "access denied")
	assert.False(t, createCalled, "Content should not be created when userId is spoofed")
}

func TestCreateContentFromYouTube_AlreadyExists(t *testing.T) {
	canonicalURL := "https://www.youtube.com/watch?v=dQw4w9WgXcQ"
	existing := &domain.Content{ID: 1, Name: "Existing Video", URL: &canonicalURL, ContentType: domain.ContentTypeYouTubeVideo}
	repo := &mockContentRepository{
		getByURLFn: func(ctx context.Context, url string) (*domain.Content, error) {
			// The canonical URL is found — service returns existing content + ErrAlreadyExists
			return existing, nil
		},
	}

	// extractVideoIDFn default returns "dQw4w9WgXcQ" (see mockYouTubeClient default)
	server := setupTestServer(repo, &mockYouTubeClient{})
	defer server.Close()

	// Duplicate submission returns success (not an error) with alreadyExisted=true (VIDEO-05)
	result := executeGraphQL(t, server, `mutation { createContentFromYouTube(input: { url: "https://www.youtube.com/watch?v=dQw4w9WgXcQ", userId: 1 }) { content { id } alreadyExisted } }`)

	assert.Empty(t, result.Errors)

	var data struct {
		CreateContentFromYouTube struct {
			Content struct {
				ID string `json:"id"`
			} `json:"content"`
			AlreadyExisted bool `json:"alreadyExisted"`
		} `json:"createContentFromYouTube"`
	}
	err := json.Unmarshal(result.Data, &data)
	require.NoError(t, err)

	assert.Equal(t, "1", data.CreateContentFromYouTube.Content.ID)
	assert.True(t, data.CreateContentFromYouTube.AlreadyExisted)
}

func TestCreateContentFromYouTube_InvalidURL(t *testing.T) {
	repo := &mockContentRepository{
		getByURLFn: func(ctx context.Context, url string) (*domain.Content, error) {
			return nil, domain.ErrNotFound
		},
	}

	ytClient := &mockYouTubeClient{
		extractVideoIDFn: func(url string) (string, error) {
			return "", fmt.Errorf("could not extract video ID")
		},
	}

	server := setupTestServer(repo, ytClient)
	defer server.Close()

	result := executeGraphQL(t, server, `mutation { createContentFromYouTube(input: { url: "not-a-youtube-url", userId: 1 }) { content { id } alreadyExisted } }`)

	require.NotEmpty(t, result.Errors)
	assert.Contains(t, result.Errors[0].Message, "invalid YouTube URL")
}

// --- UpdateContentSourceData Tests ---

func TestUpdateContentSourceData_Success(t *testing.T) {
	url := "https://www.youtube.com/watch?v=dQw4w9WgXcQ"
	existing := &domain.Content{ID: 5, Name: "Old Title", URL: &url, ContentType: domain.ContentTypeYouTubeVideo, AddedByUserID: 1}
	metadata := &portservices.VideoMetadata{
		Title:    "New Title",
		Duration: 600,
		Response: json.RawMessage(`{"items":[]}`),
	}

	var capturedID int
	repo := &mockContentRepository{
		getByIDFn: func(ctx context.Context, id int) (*domain.Content, error) {
			return existing, nil
		},
		updateMetadataFn: func(ctx context.Context, id int, name string, response json.RawMessage, length *int, lengthUnits *string, lengthDisplay *domain.LengthDisplay) (*domain.Content, error) {
			capturedID = id
			return &domain.Content{ID: id, Name: name, URL: &url, ContentType: domain.ContentTypeYouTubeVideo, AddedByUserID: 1}, nil
		},
	}

	ytClient := &mockYouTubeClient{
		getVideoMetadataFn: func(ctx context.Context, videoID string) (*portservices.VideoMetadata, error) {
			return metadata, nil
		},
	}

	server := setupTestServer(repo, ytClient)
	defer server.Close()

	result := executeGraphQL(t, server, `mutation { updateContentSourceData(contentId: 5) { id name contentType } }`)

	assert.Empty(t, result.Errors)

	var data struct {
		UpdateContentSourceData struct {
			ID          string `json:"id"`
			Name        string `json:"name"`
			ContentType string `json:"contentType"`
		} `json:"updateContentSourceData"`
	}
	err := json.Unmarshal(result.Data, &data)
	require.NoError(t, err)

	assert.Equal(t, "5", data.UpdateContentSourceData.ID)
	assert.Equal(t, "New Title", data.UpdateContentSourceData.Name)
	assert.Equal(t, 5, capturedID)
}

func TestUpdateContentSourceData_NotFound(t *testing.T) {
	repo := &mockContentRepository{
		getByIDFn: func(ctx context.Context, id int) (*domain.Content, error) {
			return nil, domain.ErrNotFound
		},
	}

	server := setupTestServer(repo, &mockYouTubeClient{})
	defer server.Close()

	result := executeGraphQL(t, server, `mutation { updateContentSourceData(contentId: 999) { id } }`)

	require.NotEmpty(t, result.Errors)
	assert.Contains(t, result.Errors[0].Message, "content not found")
}

func TestUpdateContentSourceData_YouTubeAPIError(t *testing.T) {
	url := "https://www.youtube.com/watch?v=dQw4w9WgXcQ"
	existing := &domain.Content{ID: 5, Name: "Old Title", URL: &url, ContentType: domain.ContentTypeYouTubeVideo}
	repo := &mockContentRepository{
		getByIDFn: func(ctx context.Context, id int) (*domain.Content, error) {
			return existing, nil
		},
	}

	ytClient := &mockYouTubeClient{
		getVideoMetadataFn: func(ctx context.Context, videoID string) (*portservices.VideoMetadata, error) {
			return nil, fmt.Errorf("youtube api unavailable")
		},
	}

	server := setupTestServer(repo, ytClient)
	defer server.Close()

	result := executeGraphQL(t, server, `mutation { updateContentSourceData(contentId: 5) { id } }`)

	require.NotEmpty(t, result.Errors)
	assert.Contains(t, result.Errors[0].Message, "failed to update content source data")
}

// --- Paginated Content Query Tests ---

func TestPaginatedContentQuery_DefaultPagination(t *testing.T) {
	repo := &mockContentRepository{
		listFn: func(ctx context.Context, params domain.ContentListParams) (*domain.PaginatedContent, error) {
			// Verify default values - GraphQL passes the schema default (10), not nil
			require.NotNil(t, params.First)
			assert.Equal(t, 10, *params.First)
			assert.Equal(t, domain.ContentSortByCreatedAt, params.SortBy)
			assert.Equal(t, domain.SortOrderDesc, params.SortOrder)
			assert.False(t, params.IncludeTotalCount)

			url := "https://youtube.com/watch?v=abc123"
			return &domain.PaginatedContent{
				Items: []*domain.Content{
					{ID: 1, Name: "Video 1", URL: &url, ContentType: domain.ContentTypeYouTubeVideo},
					{ID: 2, Name: "Video 2", URL: &url, ContentType: domain.ContentTypeYouTubeVideo},
				},
				HasNext: false,
				HasPrev: false,
			}, nil
		},
	}

	server := setupTestServer(repo, &mockYouTubeClient{})
	defer server.Close()

	result := executeGraphQL(t, server, `{ content { items { id name } pageInfo { hasNextPage hasPreviousPage } } }`)

	assert.Empty(t, result.Errors)

	var data struct {
		Content struct {
			Items []struct {
				ID   string `json:"id"`
				Name string `json:"name"`
			} `json:"items"`
			PageInfo struct {
				HasNextPage     bool `json:"hasNextPage"`
				HasPreviousPage bool `json:"hasPreviousPage"`
			} `json:"pageInfo"`
		} `json:"content"`
	}
	err := json.Unmarshal(result.Data, &data)
	require.NoError(t, err)

	assert.Len(t, data.Content.Items, 2)
	assert.Equal(t, "1", data.Content.Items[0].ID)
	assert.Equal(t, "Video 1", data.Content.Items[0].Name)
	assert.False(t, data.Content.PageInfo.HasNextPage)
	assert.False(t, data.Content.PageInfo.HasPreviousPage)
}

func TestPaginatedContentQuery_WithFirstParameter(t *testing.T) {
	repo := &mockContentRepository{
		listFn: func(ctx context.Context, params domain.ContentListParams) (*domain.PaginatedContent, error) {
			require.NotNil(t, params.First)
			assert.Equal(t, 5, *params.First)

			url := "https://youtube.com/watch?v=abc123"
			items := make([]*domain.Content, 5)
			for i := 0; i < 5; i++ {
				items[i] = &domain.Content{ID: i + 1, Name: fmt.Sprintf("Video %d", i+1), URL: &url, ContentType: domain.ContentTypeYouTubeVideo}
			}
			endCursor := "cursor123"
			return &domain.PaginatedContent{
				Items:     items,
				HasNext:   true,
				HasPrev:   false,
				EndCursor: &endCursor,
			}, nil
		},
	}

	server := setupTestServer(repo, &mockYouTubeClient{})
	defer server.Close()

	result := executeGraphQL(t, server, `{ content(first: 5) { items { id } pageInfo { hasNextPage endCursor } } }`)

	assert.Empty(t, result.Errors)

	var data struct {
		Content struct {
			Items []struct {
				ID string `json:"id"`
			} `json:"items"`
			PageInfo struct {
				HasNextPage bool    `json:"hasNextPage"`
				EndCursor   *string `json:"endCursor"`
			} `json:"pageInfo"`
		} `json:"content"`
	}
	err := json.Unmarshal(result.Data, &data)
	require.NoError(t, err)

	assert.Len(t, data.Content.Items, 5)
	assert.True(t, data.Content.PageInfo.HasNextPage)
	assert.NotNil(t, data.Content.PageInfo.EndCursor)
}

func TestPaginatedContentQuery_WithTotalCount(t *testing.T) {
	repo := &mockContentRepository{
		listFn: func(ctx context.Context, params domain.ContentListParams) (*domain.PaginatedContent, error) {
			assert.True(t, params.IncludeTotalCount)

			totalCount := 42
			return &domain.PaginatedContent{
				Items:      []*domain.Content{},
				HasNext:    false,
				HasPrev:    false,
				TotalCount: &totalCount,
			}, nil
		},
	}

	server := setupTestServer(repo, &mockYouTubeClient{})
	defer server.Close()

	result := executeGraphQL(t, server, `{ content(includeTotalCount: true) { totalCount items { id } } }`)

	assert.Empty(t, result.Errors)

	var data struct {
		Content struct {
			TotalCount *int `json:"totalCount"`
			Items      []struct {
				ID string `json:"id"`
			} `json:"items"`
		} `json:"content"`
	}
	err := json.Unmarshal(result.Data, &data)
	require.NoError(t, err)

	require.NotNil(t, data.Content.TotalCount)
	assert.Equal(t, 42, *data.Content.TotalCount)
}

func TestPaginatedContentQuery_WithSorting(t *testing.T) {
	repo := &mockContentRepository{
		listFn: func(ctx context.Context, params domain.ContentListParams) (*domain.PaginatedContent, error) {
			assert.Equal(t, domain.ContentSortByName, params.SortBy)
			assert.Equal(t, domain.SortOrderAsc, params.SortOrder)

			return &domain.PaginatedContent{
				Items:   []*domain.Content{},
				HasNext: false,
				HasPrev: false,
			}, nil
		},
	}

	server := setupTestServer(repo, &mockYouTubeClient{})
	defer server.Close()

	result := executeGraphQL(t, server, `{ content(sortBy: NAME, sortOrder: ASC) { items { id } } }`)

	assert.Empty(t, result.Errors)
}

func TestPaginatedContentQuery_WithAfterCursor(t *testing.T) {
	repo := &mockContentRepository{
		listFn: func(ctx context.Context, params domain.ContentListParams) (*domain.PaginatedContent, error) {
			require.NotNil(t, params.After)
			assert.Equal(t, "someCursor123", *params.After)

			url := "https://youtube.com/watch?v=abc123"
			return &domain.PaginatedContent{
				Items: []*domain.Content{
					{ID: 11, Name: "Video 11", URL: &url, ContentType: domain.ContentTypeYouTubeVideo},
				},
				HasNext: false,
				HasPrev: true,
			}, nil
		},
	}

	server := setupTestServer(repo, &mockYouTubeClient{})
	defer server.Close()

	result := executeGraphQL(t, server, `{ content(after: "someCursor123") { items { id } pageInfo { hasPreviousPage } } }`)

	assert.Empty(t, result.Errors)

	var data struct {
		Content struct {
			Items []struct {
				ID string `json:"id"`
			} `json:"items"`
			PageInfo struct {
				HasPreviousPage bool `json:"hasPreviousPage"`
			} `json:"pageInfo"`
		} `json:"content"`
	}
	err := json.Unmarshal(result.Data, &data)
	require.NoError(t, err)

	assert.Len(t, data.Content.Items, 1)
	assert.Equal(t, "11", data.Content.Items[0].ID)
	assert.True(t, data.Content.PageInfo.HasPreviousPage)
}

func TestPaginatedContentQuery_InvalidFirstParameter(t *testing.T) {
	repo := &mockContentRepository{}

	server := setupTestServer(repo, &mockYouTubeClient{})
	defer server.Close()

	// first: 0 is invalid (must be 1-100)
	result := executeGraphQL(t, server, `{ content(first: 0) { items { id } } }`)

	require.NotEmpty(t, result.Errors)
	assert.Contains(t, result.Errors[0].Message, "invalid pagination parameters")
}

func TestPaginatedContentQuery_FirstTooLarge(t *testing.T) {
	repo := &mockContentRepository{}

	server := setupTestServer(repo, &mockYouTubeClient{})
	defer server.Close()

	// first: 101 exceeds max of 100
	result := executeGraphQL(t, server, `{ content(first: 101) { items { id } } }`)

	require.NotEmpty(t, result.Errors)
	assert.Contains(t, result.Errors[0].Message, "invalid pagination parameters")
}

func TestPaginatedContentQuery_RepositoryError(t *testing.T) {
	repo := &mockContentRepository{
		listFn: func(ctx context.Context, params domain.ContentListParams) (*domain.PaginatedContent, error) {
			return nil, fmt.Errorf("database connection failed")
		},
	}

	server := setupTestServer(repo, &mockYouTubeClient{})
	defer server.Close()

	result := executeGraphQL(t, server, `{ content { items { id } } }`)

	require.NotEmpty(t, result.Errors)
	assert.Contains(t, result.Errors[0].Message, "failed to list content")
}

func TestPaginatedContentQuery_WithContentTypeFilter(t *testing.T) {
	repo := &mockContentRepository{
		listFn: func(ctx context.Context, params domain.ContentListParams) (*domain.PaginatedContent, error) {
			require.NotNil(t, params.Filter)
			require.NotNil(t, params.Filter.ContentType)
			assert.Equal(t, domain.ContentTypeYouTubeVideo, *params.Filter.ContentType)

			url := "https://youtube.com/watch?v=abc123"
			return &domain.PaginatedContent{
				Items: []*domain.Content{
					{ID: 1, Name: "YouTube Video", URL: &url, ContentType: domain.ContentTypeYouTubeVideo},
				},
				HasNext: false,
				HasPrev: false,
			}, nil
		},
	}

	server := setupTestServer(repo, &mockYouTubeClient{})
	defer server.Close()

	result := executeGraphQL(t, server, `{ content(filter: { contentType: YOUTUBE_VIDEO }) { items { id name contentType } } }`)

	assert.Empty(t, result.Errors)

	var data struct {
		Content struct {
			Items []struct {
				ID          string `json:"id"`
				Name        string `json:"name"`
				ContentType string `json:"contentType"`
			} `json:"items"`
		} `json:"content"`
	}
	err := json.Unmarshal(result.Data, &data)
	require.NoError(t, err)

	assert.Len(t, data.Content.Items, 1)
	assert.Equal(t, "YouTube Video", data.Content.Items[0].Name)
	assert.Equal(t, "YOUTUBE_VIDEO", data.Content.Items[0].ContentType)
}

func TestPaginatedContentQuery_WithContentTypesFilter(t *testing.T) {
	repo := &mockContentRepository{
		listFn: func(ctx context.Context, params domain.ContentListParams) (*domain.PaginatedContent, error) {
			require.NotNil(t, params.Filter)
			assert.Nil(t, params.Filter.ContentType)
			assert.Equal(t, []domain.ContentType{domain.ContentTypeYouTubeVideo, domain.ContentTypeClaim}, params.Filter.ContentTypes)
			return &domain.PaginatedContent{Items: []*domain.Content{}}, nil
		},
	}

	server := setupTestServer(repo, &mockYouTubeClient{})
	defer server.Close()

	result := executeGraphQL(t, server, `{ content(filter: { contentTypes: [YOUTUBE_VIDEO, CLAIM] }) { items { id } } }`)

	assert.Empty(t, result.Errors)
}

func TestPaginatedContentQuery_WithAddedByUsernameFilter(t *testing.T) {
	repo := &mockContentRepository{
		listFn: func(ctx context.Context, params domain.ContentListParams) (*domain.PaginatedContent, error) {
			require.NotNil(t, params.Filter)
			require.NotNil(t, params.Filter.AddedByUsername)
			assert.Equal(t, "ann", *params.Filter.AddedByUsername)
			return &domain.PaginatedContent{Items: []*domain.Content{}}, nil
		},
	}

	server := setupTestServer(repo, &mockYouTubeClient{})
	defer server.Close()

	result := executeGraphQL(t, server, `{ content(filter: { addedByUsername: "ann" }) { items { id } } }`)

	assert.Empty(t, result.Errors)
}

func TestPaginatedContentQuery_WithMinPerspectiveCountFilter(t *testing.T) {
	repo := &mockContentRepository{
		listFn: func(ctx context.Context, params domain.ContentListParams) (*domain.PaginatedContent, error) {
			require.NotNil(t, params.Filter)
			require.NotNil(t, params.Filter.MinPerspectiveCount)
			assert.Equal(t, 2, *params.Filter.MinPerspectiveCount)
			// The test server signs every request in as user 1; the resolver must
			// hand that viewer to the repository so private rows count for them.
			require.NotNil(t, params.ViewerID)
			assert.Equal(t, 1, *params.ViewerID)
			return &domain.PaginatedContent{Items: []*domain.Content{}}, nil
		},
	}

	server := setupTestServer(repo, &mockYouTubeClient{})
	defer server.Close()

	result := executeGraphQL(t, server, `{ content(filter: { minPerspectiveCount: 2 }) { items { id } } }`)

	assert.Empty(t, result.Errors)
}

func TestPaginatedContentQuery_SortByAddedBy(t *testing.T) {
	repo := &mockContentRepository{
		listFn: func(ctx context.Context, params domain.ContentListParams) (*domain.PaginatedContent, error) {
			assert.Equal(t, domain.ContentSortByAddedBy, params.SortBy)
			assert.Equal(t, domain.SortOrderAsc, params.SortOrder)
			return &domain.PaginatedContent{Items: []*domain.Content{}}, nil
		},
	}

	server := setupTestServer(repo, &mockYouTubeClient{})
	defer server.Close()

	result := executeGraphQL(t, server, `{ content(sortBy: ADDED_BY, sortOrder: ASC) { items { id } } }`)

	assert.Empty(t, result.Errors)
}

func TestPaginatedContentQuery_WithFilterAndTotalCount(t *testing.T) {
	repo := &mockContentRepository{
		listFn: func(ctx context.Context, params domain.ContentListParams) (*domain.PaginatedContent, error) {
			require.NotNil(t, params.Filter)
			require.NotNil(t, params.Filter.ContentType)
			assert.True(t, params.IncludeTotalCount)

			totalCount := 5
			return &domain.PaginatedContent{
				Items:      []*domain.Content{},
				HasNext:    false,
				HasPrev:    false,
				TotalCount: &totalCount,
			}, nil
		},
	}

	server := setupTestServer(repo, &mockYouTubeClient{})
	defer server.Close()

	result := executeGraphQL(t, server, `{ content(filter: { contentType: YOUTUBE_VIDEO }, includeTotalCount: true) { totalCount items { id } } }`)

	assert.Empty(t, result.Errors)

	var data struct {
		Content struct {
			TotalCount *int `json:"totalCount"`
			Items      []struct {
				ID string `json:"id"`
			} `json:"items"`
		} `json:"content"`
	}
	err := json.Unmarshal(result.Data, &data)
	require.NoError(t, err)

	require.NotNil(t, data.Content.TotalCount)
	assert.Equal(t, 5, *data.Content.TotalCount)
}

func TestPaginatedContentQuery_NoFilter(t *testing.T) {
	repo := &mockContentRepository{
		listFn: func(ctx context.Context, params domain.ContentListParams) (*domain.PaginatedContent, error) {
			assert.Nil(t, params.Filter)

			return &domain.PaginatedContent{
				Items:   []*domain.Content{},
				HasNext: false,
				HasPrev: false,
			}, nil
		},
	}

	server := setupTestServer(repo, &mockYouTubeClient{})
	defer server.Close()

	result := executeGraphQL(t, server, `{ content { items { id } } }`)

	assert.Empty(t, result.Errors)
}

func TestPaginatedContentQuery_WithMinLengthFilter(t *testing.T) {
	repo := &mockContentRepository{
		listFn: func(ctx context.Context, params domain.ContentListParams) (*domain.PaginatedContent, error) {
			require.NotNil(t, params.Filter)
			require.NotNil(t, params.Filter.MinLengthSeconds)
			assert.Equal(t, 300, *params.Filter.MinLengthSeconds)
			assert.Nil(t, params.Filter.MaxLengthSeconds)

			url := "https://youtube.com/watch?v=abc123"
			length := 600
			return &domain.PaginatedContent{
				Items: []*domain.Content{
					{ID: 1, Name: "Long Video", URL: &url, ContentType: domain.ContentTypeYouTubeVideo, Length: &length},
				},
				HasNext: false,
				HasPrev: false,
			}, nil
		},
	}

	server := setupTestServer(repo, &mockYouTubeClient{})
	defer server.Close()

	result := executeGraphQL(t, server, `{ content(filter: { minLengthSeconds: 300 }) { items { id name length } } }`)

	assert.Empty(t, result.Errors)

	var data struct {
		Content struct {
			Items []struct {
				ID     string `json:"id"`
				Name   string `json:"name"`
				Length *int   `json:"length"`
			} `json:"items"`
		} `json:"content"`
	}
	err := json.Unmarshal(result.Data, &data)
	require.NoError(t, err)

	assert.Len(t, data.Content.Items, 1)
	require.NotNil(t, data.Content.Items[0].Length)
	assert.Equal(t, 600, *data.Content.Items[0].Length)
}

func TestPaginatedContentQuery_WithMaxLengthFilter(t *testing.T) {
	repo := &mockContentRepository{
		listFn: func(ctx context.Context, params domain.ContentListParams) (*domain.PaginatedContent, error) {
			require.NotNil(t, params.Filter)
			require.NotNil(t, params.Filter.MaxLengthSeconds)
			assert.Equal(t, 180, *params.Filter.MaxLengthSeconds)
			assert.Nil(t, params.Filter.MinLengthSeconds)

			url := "https://youtube.com/watch?v=abc123"
			length := 120
			return &domain.PaginatedContent{
				Items: []*domain.Content{
					{ID: 1, Name: "Short Video", URL: &url, ContentType: domain.ContentTypeYouTubeVideo, Length: &length},
				},
				HasNext: false,
				HasPrev: false,
			}, nil
		},
	}

	server := setupTestServer(repo, &mockYouTubeClient{})
	defer server.Close()

	result := executeGraphQL(t, server, `{ content(filter: { maxLengthSeconds: 180 }) { items { id name length } } }`)

	assert.Empty(t, result.Errors)

	var data struct {
		Content struct {
			Items []struct {
				ID     string `json:"id"`
				Name   string `json:"name"`
				Length *int   `json:"length"`
			} `json:"items"`
		} `json:"content"`
	}
	err := json.Unmarshal(result.Data, &data)
	require.NoError(t, err)

	assert.Len(t, data.Content.Items, 1)
	require.NotNil(t, data.Content.Items[0].Length)
	assert.Equal(t, 120, *data.Content.Items[0].Length)
}

func TestPaginatedContentQuery_WithMinMaxLengthFilter(t *testing.T) {
	repo := &mockContentRepository{
		listFn: func(ctx context.Context, params domain.ContentListParams) (*domain.PaginatedContent, error) {
			require.NotNil(t, params.Filter)
			require.NotNil(t, params.Filter.MinLengthSeconds)
			require.NotNil(t, params.Filter.MaxLengthSeconds)
			assert.Equal(t, 120, *params.Filter.MinLengthSeconds)
			assert.Equal(t, 300, *params.Filter.MaxLengthSeconds)

			url := "https://youtube.com/watch?v=abc123"
			length := 200
			return &domain.PaginatedContent{
				Items: []*domain.Content{
					{ID: 1, Name: "Medium Video", URL: &url, ContentType: domain.ContentTypeYouTubeVideo, Length: &length},
				},
				HasNext: false,
				HasPrev: false,
			}, nil
		},
	}

	server := setupTestServer(repo, &mockYouTubeClient{})
	defer server.Close()

	result := executeGraphQL(t, server, `{ content(filter: { minLengthSeconds: 120, maxLengthSeconds: 300 }) { items { id length } } }`)

	assert.Empty(t, result.Errors)

	var data struct {
		Content struct {
			Items []struct {
				ID     string `json:"id"`
				Length *int   `json:"length"`
			} `json:"items"`
		} `json:"content"`
	}
	err := json.Unmarshal(result.Data, &data)
	require.NoError(t, err)

	assert.Len(t, data.Content.Items, 1)
}

// --- SetPrimaryCategory Mutation Tests ---

func TestSetPrimaryCategory_Success(t *testing.T) {
	catID := 42
	repo := &mockContentRepository{
		getByIDFn: func(ctx context.Context, id int) (*domain.Content, error) {
			return &domain.Content{
				ID:                id,
				Name:              "Test Video",
				ContentType:       domain.ContentTypeYouTubeVideo,
				PrimaryCategoryID: &catID,
			}, nil
		},
	}

	server := setupTestServer(repo, &mockYouTubeClient{})
	defer server.Close()

	result := executeGraphQL(t, server, `mutation { setPrimaryCategory(input: { contentId: 1, qid: "Q12345", label: "Science", description: "Natural science", entityType: "item" }) { id name } }`)

	assert.Empty(t, result.Errors)

	var data struct {
		SetPrimaryCategory struct {
			ID   string `json:"id"`
			Name string `json:"name"`
		} `json:"setPrimaryCategory"`
	}
	err := json.Unmarshal(result.Data, &data)
	require.NoError(t, err)

	assert.Equal(t, "1", data.SetPrimaryCategory.ID)
	assert.Equal(t, "Test Video", data.SetPrimaryCategory.Name)
}

func TestSetPrimaryCategory_ContentNotFound(t *testing.T) {
	repo := &mockContentRepository{
		getByIDFn: func(ctx context.Context, id int) (*domain.Content, error) {
			return nil, domain.ErrNotFound
		},
	}

	server := setupTestServer(repo, &mockYouTubeClient{})
	defer server.Close()

	result := executeGraphQL(t, server, `mutation { setPrimaryCategory(input: { contentId: 999, qid: "Q12345", label: "Science" }) { id } }`)

	require.NotEmpty(t, result.Errors)
	assert.Contains(t, result.Errors[0].Message, "content not found")
}

// --- RemovePrimaryCategory Mutation Tests ---

func TestRemovePrimaryCategory_Success(t *testing.T) {
	catID := 42
	repo := &mockContentRepository{
		getByIDFn: func(ctx context.Context, id int) (*domain.Content, error) {
			return &domain.Content{
				ID:                id,
				Name:              "Test Video",
				ContentType:       domain.ContentTypeYouTubeVideo,
				PrimaryCategoryID: &catID,
			}, nil
		},
	}

	server := setupTestServer(repo, &mockYouTubeClient{})
	defer server.Close()

	result := executeGraphQL(t, server, `mutation { removePrimaryCategory(contentId: 1) { id name } }`)

	assert.Empty(t, result.Errors)

	var data struct {
		RemovePrimaryCategory struct {
			ID   string `json:"id"`
			Name string `json:"name"`
		} `json:"removePrimaryCategory"`
	}
	require.NoError(t, json.Unmarshal(result.Data, &data))
	assert.Equal(t, "1", data.RemovePrimaryCategory.ID)
	assert.Equal(t, "Test Video", data.RemovePrimaryCategory.Name)
}

func TestRemovePrimaryCategory_ContentNotFound(t *testing.T) {
	repo := &mockContentRepository{
		getByIDFn: func(ctx context.Context, id int) (*domain.Content, error) {
			return nil, domain.ErrNotFound
		},
	}

	server := setupTestServer(repo, &mockYouTubeClient{})
	defer server.Close()

	result := executeGraphQL(t, server, `mutation { removePrimaryCategory(contentId: 999) { id } }`)

	require.NotEmpty(t, result.Errors)
	assert.Contains(t, result.Errors[0].Message, "content not found")
}

// --- WikidataSearch Query Tests ---

func TestWikidataSearch_Success(t *testing.T) {
	server := setupTestServer(&mockContentRepository{}, &mockYouTubeClient{})
	defer server.Close()

	result := executeGraphQL(t, server, `{ wikidataSearch(query: "science", language: "en", limit: 5) { qid label description entityType } }`)

	// With mock returning empty results, should succeed with empty array
	assert.Empty(t, result.Errors)

	var data struct {
		WikidataSearch []struct {
			Qid         string  `json:"qid"`
			Label       string  `json:"label"`
			Description *string `json:"description"`
			EntityType  *string `json:"entityType"`
		} `json:"wikidataSearch"`
	}
	err := json.Unmarshal(result.Data, &data)
	require.NoError(t, err)
	assert.NotNil(t, data.WikidataSearch)
}

func TestWikidataSearch_DefaultParams(t *testing.T) {
	// Query with only required param (query), optional language and limit omitted
	server := setupTestServer(&mockContentRepository{}, &mockYouTubeClient{})
	defer server.Close()

	result := executeGraphQL(t, server, `{ wikidataSearch(query: "test") { qid label } }`)

	assert.Empty(t, result.Errors)

	var data struct {
		WikidataSearch []struct {
			Qid   string `json:"qid"`
			Label string `json:"label"`
		} `json:"wikidataSearch"`
	}
	err := json.Unmarshal(result.Data, &data)
	require.NoError(t, err)
	assert.NotNil(t, data.WikidataSearch)
}

// --- NewResolver Tests ---

func TestNewResolver(t *testing.T) {
	repo := &mockContentRepository{}
	ytClient := &mockYouTubeClient{}
	userRepo := &mockUserRepository{}
	perspectiveRepo := &mockPerspectiveRepository{}
	categoryRepo := &mockCategoryRepository{}
	wikidataClient := &mockWikidataClient{}
	contentService := services.NewContentService(repo, ytClient, nil)
	userService := services.NewUserService(userRepo, repo, perspectiveRepo, nil, nil, nil)
	perspectiveService := services.NewPerspectiveService(perspectiveRepo, userRepo)
	categoryService := services.NewCategoryService(categoryRepo, repo, wikidataClient)

	resolver := resolvers.NewResolver(contentService, userService, perspectiveService, categoryService, nil, nil, nil, nil)

	assert.NotNil(t, resolver)
	assert.Equal(t, contentService, resolver.ContentService)
	assert.Equal(t, userService, resolver.UserService)
	assert.Equal(t, perspectiveService, resolver.PerspectiveService)
	assert.Equal(t, categoryService, resolver.CategoryService)
}

func (m *mockContentRepository) SetDisplayTitleIfEmpty(ctx context.Context, contentID int, title string) (string, error) {
	if m.setDisplayTitleFn != nil {
		return m.setDisplayTitleFn(ctx, contentID, title)
	}
	return title, nil
}

func (m *mockContentRepository) ClearDisplayTitle(ctx context.Context, contentID int) error {
	if m.clearDisplayTitleFn != nil {
		return m.clearDisplayTitleFn(ctx, contentID)
	}
	return nil
}

func TestPaginatedContentQuery_WithPersonFilter(t *testing.T) {
	var got domain.ContentListParams
	repo := &mockContentRepository{
		listFn: func(ctx context.Context, params domain.ContentListParams) (*domain.PaginatedContent, error) {
			got = params
			return &domain.PaginatedContent{}, nil
		},
	}

	server := setupTestServer(repo, &mockYouTubeClient{})
	defer server.Close()

	result := executeGraphQL(t, server, `{ content(filter: { personId: 525, personRole: DIRECTOR }) { items { id } } }`)
	assert.Empty(t, result.Errors)

	require.NotNil(t, got.Filter)
	require.NotNil(t, got.Filter.PersonID)
	assert.Equal(t, 525, *got.Filter.PersonID)
	require.NotNil(t, got.Filter.PersonRole)
	assert.Equal(t, domain.PersonRoleDirector, *got.Filter.PersonRole)
}

func TestPaginatedContentQuery_WithMovieColumnFilters(t *testing.T) {
	var got domain.ContentListParams
	repo := &mockContentRepository{
		listFn: func(ctx context.Context, params domain.ContentListParams) (*domain.PaginatedContent, error) {
			got = params
			return &domain.PaginatedContent{}, nil
		},
	}

	server := setupTestServer(repo, &mockYouTubeClient{})
	defer server.Close()

	result := executeGraphQL(t, server, `{ content(filter: {
		genreContains: "drama", castContains: "wachowski", ageRating: ["PG-13", "R"],
		releasedAfter: "2000-01-01", releasedBefore: "2010-12-31",
		minBoxOffice: 1000000, maxBoxOffice: 2900000000.5,
		minTmdbScore: 6.5, maxTmdbScore: 9
	}) { items { id } } }`)
	assert.Empty(t, result.Errors)

	require.NotNil(t, got.Filter)
	f := got.Filter
	require.NotNil(t, f.GenreContains)
	assert.Equal(t, "drama", *f.GenreContains)
	require.NotNil(t, f.CastContains)
	assert.Equal(t, "wachowski", *f.CastContains)
	assert.Equal(t, []string{"PG-13", "R"}, f.AgeRating)
	require.NotNil(t, f.ReleasedAfter)
	assert.Equal(t, "2000-01-01", *f.ReleasedAfter)
	require.NotNil(t, f.ReleasedBefore)
	assert.Equal(t, "2010-12-31", *f.ReleasedBefore)
	require.NotNil(t, f.MinBoxOffice)
	assert.Equal(t, 1000000.0, *f.MinBoxOffice)
	require.NotNil(t, f.MaxBoxOffice)
	assert.Equal(t, 2900000000.5, *f.MaxBoxOffice)
	require.NotNil(t, f.MinTmdbScore)
	assert.Equal(t, 6.5, *f.MinTmdbScore)
	require.NotNil(t, f.MaxTmdbScore)
	assert.Equal(t, 9.0, *f.MaxTmdbScore)
}

func TestPaginatedContentQuery_WithAuthorContains(t *testing.T) {
	var got domain.ContentListParams
	repo := &mockContentRepository{
		listFn: func(ctx context.Context, params domain.ContentListParams) (*domain.PaginatedContent, error) {
			got = params
			return &domain.PaginatedContent{}, nil
		},
	}

	server := setupTestServer(repo, &mockYouTubeClient{})
	defer server.Close()

	result := executeGraphQL(t, server, `{ content(filter: { authorContains: "steinbeck" }) { items { id } } }`)
	assert.Empty(t, result.Errors)

	require.NotNil(t, got.Filter)
	require.NotNil(t, got.Filter.AuthorContains)
	assert.Equal(t, "steinbeck", *got.Filter.AuthorContains)
}

func TestPaginatedContentQuery_WithBookRangeFilters(t *testing.T) {
	var got domain.ContentListParams
	repo := &mockContentRepository{
		listFn: func(ctx context.Context, params domain.ContentListParams) (*domain.PaginatedContent, error) {
			got = params
			return &domain.PaginatedContent{}, nil
		},
	}

	server := setupTestServer(repo, &mockYouTubeClient{})
	defer server.Close()

	result := executeGraphQL(t, server, `{ content(filter: {
		minPublishYear: 1950, maxPublishYear: 1960,
		minPages: 300, maxPages: 500,
		minBookRating: 3.5, maxBookRating: 4.5
	}) { items { id } } }`)
	assert.Empty(t, result.Errors)

	require.NotNil(t, got.Filter)
	require.NotNil(t, got.Filter.MinPublishYear)
	assert.Equal(t, 1950, *got.Filter.MinPublishYear)
	require.NotNil(t, got.Filter.MaxPublishYear)
	assert.Equal(t, 1960, *got.Filter.MaxPublishYear)
	require.NotNil(t, got.Filter.MinPages)
	assert.Equal(t, 300, *got.Filter.MinPages)
	require.NotNil(t, got.Filter.MaxPages)
	assert.Equal(t, 500, *got.Filter.MaxPages)
	require.NotNil(t, got.Filter.MinBookRating)
	assert.Equal(t, 3.5, *got.Filter.MinBookRating)
	require.NotNil(t, got.Filter.MaxBookRating)
	assert.Equal(t, 4.5, *got.Filter.MaxBookRating)
}
