package resolvers_test

import (
	"context"
	"encoding/json"
	"errors"
	"net/http"
	"net/http/httptest"
	"strings"
	"testing"
	"time"

	"github.com/99designs/gqlgen/graphql/handler"
	"github.com/CodeWarrior-debug/perspectize/backend/internal/adapters/auth"
	"github.com/CodeWarrior-debug/perspectize/backend/internal/adapters/graphql/directives"
	"github.com/CodeWarrior-debug/perspectize/backend/internal/adapters/graphql/generated"
	"github.com/CodeWarrior-debug/perspectize/backend/internal/adapters/graphql/model"
	"github.com/CodeWarrior-debug/perspectize/backend/internal/adapters/graphql/resolvers"
	"github.com/CodeWarrior-debug/perspectize/backend/internal/core/domain"
	"github.com/CodeWarrior-debug/perspectize/backend/internal/core/services"
	"github.com/stretchr/testify/assert"
	"github.com/stretchr/testify/require"
)

type fakePerspectiveMetricsService struct {
	gotParams domain.ContentMetricsParams
	calls     int
	page      *domain.ContentMetricsPage
	err       error
}

func (f *fakePerspectiveMetricsService) ContentMetrics(_ context.Context, params domain.ContentMetricsParams) (*domain.ContentMetricsPage, error) {
	f.calls++
	f.gotParams = params
	return f.page, f.err
}

func executeGraphQLHandler(t *testing.T, h http.Handler, query string, viewer *domain.AuthenticatedUser) graphqlResponse {
	t.Helper()
	body := `{"query":` + jsonString(query) + `}`
	req := httptest.NewRequest(http.MethodPost, "/graphql", strings.NewReader(body))
	req.Header.Set("Content-Type", "application/json")
	if viewer != nil {
		req = req.WithContext(auth.WithAuthenticatedUser(req.Context(), viewer))
	}
	rec := httptest.NewRecorder()
	h.ServeHTTP(rec, req)
	require.Equal(t, http.StatusOK, rec.Code)

	var out graphqlResponse
	require.NoError(t, json.NewDecoder(rec.Body).Decode(&out))
	return out
}

func newMetricsTestHandler(metricsSvc *fakePerspectiveMetricsService, perspectiveRepo *mockPerspectiveRepository) http.Handler {
	contentRepo := &mockContentRepository{}
	userRepo := &mockUserRepository{}
	contentSvc := services.NewContentService(contentRepo, &mockYouTubeClient{}, nil)
	userSvc := services.NewUserService(userRepo, contentRepo, perspectiveRepo, nil, nil, nil)
	perspectiveSvc := services.NewPerspectiveService(perspectiveRepo, userRepo)
	categorySvc := services.NewCategoryService(&mockCategoryRepository{}, contentRepo, &mockWikidataClient{})

	resolver := resolvers.NewResolver(contentSvc, userSvc, perspectiveSvc, categorySvc, nil, nil, nil)
	resolver.PerspectiveMetricsService = metricsSvc

	directiveRoot := directives.NewDirectiveRoot(contentSvc, perspectiveSvc)
	return handler.NewDefaultServer(generated.NewExecutableSchema(generated.Config{
		Resolvers: resolver,
		Directives: generated.DirectiveRoot{
			Auth:  directiveRoot.Auth,
			Owner: directiveRoot.Owner,
		},
	}))
}

func TestContentMetricsResolver_NotConfigured(t *testing.T) {
	r := &resolvers.Resolver{}
	_, err := r.Query().ContentMetrics(
		context.Background(),
		[]*model.MetricColumnInput{{Metric: &model.MetricRefInput{Metric: domain.PerspectiveMetricQuality}, Aggregator: domain.MetricAggregatorAvg}},
		nil, nil, nil, nil, nil, nil, nil, nil, nil, nil, nil,
	)
	require.Error(t, err)
	assert.Contains(t, err.Error(), "not configured")
}

func TestContentMetricsResolver_WiresViewerParamsAndMapsResponse(t *testing.T) {
	val := 8250.0
	mineVal := 9000.0
	avg := 8250.0
	median := 8500.0
	minV := 7000.0
	maxV := 9000.0
	stddev := 829.15
	total := 1
	endCursor := "cur_1"
	minePID := 42
	minePrivacy := domain.PrivacyPrivate
	now := time.Date(2026, 5, 1, 12, 0, 0, 0, time.UTC)

	svc := &fakePerspectiveMetricsService{
		page: &domain.ContentMetricsPage{
			Items: []*domain.ContentMetricsRow{
				{
					Content: &domain.Content{
						ID:            10,
						Name:          "Test Movie",
						ContentType:   domain.ContentTypeMovie,
						AddedByUserID: 3,
						Privacy:       domain.PrivacyPublic,
						CreatedAt:     now,
						UpdatedAt:     now,
					},
					Contributors: 2,
					Cells: []domain.MetricCell{
						{
							Value:     &val,
							N:         2,
							LowSample: true,
							Mine:      &mineVal,
							All: &domain.MetricAggregates{
								Count:  2,
								Avg:    &avg,
								Median: &median,
								Min:    &minV,
								Max:    &maxV,
								StdDev: &stddev,
							},
						},
					},
					MinePerspectiveID: &minePID,
					MinePrivacy:       &minePrivacy,
				},
			},
			HasNext:    true,
			EndCursor:  &endCursor,
			TotalCount: &total,
			Scope:      domain.ContentMetricsScopeEveryone,
		},
	}

	h := newMetricsTestHandler(svc, &mockPerspectiveRepository{})
	viewer := &domain.AuthenticatedUser{ID: 7, Username: "alice", Role: domain.UserRoleDefault}

	query := `{
		contentMetrics(
			columns: [{ metric: { metric: QUALITY }, aggregator: AVG }]
			filter: { contentTypes: [MOVIE], search: "test" }
			columnRanges: [{ column: { metric: { metric: QUALITY }, aggregator: AVG }, min: 5000, max: 10000 }]
			minContributors: 2
			sort: { column: { metric: { metric: QUALITY }, aggregator: AVG }, order: DESC }
			first: 15
			includeTotalCount: true
			scope: EVERYONE
			gatherAll: true
		) {
			scope
			totalCount
			pageInfo { hasNextPage hasPreviousPage endCursor }
			items {
				contributors
				minePerspectiveID
				minePrivacy
				content { id name contentType }
				cells {
					value
					n
					lowSample
					mine
					all { count avg median min max stddev }
				}
			}
		}
	}`

	resp := executeGraphQLHandler(t, h, query, viewer)
	require.Empty(t, resp.Errors)
	require.Equal(t, 1, svc.calls)

	// ViewerID must come from the auth context.
	require.NotNil(t, svc.gotParams.ViewerID)
	assert.Equal(t, 7, *svc.gotParams.ViewerID)

	// Params mapped faithfully.
	require.Len(t, svc.gotParams.Columns, 1)
	assert.Equal(t, domain.PerspectiveMetricQuality, svc.gotParams.Columns[0].Ref.Metric)
	assert.Equal(t, domain.MetricAggregatorAvg, svc.gotParams.Columns[0].Aggregator)
	require.NotNil(t, svc.gotParams.Filter)
	assert.Equal(t, []domain.ContentType{domain.ContentTypeMovie}, svc.gotParams.Filter.ContentTypes)
	require.NotNil(t, svc.gotParams.Filter.Search)
	assert.Equal(t, "test", *svc.gotParams.Filter.Search)
	require.Len(t, svc.gotParams.ColumnRanges, 1)
	assert.Equal(t, 5000.0, *svc.gotParams.ColumnRanges[0].Min)
	assert.Equal(t, 10000.0, *svc.gotParams.ColumnRanges[0].Max)
	assert.Equal(t, 2, svc.gotParams.MinContributors)
	require.NotNil(t, svc.gotParams.Sort)
	require.NotNil(t, svc.gotParams.Sort.Column)
	assert.Equal(t, domain.SortOrderDesc, svc.gotParams.Sort.Order)
	require.NotNil(t, svc.gotParams.First)
	assert.Equal(t, 15, *svc.gotParams.First)
	assert.True(t, svc.gotParams.IncludeTotalCount)
	assert.Equal(t, domain.ContentMetricsScopeEveryone, svc.gotParams.Scope)
	assert.True(t, svc.gotParams.GatherAll)

	var decoded struct {
		ContentMetrics struct {
			Scope      string `json:"scope"`
			TotalCount *int   `json:"totalCount"`
			PageInfo   struct {
				HasNextPage     bool    `json:"hasNextPage"`
				HasPreviousPage bool    `json:"hasPreviousPage"`
				EndCursor       *string `json:"endCursor"`
			} `json:"pageInfo"`
			Items []struct {
				Contributors      int     `json:"contributors"`
				MinePerspectiveID *string `json:"minePerspectiveID"`
				MinePrivacy       *string `json:"minePrivacy"`
				Content           struct {
					ID          string `json:"id"`
					Name        string `json:"name"`
					ContentType string `json:"contentType"`
				} `json:"content"`
				Cells []struct {
					Value     *float64 `json:"value"`
					N         int      `json:"n"`
					LowSample bool     `json:"lowSample"`
					Mine      *float64 `json:"mine"`
					All       *struct {
						Count  int      `json:"count"`
						Avg    *float64 `json:"avg"`
						Median *float64 `json:"median"`
						Min    *float64 `json:"min"`
						Max    *float64 `json:"max"`
						Stddev *float64 `json:"stddev"`
					} `json:"all"`
				} `json:"cells"`
			} `json:"items"`
		} `json:"contentMetrics"`
	}
	require.NoError(t, json.Unmarshal(resp.Data, &decoded))
	assert.Equal(t, "EVERYONE", decoded.ContentMetrics.Scope)
	require.NotNil(t, decoded.ContentMetrics.TotalCount)
	assert.Equal(t, 1, *decoded.ContentMetrics.TotalCount)
	assert.True(t, decoded.ContentMetrics.PageInfo.HasNextPage)
	require.Len(t, decoded.ContentMetrics.Items, 1)
	item := decoded.ContentMetrics.Items[0]
	assert.Equal(t, "10", item.Content.ID)
	assert.Equal(t, "Test Movie", item.Content.Name)
	require.NotNil(t, item.MinePerspectiveID)
	assert.Equal(t, "42", *item.MinePerspectiveID)
	require.NotNil(t, item.MinePrivacy)
	assert.Equal(t, "PRIVATE", *item.MinePrivacy)
	require.Len(t, item.Cells, 1)
	assert.Equal(t, 8250.0, *item.Cells[0].Value)
	assert.True(t, item.Cells[0].LowSample)
	assert.Equal(t, 9000.0, *item.Cells[0].Mine)
	require.NotNil(t, item.Cells[0].All)
	assert.Equal(t, 2, item.Cells[0].All.Count)
	assert.InDelta(t, 829.15, *item.Cells[0].All.Stddev, 0.01)
}

func TestContentMetricsResolver_ErrorsAndAnonymousViewer(t *testing.T) {
	t.Run("anonymous viewer leaves ViewerID nil", func(t *testing.T) {
		svc := &fakePerspectiveMetricsService{
			page: &domain.ContentMetricsPage{Items: []*domain.ContentMetricsRow{}, Scope: domain.ContentMetricsScopeEveryone},
		}
		h := newMetricsTestHandler(svc, &mockPerspectiveRepository{})
		resp := executeGraphQLHandler(t, h, `{ contentMetrics(columns: [{ metric: { metric: QUALITY }, aggregator: COUNT }]) { scope items { contributors } } }`, nil)
		require.Empty(t, resp.Errors)
		assert.Nil(t, svc.gotParams.ViewerID)
		require.NotNil(t, svc.gotParams.First)
		assert.Equal(t, 25, *svc.gotParams.First)
	})

	t.Run("invalid input surfaces INVALID_INPUT", func(t *testing.T) {
		svc := &fakePerspectiveMetricsService{
			err: errors.Join(domain.ErrInvalidInput, errors.New("columns must have between 1 and 12 entries")),
		}
		h := newMetricsTestHandler(svc, &mockPerspectiveRepository{})
		resp := executeGraphQLHandler(t, h, `{ contentMetrics(columns: []) { scope } }`, nil)
		require.Len(t, resp.Errors, 1)
		assert.Contains(t, resp.Errors[0].Message, "invalid contentMetrics arguments")
		assert.Equal(t, string(domain.KindInvalid), resp.Errors[0].Extensions["code"])
	})

	t.Run("unexpected error is masked", func(t *testing.T) {
		svc := &fakePerspectiveMetricsService{
			err: errors.New("pq: secret connection failure"),
		}
		h := newMetricsTestHandler(svc, &mockPerspectiveRepository{})
		resp := executeGraphQLHandler(t, h, `{ contentMetrics(columns: [{ metric: { metric: QUALITY }, aggregator: AVG }]) { scope } }`, nil)
		require.Len(t, resp.Errors, 1)
		assert.Equal(t, "failed to get content metrics", resp.Errors[0].Message)
		assert.NotContains(t, resp.Errors[0].Message, "secret")
	})
}

func TestPerspectiveMetricValues_ComputesWithoutDB(t *testing.T) {
	q := 8000
	a := 4500
	love := "Love"
	other := "Joy"
	r := &resolvers.Resolver{} // zero services: proves zero DB/service calls

	obj := &model.Perspective{
		ID:        "1",
		UserID:    "1",
		Quality:   &q,
		Agreement: &a,
		CustomFields: map[string]any{
			"originality": 7250,
			"clarity":     "not-a-number",
			"depth":       15000, // out of [0, 10000]
		},
		Feelings: []*model.FeelingEntry{
			{Emoji: "🥰", Label: &love, Intensity: 6000},
			{Emoji: "🥰", Label: &other, Intensity: 9200},
		},
	}

	metrics := []*model.MetricRefInput{
		{Metric: domain.PerspectiveMetricQuality},
		{Metric: domain.PerspectiveMetricConfidence}, // unset -> nil
		{Metric: domain.PerspectiveMetricOriginality},
		{Metric: domain.PerspectiveMetricClarity}, // invalid non-numeric -> nil
		{Metric: domain.PerspectiveMetricDepth},   // out of range -> nil
		{Metric: domain.PerspectiveMetricFeeling, Feeling: &model.FeelingKeyInput{Emoji: "🥰"}},
		{Metric: domain.PerspectiveMetricFeeling, Feeling: &model.FeelingKeyInput{Emoji: "🥰", Label: strPtr("love")}},
		{Metric: domain.PerspectiveMetricFeeling, Feeling: &model.FeelingKeyInput{Emoji: "😢"}},
	}

	vals, err := r.Perspective().MetricValues(context.Background(), obj, metrics)
	require.NoError(t, err)
	require.Len(t, vals, len(metrics))

	require.NotNil(t, vals[0])
	assert.Equal(t, 8000.0, *vals[0])
	assert.Nil(t, vals[1])
	require.NotNil(t, vals[2])
	assert.Equal(t, 7250.0, *vals[2])
	assert.Nil(t, vals[3])
	assert.Nil(t, vals[4])
	require.NotNil(t, vals[5])
	assert.Equal(t, 9200.0, *vals[5]) // MAX intensity across matching emoji
	require.NotNil(t, vals[6])
	assert.Equal(t, 6000.0, *vals[6]) // case-insensitive label match
	assert.Nil(t, vals[7])
}

func TestPerspectiveMetricValues_RejectsInvalidMetricRef(t *testing.T) {
	r := &resolvers.Resolver{}
	obj := &model.Perspective{ID: "1", UserID: "1"}

	t.Run("FEELING without emoji", func(t *testing.T) {
		_, err := r.Perspective().MetricValues(context.Background(), obj, []*model.MetricRefInput{
			{Metric: domain.PerspectiveMetricFeeling},
		})
		require.Error(t, err)
		assert.Contains(t, err.Error(), "invalid metricValues arguments")
	})

	t.Run("non-FEELING with feeling key", func(t *testing.T) {
		_, err := r.Perspective().MetricValues(context.Background(), obj, []*model.MetricRefInput{
			{Metric: domain.PerspectiveMetricQuality, Feeling: &model.FeelingKeyInput{Emoji: "🥰"}},
		})
		require.Error(t, err)
		assert.Contains(t, err.Error(), "invalid metricValues arguments")
	})
}

func TestPerspectivesResolver_MapsMetricFilterAndSort(t *testing.T) {
	var capturedParams domain.PerspectiveListParams
	q := 9000
	now := time.Date(2026, 5, 1, 12, 0, 0, 0, time.UTC)

	repo := &mockPerspectiveRepository{
		listFn: func(ctx context.Context, params domain.PerspectiveListParams) (*domain.PaginatedPerspectives, error) {
			capturedParams = params
			return &domain.PaginatedPerspectives{
				Items: []*domain.Perspective{
					{
						ID:           5,
						UserID:       7,
						Quality:      &q,
						Privacy:      domain.PrivacyPublic,
						CustomFields: json.RawMessage(`{"rigor":8100}`),
						Feelings:     []domain.FeelingEntry{{Emoji: "🔥", Label: "Hyped", Intensity: 7700}},
						CreatedAt:    now,
						UpdatedAt:    now,
					},
				},
			}, nil
		},
	}

	h := newMetricsTestHandler(nil, repo)
	viewer := &domain.AuthenticatedUser{ID: 7, Username: "alice", Role: domain.UserRoleDefault}

	query := `{
		perspectives(
			filter: {
				scope: MINE
				contentTypes: [MOVIE, BOOK]
				metricRanges: [
					{ metric: { metric: QUALITY }, min: 5000, max: 10000 }
					{ metric: { metric: FEELING, feeling: { emoji: "🔥" } }, min: 3000 }
				]
				search: "brilliant"
			}
			metricSort: { metric: { metric: RIGOR }, order: DESC }
		) {
			items {
				id
				metricValues(metrics: [{ metric: QUALITY }, { metric: RIGOR }, { metric: FEELING, feeling: { emoji: "🔥" } }])
			}
		}
	}`

	resp := executeGraphQLHandler(t, h, query, viewer)
	require.Empty(t, resp.Errors)

	require.NotNil(t, capturedParams.Filter)
	require.NotNil(t, capturedParams.Filter.Scope)
	assert.Equal(t, domain.PerspectiveScopeMine, *capturedParams.Filter.Scope)
	assert.Equal(t, []domain.ContentType{domain.ContentTypeMovie, domain.ContentTypeBook}, capturedParams.Filter.ContentTypes)
	require.NotNil(t, capturedParams.Filter.Search)
	assert.Equal(t, "brilliant", *capturedParams.Filter.Search)
	require.Len(t, capturedParams.Filter.MetricRanges, 2)
	assert.Equal(t, domain.PerspectiveMetricQuality, capturedParams.Filter.MetricRanges[0].Ref.Metric)
	assert.Equal(t, 5000.0, *capturedParams.Filter.MetricRanges[0].Min)
	assert.Equal(t, 10000.0, *capturedParams.Filter.MetricRanges[0].Max)
	assert.Equal(t, domain.PerspectiveMetricFeeling, capturedParams.Filter.MetricRanges[1].Ref.Metric)
	require.NotNil(t, capturedParams.Filter.MetricRanges[1].Ref.Feeling)
	assert.Equal(t, "🔥", capturedParams.Filter.MetricRanges[1].Ref.Feeling.Emoji)

	require.NotNil(t, capturedParams.MetricSort)
	assert.Equal(t, domain.PerspectiveMetricRigor, capturedParams.MetricSort.Ref.Metric)
	assert.Equal(t, domain.SortOrderDesc, capturedParams.MetricSort.Order)

	var decoded struct {
		Perspectives struct {
			Items []struct {
				ID           string     `json:"id"`
				MetricValues []*float64 `json:"metricValues"`
			} `json:"items"`
		} `json:"perspectives"`
	}
	require.NoError(t, json.Unmarshal(resp.Data, &decoded))
	require.Len(t, decoded.Perspectives.Items, 1)
	assert.Equal(t, []*float64{floatPtr(9000), floatPtr(8100), floatPtr(7700)}, decoded.Perspectives.Items[0].MetricValues)
}

func strPtr(s string) *string     { return &s }
func floatPtr(f float64) *float64 { return &f }
