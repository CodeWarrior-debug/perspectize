package services_test

import (
	"context"
	"encoding/json"
	"errors"
	"fmt"
	"testing"
	"time"

	"github.com/CodeWarrior-debug/perspectize/backend/internal/core/domain"
	portservices "github.com/CodeWarrior-debug/perspectize/backend/internal/core/ports/services"
	"github.com/CodeWarrior-debug/perspectize/backend/internal/core/services"
	"github.com/stretchr/testify/assert"
	"github.com/stretchr/testify/require"
)

// mockContentRepository implements repositories.ContentRepository for testing
type mockContentRepository struct {
	createFn           func(ctx context.Context, content *domain.Content) (*domain.Content, error)
	getByIDFn          func(ctx context.Context, id int) (*domain.Content, error)
	getByURLFn         func(ctx context.Context, url string) (*domain.Content, error)
	getOrCreateByURLFn func(ctx context.Context, content *domain.Content, refreshOnConflict bool) (*domain.Content, bool, error)
	updateMetadataFn   func(ctx context.Context, id int, name string, response json.RawMessage, length *int, lengthUnits *string, lengthDisplay *domain.LengthDisplay) (*domain.Content, error)
	listFn             func(ctx context.Context, params domain.ContentListParams) (*domain.PaginatedContent, error)
	updateClaimFn      func(ctx context.Context, id, ownerID int, text, html string, customFields json.RawMessage) (*domain.Content, error)
	// updateClaimPrivacy records the privacy the service passed to UpdateClaim.
	updateClaimPrivacy *domain.Privacy
	// lastClaimChange is the change the service's build callback produced for UpdateClaim.
	lastClaimChange *domain.ClaimChange
	// createRelatedIDs records the linked IDs the service passed to CreateClaim.
	createRelatedIDs []int
	// createClaimErr, when set, is returned by CreateClaim instead of storing the claim.
	createClaimErr   error
	deleteClaimFn    func(ctx context.Context, id, ownerID int) error
	anonymizeClaimFn func(ctx context.Context, id, ownerID int) error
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
		return m.getOrCreateByURLFn(ctx, content, refreshOnConflict)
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

func (m *mockContentRepository) UpdatePrimaryCategoryID(ctx context.Context, contentID int, categoryID *int, viewerID int) (*domain.Content, error) {
	return &domain.Content{ID: contentID, PrimaryCategoryID: categoryID}, nil
}

func (m *mockContentRepository) DeleteOwnedClaim(ctx context.Context, id, ownerID int) error {
	if m.deleteClaimFn != nil {
		return m.deleteClaimFn(ctx, id, ownerID)
	}
	return nil
}

func (m *mockContentRepository) AnonymizeOwnedClaim(ctx context.Context, id, ownerID int) error {
	if m.anonymizeClaimFn != nil {
		return m.anonymizeClaimFn(ctx, id, ownerID)
	}
	return nil
}

// UpdateClaim runs build against the row getByIDFn returns (or an empty claim),
// as the repository does once it has locked the row. updateClaimFn then receives
// the text, the html and the custom fields the change would write.
func (m *mockContentRepository) UpdateClaim(ctx context.Context, id, ownerID int, build func(current *domain.Content) (domain.ClaimChange, error)) (*domain.Content, error) {
	current := &domain.Content{ID: id, AddedByUserID: ownerID}
	if m.getByIDFn != nil {
		row, err := m.getByIDFn(ctx, id)
		if err != nil {
			return nil, err
		}
		current = row
	}
	change, err := build(current)
	if err != nil {
		return nil, err
	}
	m.updateClaimPrivacy = change.Privacy
	m.lastClaimChange = &change
	if m.updateClaimFn != nil {
		return m.updateClaimFn(ctx, id, ownerID, change.Text, change.HTML, mockClaimFields(current.CustomFields, change))
	}
	return nil, domain.ErrNotFound
}

// LockedClaimIDs reports no locks: the service tests don't model dependencies.
func (m *mockContentRepository) LockedClaimIDs(ctx context.Context, ids []int) (map[int]bool, error) {
	return map[int]bool{}, nil
}

// CreateClaim stores the claim like Create does and records the linked IDs it was given.
func (m *mockContentRepository) CreateClaim(ctx context.Context, claim *domain.Content, linkedIDs []int) (*domain.Content, error) {
	m.createRelatedIDs = linkedIDs
	if m.createClaimErr != nil {
		return nil, m.createClaimErr
	}
	return m.Create(ctx, claim)
}

// mockClaimFields applies a change to stored custom fields the way the
// repository merges them: Remove keys first, then Set.
func mockClaimFields(stored json.RawMessage, change domain.ClaimChange) json.RawMessage {
	fields := map[string]any{}
	_ = json.Unmarshal(stored, &fields)
	for _, key := range change.Remove {
		delete(fields, key)
	}
	for key, value := range change.Set {
		fields[key] = value
	}
	out, _ := json.Marshal(fields)
	return out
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
	return "", fmt.Errorf("could not extract video ID")
}

// --- GetByID Tests ---

func TestGetByID_Success(t *testing.T) {
	url := "https://youtube.com/watch?v=abc123"
	expected := &domain.Content{
		ID:          1,
		Name:        "Test Video",
		URL:         &url,
		ContentType: domain.ContentTypeYouTubeVideo,
	}

	repo := &mockContentRepository{
		getByIDFn: func(ctx context.Context, id int) (*domain.Content, error) {
			assert.Equal(t, 1, id)
			return expected, nil
		},
	}

	svc := services.NewContentService(repo, &mockYouTubeClient{}, nil)
	result, err := svc.GetByID(context.Background(), 1)

	require.NoError(t, err)
	assert.Equal(t, expected, result)
}

func TestGetByID_NotFound(t *testing.T) {
	repo := &mockContentRepository{
		getByIDFn: func(ctx context.Context, id int) (*domain.Content, error) {
			return nil, domain.ErrNotFound
		},
	}

	svc := services.NewContentService(repo, &mockYouTubeClient{}, nil)
	result, err := svc.GetByID(context.Background(), 999)

	assert.Nil(t, result)
	require.Error(t, err)
	assert.True(t, errors.Is(err, domain.ErrNotFound))
}

func TestGetByID_InvalidID_Zero(t *testing.T) {
	repo := &mockContentRepository{}
	svc := services.NewContentService(repo, &mockYouTubeClient{}, nil)

	result, err := svc.GetByID(context.Background(), 0)

	assert.Nil(t, result)
	require.Error(t, err)
	assert.True(t, errors.Is(err, domain.ErrInvalidInput))
	assert.Contains(t, err.Error(), "content id must be a positive integer")
}

func TestGetByID_InvalidID_Negative(t *testing.T) {
	repo := &mockContentRepository{}
	svc := services.NewContentService(repo, &mockYouTubeClient{}, nil)

	result, err := svc.GetByID(context.Background(), -5)

	assert.Nil(t, result)
	require.Error(t, err)
	assert.True(t, errors.Is(err, domain.ErrInvalidInput))
}

func TestGetByID_RepositoryError(t *testing.T) {
	repo := &mockContentRepository{
		getByIDFn: func(ctx context.Context, id int) (*domain.Content, error) {
			return nil, fmt.Errorf("database connection failed")
		},
	}

	svc := services.NewContentService(repo, &mockYouTubeClient{}, nil)
	result, err := svc.GetByID(context.Background(), 1)

	assert.Nil(t, result)
	require.Error(t, err)
	assert.Contains(t, err.Error(), "failed to get content")
}

// --- CreateFromYouTube Tests ---

func TestCreateFromYouTube_Success(t *testing.T) {
	canonicalURL := "https://www.youtube.com/watch?v=dQw4w9WgXcQ"
	metadata := &portservices.VideoMetadata{
		Title:       "Test Video Title",
		Description: "A great video",
		Duration:    300,
		ChannelName: "Test Channel",
		Response:    json.RawMessage(`{"items":[]}`),
	}

	repo := &mockContentRepository{
		getByURLFn: func(ctx context.Context, url string) (*domain.Content, error) {
			// Called with canonical URL — not found yet
			assert.Equal(t, canonicalURL, url)
			return nil, domain.ErrNotFound
		},
		getOrCreateByURLFn: func(ctx context.Context, content *domain.Content, refreshOnConflict bool) (*domain.Content, bool, error) {
			content.ID = 1
			return content, false, nil
		},
	}

	ytClient := &mockYouTubeClient{
		extractVideoIDFn: func(url string) (string, error) {
			return "dQw4w9WgXcQ", nil
		},
		getVideoMetadataFn: func(ctx context.Context, videoID string) (*portservices.VideoMetadata, error) {
			assert.Equal(t, "dQw4w9WgXcQ", videoID)
			return metadata, nil
		},
	}

	svc := services.NewContentService(repo, ytClient, nil)

	result, err := svc.CreateFromYouTube(context.Background(), "https://youtu.be/dQw4w9WgXcQ", 42)

	require.NoError(t, err)
	assert.Equal(t, 1, result.ID)
	assert.Equal(t, "Test Video Title", result.Name)
	assert.Equal(t, domain.ContentTypeYouTubeVideo, result.ContentType)
	// URL stored is the canonical form, not the input URL
	assert.Equal(t, &canonicalURL, result.URL)
	assert.Equal(t, 42, result.AddedByUserID)
	require.NotNil(t, result.Length)
	assert.Equal(t, 300, *result.Length)
	require.NotNil(t, result.LengthUnits)
	assert.Equal(t, "seconds", *result.LengthUnits)
	// YouTube reports seconds, so clients keep h:mm:ss / m:ss.
	assert.Equal(t, &domain.LengthDisplay{Source: "youtube", Precision: domain.LengthPrecisionSeconds}, result.LengthDisplay)
}

func TestCreateFromYouTube_ReturnExistingOnDuplicate(t *testing.T) {
	canonicalURL := "https://www.youtube.com/watch?v=dQw4w9WgXcQ"
	existing := &domain.Content{
		ID:   1,
		Name: "Existing Video",
		URL:  &canonicalURL,
	}

	repo := &mockContentRepository{
		getByURLFn: func(ctx context.Context, url string) (*domain.Content, error) {
			// Called with canonical URL — content already exists
			assert.Equal(t, canonicalURL, url)
			return existing, nil
		},
	}

	ytClient := &mockYouTubeClient{
		extractVideoIDFn: func(url string) (string, error) {
			return "dQw4w9WgXcQ", nil
		},
	}

	svc := services.NewContentService(repo, ytClient, nil)

	result, err := svc.CreateFromYouTube(context.Background(), canonicalURL, 1)

	// Returns content (not nil) AND ErrAlreadyExists
	require.NotNil(t, result)
	require.Error(t, err)
	assert.True(t, errors.Is(err, domain.ErrAlreadyExists))
	assert.Equal(t, "Existing Video", result.Name)
	assert.Equal(t, 1, result.ID)
}

func TestCreateFromYouTube_NormalizesURLVariants(t *testing.T) {
	canonicalURL := "https://www.youtube.com/watch?v=dQw4w9WgXcQ"
	var capturedURL string

	repo := &mockContentRepository{
		getByURLFn: func(ctx context.Context, url string) (*domain.Content, error) {
			capturedURL = url
			return nil, domain.ErrNotFound
		},
		getOrCreateByURLFn: func(ctx context.Context, content *domain.Content, refreshOnConflict bool) (*domain.Content, bool, error) {
			content.ID = 1
			return content, false, nil
		},
	}

	ytClient := &mockYouTubeClient{
		extractVideoIDFn: func(url string) (string, error) {
			return "dQw4w9WgXcQ", nil
		},
		getVideoMetadataFn: func(ctx context.Context, videoID string) (*portservices.VideoMetadata, error) {
			return &portservices.VideoMetadata{
				Title:    "Video",
				Duration: 60,
				Response: json.RawMessage(`{}`),
			}, nil
		},
	}

	svc := services.NewContentService(repo, ytClient, nil)

	// Submit a youtu.be variant with ?si= param — should resolve to canonical
	_, err := svc.CreateFromYouTube(context.Background(), "https://youtu.be/dQw4w9WgXcQ?si=abc", 1)

	require.NoError(t, err)
	// GetByURL must be called with the canonical URL, not the raw input
	assert.Equal(t, canonicalURL, capturedURL)
}

func TestCreateFromYouTube_InvalidURL(t *testing.T) {
	ytClient := &mockYouTubeClient{
		extractVideoIDFn: func(url string) (string, error) {
			return "", fmt.Errorf("could not extract video ID")
		},
	}

	svc := services.NewContentService(&mockContentRepository{}, ytClient, nil)

	result, err := svc.CreateFromYouTube(context.Background(), "not-a-valid-url", 1)

	assert.Nil(t, result)
	require.Error(t, err)
	assert.True(t, errors.Is(err, domain.ErrInvalidURL))
}

func TestCreateFromYouTube_YouTubeAPIError(t *testing.T) {
	repo := &mockContentRepository{
		getByURLFn: func(ctx context.Context, url string) (*domain.Content, error) {
			return nil, domain.ErrNotFound
		},
	}

	ytClient := &mockYouTubeClient{
		extractVideoIDFn: func(url string) (string, error) {
			return "abc123", nil
		},
		getVideoMetadataFn: func(ctx context.Context, videoID string) (*portservices.VideoMetadata, error) {
			return nil, fmt.Errorf("%w: status 403", domain.ErrYouTubeAPI)
		},
	}

	svc := services.NewContentService(repo, ytClient, nil)

	result, err := svc.CreateFromYouTube(context.Background(), "https://youtube.com/watch?v=abc123", 1)

	assert.Nil(t, result)
	require.Error(t, err)
	assert.Contains(t, err.Error(), "failed to fetch video metadata")
}

func TestCreateFromYouTube_RepositoryCreateError(t *testing.T) {
	metadata := &portservices.VideoMetadata{
		Title:    "Video",
		Duration: 60,
		Response: json.RawMessage(`{}`),
	}

	repo := &mockContentRepository{
		getByURLFn: func(ctx context.Context, url string) (*domain.Content, error) {
			return nil, domain.ErrNotFound
		},
		getOrCreateByURLFn: func(ctx context.Context, content *domain.Content, refreshOnConflict bool) (*domain.Content, bool, error) {
			return nil, false, fmt.Errorf("database write error")
		},
	}

	ytClient := &mockYouTubeClient{
		extractVideoIDFn: func(url string) (string, error) {
			return "abc123", nil
		},
		getVideoMetadataFn: func(ctx context.Context, videoID string) (*portservices.VideoMetadata, error) {
			return metadata, nil
		},
	}

	svc := services.NewContentService(repo, ytClient, nil)

	result, err := svc.CreateFromYouTube(context.Background(), "https://youtube.com/watch?v=abc123", 1)

	assert.Nil(t, result)
	require.Error(t, err)
	assert.Contains(t, err.Error(), "failed to save content")
}

func TestCreateFromYouTube_GetByURLUnexpectedError(t *testing.T) {
	repo := &mockContentRepository{
		getByURLFn: func(ctx context.Context, url string) (*domain.Content, error) {
			return nil, fmt.Errorf("unexpected database error")
		},
	}

	ytClient := &mockYouTubeClient{
		extractVideoIDFn: func(url string) (string, error) {
			return "abc123", nil
		},
	}

	svc := services.NewContentService(repo, ytClient, nil)

	result, err := svc.CreateFromYouTube(context.Background(), "https://youtube.com/watch?v=abc123", 1)

	assert.Nil(t, result)
	require.Error(t, err)
	assert.Contains(t, err.Error(), "failed to check existing content")
}

// --- NewContentService Tests ---

// importTestYouTubeClient resolves any URL to a 300-second video.
func importTestYouTubeClient() *mockYouTubeClient {
	return &mockYouTubeClient{
		extractVideoIDFn: func(url string) (string, error) { return "dQw4w9WgXcQ", nil },
		getVideoMetadataFn: func(ctx context.Context, videoID string) (*portservices.VideoMetadata, error) {
			return &portservices.VideoMetadata{Title: "Imported", Duration: 300, Response: json.RawMessage(`{}`)}, nil
		},
	}
}

func TestCreateFromYouTube_RecordsImportJobWhenContextCarriesOne(t *testing.T) {
	var saved *domain.Content
	repo := &mockContentRepository{
		getOrCreateByURLFn: func(ctx context.Context, content *domain.Content, refreshOnConflict bool) (*domain.Content, bool, error) {
			saved = content
			content.ID = 1
			return content, false, nil
		},
	}
	svc := services.NewContentService(repo, importTestYouTubeClient(), nil)

	ctx := services.WithImportJobID(context.Background(), 42)
	_, err := svc.CreateFromYouTube(ctx, "https://youtu.be/dQw4w9WgXcQ", 7)

	require.NoError(t, err)
	require.NotNil(t, saved.ImportJobID, "a create inside an import records the import")
	assert.Equal(t, 42, *saved.ImportJobID)
}

func TestCreateFromYouTube_NoContextLeavesImportJobNull(t *testing.T) {
	var saved *domain.Content
	repo := &mockContentRepository{
		getOrCreateByURLFn: func(ctx context.Context, content *domain.Content, refreshOnConflict bool) (*domain.Content, bool, error) {
			saved = content
			content.ID = 1
			return content, false, nil
		},
	}
	svc := services.NewContentService(repo, importTestYouTubeClient(), nil)

	_, err := svc.CreateFromYouTube(context.Background(), "https://youtu.be/dQw4w9WgXcQ", 7)

	require.NoError(t, err)
	assert.Nil(t, saved.ImportJobID, "a hand-added create has no import")
}

func TestCreateFromMovie_RecordsImportJobWhenContextCarriesOne(t *testing.T) {
	rt := 8160
	mc := &mockMovieClient{getMovieFn: func(ctx context.Context, id int) (*portservices.MovieMetadata, error) {
		return movieMeta(&rt), nil
	}}
	var saved *domain.Content
	repo := &mockContentRepository{getOrCreateByURLFn: func(ctx context.Context, c *domain.Content, refresh bool) (*domain.Content, bool, error) {
		saved = c
		return c, false, nil
	}}
	svc := services.NewContentService(repo, nil, mc)

	ctx := services.WithImportJobID(context.Background(), 42)
	_, err := svc.CreateFromMovie(ctx, "https://www.themoviedb.org/movie/603-the-matrix", 7)

	require.NoError(t, err)
	require.NotNil(t, saved.ImportJobID)
	assert.Equal(t, 42, *saved.ImportJobID)
}

func TestNewContentService(t *testing.T) {
	repo := &mockContentRepository{}
	ytClient := &mockYouTubeClient{}

	svc := services.NewContentService(repo, ytClient, nil)

	assert.NotNil(t, svc)
}

// --- UpdateSourceData Tests ---

func TestUpdateSourceData_Success(t *testing.T) {
	url := "https://www.youtube.com/watch?v=dQw4w9WgXcQ"
	createdAt := time.Date(2020, 1, 1, 0, 0, 0, 0, time.UTC)
	existing := &domain.Content{
		ID:            1,
		Name:          "Old Title",
		URL:           &url,
		ContentType:   domain.ContentTypeYouTubeVideo,
		AddedByUserID: 7,
		CreatedAt:     createdAt,
	}
	freshResponse := json.RawMessage(`{"items":[{"snippet":{"title":"New Title"}}]}`)
	updated := &domain.Content{
		ID:            1,
		Name:          "New Title",
		URL:           &url,
		ContentType:   domain.ContentTypeYouTubeVideo,
		AddedByUserID: 7,
		CreatedAt:     createdAt, // unchanged
	}

	var capturedID int
	var capturedName string
	var capturedLength *int

	repo := &mockContentRepository{
		getByIDFn: func(ctx context.Context, id int) (*domain.Content, error) {
			assert.Equal(t, 1, id)
			return existing, nil
		},
		updateMetadataFn: func(ctx context.Context, id int, name string, response json.RawMessage, length *int, lengthUnits *string, lengthDisplay *domain.LengthDisplay) (*domain.Content, error) {
			capturedID = id
			capturedName = name
			capturedLength = length
			return updated, nil
		},
	}

	ytClient := &mockYouTubeClient{
		extractVideoIDFn: func(u string) (string, error) {
			assert.Equal(t, url, u)
			return "dQw4w9WgXcQ", nil
		},
		getVideoMetadataFn: func(ctx context.Context, videoID string) (*portservices.VideoMetadata, error) {
			assert.Equal(t, "dQw4w9WgXcQ", videoID)
			return &portservices.VideoMetadata{
				Title:    "New Title",
				Duration: 400,
				Response: freshResponse,
			}, nil
		},
	}

	svc := services.NewContentService(repo, ytClient, nil)
	result, err := svc.UpdateSourceData(context.Background(), 1, 7)

	require.NoError(t, err)
	assert.Equal(t, "New Title", result.Name)
	assert.Equal(t, createdAt, result.CreatedAt) // created_at preserved
	assert.Equal(t, 7, result.AddedByUserID)     // added_by_user_id preserved

	// Repo called with the freshly fetched metadata, scoped to the known ID
	assert.Equal(t, 1, capturedID)
	assert.Equal(t, "New Title", capturedName)
	require.NotNil(t, capturedLength)
	assert.Equal(t, 400, *capturedLength)
}

func TestUpdateSourceData_InvalidID_Zero(t *testing.T) {
	repo := &mockContentRepository{}
	svc := services.NewContentService(repo, &mockYouTubeClient{}, nil)

	result, err := svc.UpdateSourceData(context.Background(), 0, 7)

	assert.Nil(t, result)
	require.Error(t, err)
	assert.True(t, errors.Is(err, domain.ErrInvalidInput))
}

func TestUpdateSourceData_ContentNotFound(t *testing.T) {
	repo := &mockContentRepository{
		getByIDFn: func(ctx context.Context, id int) (*domain.Content, error) {
			return nil, domain.ErrNotFound
		},
	}
	svc := services.NewContentService(repo, &mockYouTubeClient{}, nil)

	result, err := svc.UpdateSourceData(context.Background(), 999, 7)

	assert.Nil(t, result)
	require.Error(t, err)
	assert.True(t, errors.Is(err, domain.ErrNotFound))
}

func TestUpdateSourceData_NoSourceURL(t *testing.T) {
	existing := &domain.Content{ID: 1, Name: "Claim", ContentType: domain.ContentTypeClaim, URL: nil}
	repo := &mockContentRepository{
		getByIDFn: func(ctx context.Context, id int) (*domain.Content, error) {
			return existing, nil
		},
	}
	svc := services.NewContentService(repo, &mockYouTubeClient{}, nil)

	result, err := svc.UpdateSourceData(context.Background(), 1, 7)

	assert.Nil(t, result)
	require.Error(t, err)
	assert.True(t, errors.Is(err, domain.ErrInvalidInput))
}

// A private claim held by someone else answers exactly like a missing row, and
// the visibility check runs before the claim/no-source check, so the other user
// learns nothing about the row's type.
func TestUpdateSourceData_PrivateOtherUserIsNotFound(t *testing.T) {
	existing := &domain.Content{ID: 1, Name: "Claim", ContentType: domain.ContentTypeClaim, AddedByUserID: 7, Privacy: domain.PrivacyPrivate}
	repo := &mockContentRepository{
		getByIDFn: func(ctx context.Context, id int) (*domain.Content, error) {
			return existing, nil
		},
	}
	svc := services.NewContentService(repo, &mockYouTubeClient{}, nil)

	result, err := svc.UpdateSourceData(context.Background(), 1, 8)

	assert.Nil(t, result)
	require.Error(t, err)
	assert.True(t, errors.Is(err, domain.ErrNotFound), "got %v", err)
	assert.False(t, errors.Is(err, domain.ErrInvalidInput))
}

func TestUpdateSourceData_PrivateAnonymousIsNotFound(t *testing.T) {
	url := "https://www.youtube.com/watch?v=dQw4w9WgXcQ"
	existing := &domain.Content{ID: 1, Name: "Old", URL: &url, AddedByUserID: 7, Privacy: domain.PrivacyPrivate}
	repo := &mockContentRepository{
		getByIDFn: func(ctx context.Context, id int) (*domain.Content, error) {
			return existing, nil
		},
	}
	svc := services.NewContentService(repo, &mockYouTubeClient{}, nil)

	result, err := svc.UpdateSourceData(context.Background(), 1, 0)

	assert.Nil(t, result)
	assert.True(t, errors.Is(err, domain.ErrNotFound), "got %v", err)
}

// The owner's own claim is visible, but a claim has no source to re-fetch.
func TestUpdateSourceData_OwnClaimIsInvalidInput(t *testing.T) {
	existing := &domain.Content{ID: 1, Name: "Claim", ContentType: domain.ContentTypeClaim, AddedByUserID: 7, Privacy: domain.PrivacyPrivate}
	repo := &mockContentRepository{
		getByIDFn: func(ctx context.Context, id int) (*domain.Content, error) {
			return existing, nil
		},
	}
	svc := services.NewContentService(repo, &mockYouTubeClient{}, nil)

	result, err := svc.UpdateSourceData(context.Background(), 1, 7)

	assert.Nil(t, result)
	require.Error(t, err)
	assert.True(t, errors.Is(err, domain.ErrInvalidInput))
	assert.Contains(t, err.Error(), "this content type has no source to refresh")
}

// A public YouTube row is refreshable by any signed-in user, not only its author.
func TestUpdateSourceData_PublicYouTubeOtherUserSucceeds(t *testing.T) {
	url := "https://www.youtube.com/watch?v=dQw4w9WgXcQ"
	existing := &domain.Content{ID: 1, Name: "Old", URL: &url, ContentType: domain.ContentTypeYouTubeVideo, AddedByUserID: 7, Privacy: domain.PrivacyPublic}
	repo := &mockContentRepository{
		getByIDFn: func(ctx context.Context, id int) (*domain.Content, error) {
			return existing, nil
		},
		updateMetadataFn: func(ctx context.Context, id int, name string, response json.RawMessage, length *int, lengthUnits *string, lengthDisplay *domain.LengthDisplay) (*domain.Content, error) {
			return &domain.Content{ID: id, Name: name, URL: &url, AddedByUserID: 7}, nil
		},
	}
	ytClient := &mockYouTubeClient{
		extractVideoIDFn: func(u string) (string, error) { return "dQw4w9WgXcQ", nil },
		getVideoMetadataFn: func(ctx context.Context, videoID string) (*portservices.VideoMetadata, error) {
			return &portservices.VideoMetadata{Title: "New", Duration: 1, Response: json.RawMessage(`{}`)}, nil
		},
	}
	svc := services.NewContentService(repo, ytClient, nil)

	result, err := svc.UpdateSourceData(context.Background(), 1, 8)

	require.NoError(t, err)
	assert.Equal(t, "New", result.Name)
}

func TestUpdateSourceData_YouTubeAPIError(t *testing.T) {
	url := "https://www.youtube.com/watch?v=dQw4w9WgXcQ"
	existing := &domain.Content{ID: 1, Name: "Old", URL: &url}
	repo := &mockContentRepository{
		getByIDFn: func(ctx context.Context, id int) (*domain.Content, error) {
			return existing, nil
		},
	}
	ytClient := &mockYouTubeClient{
		extractVideoIDFn: func(u string) (string, error) {
			return "dQw4w9WgXcQ", nil
		},
		getVideoMetadataFn: func(ctx context.Context, videoID string) (*portservices.VideoMetadata, error) {
			return nil, fmt.Errorf("youtube api unavailable")
		},
	}
	svc := services.NewContentService(repo, ytClient, nil)

	result, err := svc.UpdateSourceData(context.Background(), 1, 7)

	assert.Nil(t, result)
	require.Error(t, err)
	assert.Contains(t, err.Error(), "failed to fetch video metadata")
}

func TestUpdateSourceData_RepositoryUpdateError(t *testing.T) {
	url := "https://www.youtube.com/watch?v=dQw4w9WgXcQ"
	existing := &domain.Content{ID: 1, Name: "Old", URL: &url}
	repo := &mockContentRepository{
		getByIDFn: func(ctx context.Context, id int) (*domain.Content, error) {
			return existing, nil
		},
		updateMetadataFn: func(ctx context.Context, id int, name string, response json.RawMessage, length *int, lengthUnits *string, lengthDisplay *domain.LengthDisplay) (*domain.Content, error) {
			return nil, fmt.Errorf("db write failed")
		},
	}
	ytClient := &mockYouTubeClient{
		extractVideoIDFn: func(u string) (string, error) {
			return "dQw4w9WgXcQ", nil
		},
		getVideoMetadataFn: func(ctx context.Context, videoID string) (*portservices.VideoMetadata, error) {
			return &portservices.VideoMetadata{Title: "New", Duration: 1, Response: json.RawMessage(`{}`)}, nil
		},
	}
	svc := services.NewContentService(repo, ytClient, nil)

	result, err := svc.UpdateSourceData(context.Background(), 1, 7)

	assert.Nil(t, result)
	require.Error(t, err)
	assert.Contains(t, err.Error(), "failed to update content metadata")
}

func (m *mockContentRepository) SetDisplayTitleIfEmpty(ctx context.Context, contentID int, title string) (string, error) {
	return title, nil
}

func (m *mockContentRepository) ClearDisplayTitle(ctx context.Context, contentID int) error {
	return nil
}

// mockBibleReferenceRepo implements repositories.BibleReferenceRepository for testing
type mockBibleReferenceRepo struct {
	books []domain.BibleBook
	err   error
	texts []domain.BibleVerseText
	words []domain.InterlinearWordRow
}

func (m *mockBibleReferenceRepo) GetInterlinearWords(ctx context.Context, startID, endID int) ([]domain.InterlinearWordRow, error) {
	var out []domain.InterlinearWordRow
	for _, w := range m.words {
		if w.VerseID >= startID && w.VerseID <= endID {
			out = append(out, w)
		}
	}
	return out, m.err
}

func (m *mockBibleReferenceRepo) GetVerseTexts(ctx context.Context, translation string, startID, endID int) ([]domain.BibleVerseText, error) {
	var out []domain.BibleVerseText
	for _, t := range m.texts {
		if t.VerseID >= startID && t.VerseID <= endID {
			out = append(out, t)
		}
	}
	return out, m.err
}

func (m *mockBibleReferenceRepo) ListBooks(ctx context.Context) ([]domain.BibleBook, error) {
	return m.books, m.err
}

func testBibleBooks() []domain.BibleBook {
	return []domain.BibleBook{
		{ID: 1, Name: "Genesis", VersesPerChapter: []int{31, 25, 24}},
		{ID: 2, Name: "Exodus", VersesPerChapter: []int{22, 25}},
	}
}

func TestCreateFromPassage_NewRange_UsesCanonicalStringsAndComputedOrdinals(t *testing.T) {
	var got *domain.Content
	repo := &mockContentRepository{
		getOrCreateByURLFn: func(ctx context.Context, c *domain.Content, refresh bool) (*domain.Content, bool, error) {
			got = c
			assert.False(t, refresh, "passages must not refresh on conflict")
			return c, false, nil
		},
	}
	svc := services.NewContentService(repo, &mockYouTubeClient{}, nil, services.WithBibleReference(&mockBibleReferenceRepo{books: testBibleBooks()}))

	// Exodus 1:1-2 → ordinals after Genesis's 80 verses: 81..82
	result, err := svc.CreateFromPassage(context.Background(), portservices.CreatePassageInput{
		BookID: 2, StartChapter: 1, StartVerse: 1, EndChapter: 1, EndVerse: 2, UserID: 42,
	})

	require.NoError(t, err)
	require.NotNil(t, result)
	assert.Equal(t, domain.ContentTypeBiblePassage, got.ContentType)
	assert.Equal(t, "Exodus 1:1-2", got.Name)
	require.NotNil(t, got.URL)
	assert.Equal(t, "https://www.biblegateway.com/passage/?search=Exodus+1%3A1-2", *got.URL)
	assert.Equal(t, 42, got.AddedByUserID)
	require.NotNil(t, got.VerseStartID)
	require.NotNil(t, got.VerseEndID)
	assert.Equal(t, 81, *got.VerseStartID)
	assert.Equal(t, 82, *got.VerseEndID)
}

func TestCreateFromPassage_ExistingRange_ReturnsContentAndErrAlreadyExists(t *testing.T) {
	existing := &domain.Content{ID: 5, ContentType: domain.ContentTypeBiblePassage}
	repo := &mockContentRepository{
		getOrCreateByURLFn: func(ctx context.Context, c *domain.Content, refresh bool) (*domain.Content, bool, error) {
			return existing, true, nil
		},
	}
	svc := services.NewContentService(repo, &mockYouTubeClient{}, nil, services.WithBibleReference(&mockBibleReferenceRepo{books: testBibleBooks()}))

	result, err := svc.CreateFromPassage(context.Background(), portservices.CreatePassageInput{
		BookID: 1, StartChapter: 1, StartVerse: 1, EndChapter: 1, EndVerse: 3, UserID: 1,
	})

	assert.ErrorIs(t, err, domain.ErrAlreadyExists)
	assert.Same(t, existing, result)
}

func TestCreateFromPassage_Validation(t *testing.T) {
	svc := services.NewContentService(&mockContentRepository{}, &mockYouTubeClient{}, nil, services.WithBibleReference(&mockBibleReferenceRepo{books: testBibleBooks()}))

	cases := map[string]portservices.CreatePassageInput{
		"end verse before start":     {BookID: 1, StartChapter: 1, StartVerse: 5, EndChapter: 1, EndVerse: 2, UserID: 1},
		"end chapter before start":   {BookID: 1, StartChapter: 3, StartVerse: 1, EndChapter: 1, EndVerse: 1, UserID: 1},
		"unknown book":               {BookID: 99, StartChapter: 1, StartVerse: 1, EndChapter: 1, EndVerse: 1, UserID: 1},
		"chapter beyond book":        {BookID: 2, StartChapter: 3, StartVerse: 1, EndChapter: 3, EndVerse: 1, UserID: 1},
		"verse beyond chapter (end)": {BookID: 1, StartChapter: 1, StartVerse: 1, EndChapter: 1, EndVerse: 32, UserID: 1},
	}
	for name, input := range cases {
		t.Run(name, func(t *testing.T) {
			_, err := svc.CreateFromPassage(context.Background(), input)
			assert.ErrorIs(t, err, domain.ErrInvalidPassage)
			assert.ErrorIs(t, err, domain.ErrInvalidInput)
		})
	}
}

func TestCreateFromPassage_BibleRepoErrorAndMissingConfig(t *testing.T) {
	in := portservices.CreatePassageInput{BookID: 1, StartChapter: 1, StartVerse: 1, EndChapter: 1, EndVerse: 1, UserID: 1}

	svc := services.NewContentService(&mockContentRepository{}, &mockYouTubeClient{}, nil, services.WithBibleReference(&mockBibleReferenceRepo{err: errors.New("db down")}))
	_, err := svc.CreateFromPassage(context.Background(), in)
	require.Error(t, err)
	assert.Contains(t, err.Error(), "db down")

	unconfigured := services.NewContentService(&mockContentRepository{}, &mockYouTubeClient{}, nil)
	_, err = unconfigured.CreateFromPassage(context.Background(), in)
	require.Error(t, err)
}

func TestPassageText_ReturnsVersesWithResolvedReferences(t *testing.T) {
	bible := &mockBibleReferenceRepo{
		books: testBibleBooks(), // Genesis 31/25/24, Exodus 22/25
		texts: []domain.BibleVerseText{{VerseID: 31, Text: "last of Gen 1"}, {VerseID: 32, Text: "first of Gen 2"}, {VerseID: 33, Text: ""}},
	}
	svc := services.NewContentService(&mockContentRepository{}, &mockYouTubeClient{}, nil, services.WithBibleReference(bible))

	got, err := svc.PassageText(context.Background(), 31, 33)

	require.NoError(t, err)
	assert.Equal(t, "BSB", got.Translation)
	assert.Contains(t, got.Copyright, "public domain")
	require.Len(t, got.Verses, 3)
	assert.Equal(t, domain.PassageVerse{VerseID: 31, Chapter: 1, Verse: 31, Text: "last of Gen 1"}, got.Verses[0])
	assert.Equal(t, domain.PassageVerse{VerseID: 32, Chapter: 2, Verse: 1, Text: "first of Gen 2"}, got.Verses[1])
	assert.Equal(t, "", got.Verses[2].Text, "verses the BSB omits stay empty rather than failing")
}

func TestPassageText_Errors(t *testing.T) {
	svc := services.NewContentService(&mockContentRepository{}, &mockYouTubeClient{}, nil, services.WithBibleReference(&mockBibleReferenceRepo{
		books: testBibleBooks(),
		texts: []domain.BibleVerseText{{VerseID: 1, Text: "a"}},
	}))
	ctx := context.Background()

	_, err := svc.PassageText(ctx, 0, 1)
	assert.ErrorIs(t, err, domain.ErrInvalidPassage)
	_, err = svc.PassageText(ctx, 5, 4)
	assert.ErrorIs(t, err, domain.ErrInvalidPassage)
	_, err = svc.PassageText(ctx, 1, services.MaxPassageTextVerses+1)
	assert.ErrorIs(t, err, domain.ErrInvalidPassage, "range over the cap is rejected")

	// Verses missing from bible_verse_text (unseeded env or out-of-range ordinal).
	_, err = svc.PassageText(ctx, 1, 3)
	assert.ErrorIs(t, err, domain.ErrNotFound)

	unconfigured := services.NewContentService(&mockContentRepository{}, &mockYouTubeClient{}, nil)
	_, err = unconfigured.PassageText(ctx, 1, 1)
	require.Error(t, err)
}

func interlinearPtr(n int) *int { return &n }

func TestPassageInterlinear(t *testing.T) {
	ctx := context.Background()
	newSvc := func(repo *mockBibleReferenceRepo) *services.ContentService {
		return services.NewContentService(&mockContentRepository{}, &mockYouTubeClient{}, nil, services.WithBibleReference(repo))
	}
	words := []domain.InterlinearWordRow{
		{VerseID: 1, BSBSort: 1, Language: "heb", SourceSort: interlinearPtr(1), Source: "a", Strongs: "H0001", StrongsSource: "tagged", SpanHead: interlinearPtr(1), ChunkText: "In", Gloss: "x"},
		{VerseID: 2, BSBSort: 9, ChunkText: "Now"},
		{VerseID: 40, BSBSort: 5, ChunkText: "outside the requested range"},
	}

	t.Run("builds verses from the repository rows inside the range", func(t *testing.T) {
		got, err := newSvc(&mockBibleReferenceRepo{books: testBibleBooks(), words: words}).PassageInterlinear(ctx, 1, 2)
		require.NoError(t, err)
		require.Len(t, got.Verses, 2)
		assert.Equal(t, "In", got.Verses[0].Segments[0].Text)
		assert.Equal(t, "x", got.Verses[0].Words[0].Gloss)
		assert.Empty(t, got.Verses[1].Words)
	})

	t.Run("no rows is an empty result, not an error", func(t *testing.T) {
		got, err := newSvc(&mockBibleReferenceRepo{books: testBibleBooks()}).PassageInterlinear(ctx, 1, 3)
		require.NoError(t, err)
		assert.NotNil(t, got.Verses)
		assert.Empty(t, got.Verses)
	})

	t.Run("rejects bad ranges and oversize requests", func(t *testing.T) {
		svc := newSvc(&mockBibleReferenceRepo{books: testBibleBooks()})
		_, err := svc.PassageInterlinear(ctx, 0, 1)
		assert.ErrorIs(t, err, domain.ErrInvalidPassage)
		_, err = svc.PassageInterlinear(ctx, 5, 4)
		assert.ErrorIs(t, err, domain.ErrInvalidPassage)
		_, err = svc.PassageInterlinear(ctx, 1, services.MaxPassageTextVerses+1)
		assert.ErrorIs(t, err, domain.ErrInvalidPassage)
	})

	t.Run("propagates repository errors", func(t *testing.T) {
		_, err := newSvc(&mockBibleReferenceRepo{books: testBibleBooks(), err: errors.New("db down")}).PassageInterlinear(ctx, 1, 2)
		require.Error(t, err)
		assert.Contains(t, err.Error(), "db down")
	})

	t.Run("requires bible support to be configured", func(t *testing.T) {
		unconfigured := services.NewContentService(&mockContentRepository{}, &mockYouTubeClient{}, nil)
		_, err := unconfigured.PassageInterlinear(ctx, 1, 1)
		require.Error(t, err)
		assert.Contains(t, err.Error(), "not configured")
	})
}
