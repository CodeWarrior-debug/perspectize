package services_test

import (
	"context"
	"testing"

	"github.com/CodeWarrior-debug/perspectize/backend/internal/core/domain"
	"github.com/CodeWarrior-debug/perspectize/backend/internal/core/services"
	"github.com/stretchr/testify/assert"
	"github.com/stretchr/testify/require"
)

func TestPerspectiveService_ListPerspectives_ScopeAndMetrics(t *testing.T) {
	ctx := context.Background()

	t.Run("scope MINE without viewer returns empty page and issues 0 repo calls", func(t *testing.T) {
		calls := 0
		repo := &mockPerspectiveRepository{
			listFn: func(context.Context, domain.PerspectiveListParams) (*domain.PaginatedPerspectives, error) {
				calls++
				return &domain.PaginatedPerspectives{}, nil
			},
		}
		svc := services.NewPerspectiveService(repo, &mockUserRepoForPerspective{})
		scope := domain.PerspectiveScopeMine

		page, err := svc.ListPerspectives(ctx, domain.PerspectiveListParams{
			ViewerID:          nil,
			IncludeTotalCount: false,
			Filter:            &domain.PerspectiveFilter{Scope: &scope},
		})

		require.NoError(t, err)
		assert.Equal(t, 0, calls)
		assert.Empty(t, page.Items)
		assert.Nil(t, page.TotalCount)
	})

	t.Run("scope MINE without viewer and IncludeTotalCount returns zero and issues 0 repo calls", func(t *testing.T) {
		calls := 0
		repo := &mockPerspectiveRepository{
			listFn: func(context.Context, domain.PerspectiveListParams) (*domain.PaginatedPerspectives, error) {
				calls++
				return &domain.PaginatedPerspectives{}, nil
			},
		}
		svc := services.NewPerspectiveService(repo, &mockUserRepoForPerspective{})
		scope := domain.PerspectiveScopeMine

		page, err := svc.ListPerspectives(ctx, domain.PerspectiveListParams{
			ViewerID:          nil,
			IncludeTotalCount: true,
			Filter:            &domain.PerspectiveFilter{Scope: &scope},
		})

		require.NoError(t, err)
		assert.Equal(t, 0, calls)
		assert.Empty(t, page.Items)
		require.NotNil(t, page.TotalCount)
		assert.Equal(t, 0, *page.TotalCount)
	})

	t.Run("scope MINE with viewer clears client userID without mutating caller filter", func(t *testing.T) {
		var captured domain.PerspectiveListParams
		calls := 0
		repo := &mockPerspectiveRepository{
			listFn: func(_ context.Context, params domain.PerspectiveListParams) (*domain.PaginatedPerspectives, error) {
				calls++
				captured = params
				return &domain.PaginatedPerspectives{Items: []*domain.Perspective{}}, nil
			},
		}
		svc := services.NewPerspectiveService(repo, &mockUserRepoForPerspective{})
		scope := domain.PerspectiveScopeMine
		callerFilter := &domain.PerspectiveFilter{
			UserID: pvInt(999),
			Scope:  &scope,
		}

		_, err := svc.ListPerspectives(ctx, domain.PerspectiveListParams{
			ViewerID: pvInt(7),
			Filter:   callerFilter,
		})

		require.NoError(t, err)
		assert.Equal(t, 1, calls)
		assert.False(t, captured.RestrictToPublicOrOwner)
		require.NotNil(t, captured.Filter)
		assert.Nil(t, captured.Filter.UserID, "client userID ignored on scope MINE")
		require.NotNil(t, callerFilter.UserID, "caller filter must not be mutated")
		assert.Equal(t, 999, *callerFilter.UserID)
	})

	t.Run("scope PUBLIC sets RestrictToPublicOrOwner false even when anonymous", func(t *testing.T) {
		var captured domain.PerspectiveListParams
		repo := &mockPerspectiveRepository{
			listFn: func(_ context.Context, params domain.PerspectiveListParams) (*domain.PaginatedPerspectives, error) {
				captured = params
				return &domain.PaginatedPerspectives{Items: []*domain.Perspective{}}, nil
			},
		}
		svc := services.NewPerspectiveService(repo, &mockUserRepoForPerspective{})
		scope := domain.PerspectiveScopePublic

		_, err := svc.ListPerspectives(ctx, domain.PerspectiveListParams{
			ViewerID: nil,
			Filter: &domain.PerspectiveFilter{
				UserID: pvInt(5),
				Scope:  &scope,
			},
		})

		require.NoError(t, err)
		assert.False(t, captured.RestrictToPublicOrOwner)
		require.NotNil(t, captured.Filter.UserID)
		assert.Equal(t, 5, *captured.Filter.UserID)
	})

	t.Run("invalid metric range or sort fails before repo even for anonymous MINE", func(t *testing.T) {
		calls := 0
		repo := &mockPerspectiveRepository{
			listFn: func(context.Context, domain.PerspectiveListParams) (*domain.PaginatedPerspectives, error) {
				calls++
				return &domain.PaginatedPerspectives{}, nil
			},
		}
		svc := services.NewPerspectiveService(repo, &mockUserRepoForPerspective{})
		scope := domain.PerspectiveScopeMine
		badMin := -5.0

		_, err := svc.ListPerspectives(ctx, domain.PerspectiveListParams{
			ViewerID: nil,
			Filter: &domain.PerspectiveFilter{
				Scope: &scope,
				MetricRanges: []domain.MetricRange{
					{Ref: domain.MetricRef{Metric: domain.PerspectiveMetricQuality}, Min: &badMin},
				},
			},
		})
		require.ErrorIs(t, err, domain.ErrInvalidInput)
		assert.Equal(t, 0, calls)

		_, err = svc.ListPerspectives(ctx, domain.PerspectiveListParams{
			MetricSort: &domain.PerspectiveMetricSort{
				Ref:   domain.MetricRef{Metric: domain.PerspectiveMetric("NOPE")},
				Order: domain.SortOrderDesc,
			},
		})
		require.ErrorIs(t, err, domain.ErrInvalidInput)
		assert.Equal(t, 0, calls)
	})
}
