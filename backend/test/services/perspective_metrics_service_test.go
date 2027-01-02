package services_test

import (
	"context"
	"errors"
	"testing"

	"github.com/CodeWarrior-debug/perspectize/backend/internal/core/domain"
	"github.com/CodeWarrior-debug/perspectize/backend/internal/core/services"
	"github.com/stretchr/testify/assert"
	"github.com/stretchr/testify/require"
)

type mockPerspectiveMetricsRepo struct {
	calls  int
	got    domain.ContentMetricsParams
	result *domain.ContentMetricsPage
	err    error
}

func (m *mockPerspectiveMetricsRepo) ContentMetrics(_ context.Context, params domain.ContentMetricsParams) (*domain.ContentMetricsPage, error) {
	m.calls++
	m.got = params
	if m.err != nil {
		return nil, m.err
	}
	if m.result != nil {
		return m.result, nil
	}
	return &domain.ContentMetricsPage{
		Items: []*domain.ContentMetricsRow{},
		Scope: params.Scope,
	}, nil
}

func TestPerspectiveMetricsService_DefaultsAndLowSamplePinning(t *testing.T) {
	repo := &mockPerspectiveMetricsRepo{}
	svc := services.NewPerspectiveMetricsService(repo)

	page, err := svc.ContentMetrics(context.Background(), domain.ContentMetricsParams{
		Columns: []domain.MetricColumn{
			{Ref: domain.MetricRef{Metric: domain.PerspectiveMetricQuality}, Aggregator: domain.MetricAggregatorAvg},
		},
		LowSampleBelow: 99, // caller must not override policy
	})

	require.NoError(t, err)
	assert.Equal(t, 1, repo.calls)
	assert.Equal(t, domain.ContentMetricsScopeEveryone, repo.got.Scope)
	require.NotNil(t, repo.got.First)
	assert.Equal(t, domain.DefaultContentMetricsLimit, *repo.got.First)
	assert.Equal(t, domain.LowSampleThreshold, repo.got.LowSampleBelow)
	assert.Equal(t, domain.ContentMetricsScopeEveryone, page.Scope)
}

func TestPerspectiveMetricsService_PreservesExplicitPaging(t *testing.T) {
	repo := &mockPerspectiveMetricsRepo{}
	svc := services.NewPerspectiveMetricsService(repo)
	last := 10
	before := "cursor"

	_, err := svc.ContentMetrics(context.Background(), domain.ContentMetricsParams{
		Columns: []domain.MetricColumn{
			{Ref: domain.MetricRef{Metric: domain.PerspectiveMetricQuality}, Aggregator: domain.MetricAggregatorCount},
		},
		Last:   &last,
		Before: &before,
	})

	require.NoError(t, err)
	assert.Equal(t, 1, repo.calls)
	assert.Nil(t, repo.got.First)
	require.NotNil(t, repo.got.Last)
	assert.Equal(t, 10, *repo.got.Last)
}

func TestPerspectiveMetricsService_ScopeMine(t *testing.T) {
	t.Run("anonymous MINE returns empty page without calling repo", func(t *testing.T) {
		repo := &mockPerspectiveMetricsRepo{}
		svc := services.NewPerspectiveMetricsService(repo)

		page, err := svc.ContentMetrics(context.Background(), domain.ContentMetricsParams{
			Columns: []domain.MetricColumn{
				{Ref: domain.MetricRef{Metric: domain.PerspectiveMetricQuality}, Aggregator: domain.MetricAggregatorAvg},
			},
			Scope:             domain.ContentMetricsScopeMine,
			ViewerID:          nil,
			IncludeTotalCount: false,
		})

		require.NoError(t, err)
		assert.Equal(t, 0, repo.calls)
		assert.Empty(t, page.Items)
		assert.Nil(t, page.TotalCount)
		assert.Equal(t, domain.ContentMetricsScopeMine, page.Scope)
	})

	t.Run("anonymous MINE with IncludeTotalCount returns zero without calling repo", func(t *testing.T) {
		repo := &mockPerspectiveMetricsRepo{}
		svc := services.NewPerspectiveMetricsService(repo)

		page, err := svc.ContentMetrics(context.Background(), domain.ContentMetricsParams{
			Columns: []domain.MetricColumn{
				{Ref: domain.MetricRef{Metric: domain.PerspectiveMetricQuality}, Aggregator: domain.MetricAggregatorAvg},
			},
			Scope:             domain.ContentMetricsScopeMine,
			ViewerID:          nil,
			IncludeTotalCount: true,
		})

		require.NoError(t, err)
		assert.Equal(t, 0, repo.calls)
		assert.Empty(t, page.Items)
		require.NotNil(t, page.TotalCount)
		assert.Equal(t, 0, *page.TotalCount)
		assert.Equal(t, domain.ContentMetricsScopeMine, page.Scope)
	})

	t.Run("signed-in MINE delegates to repo", func(t *testing.T) {
		repo := &mockPerspectiveMetricsRepo{}
		svc := services.NewPerspectiveMetricsService(repo)
		viewer := 42

		page, err := svc.ContentMetrics(context.Background(), domain.ContentMetricsParams{
			Columns: []domain.MetricColumn{
				{Ref: domain.MetricRef{Metric: domain.PerspectiveMetricQuality}, Aggregator: domain.MetricAggregatorAvg},
			},
			Scope:    domain.ContentMetricsScopeMine,
			ViewerID: &viewer,
		})

		require.NoError(t, err)
		assert.Equal(t, 1, repo.calls)
		require.NotNil(t, repo.got.ViewerID)
		assert.Equal(t, 42, *repo.got.ViewerID)
		assert.Equal(t, domain.ContentMetricsScopeMine, page.Scope)
	})
}

func TestPerspectiveMetricsService_ValidationRejectsBeforeRepo(t *testing.T) {
	tests := []struct {
		name   string
		params domain.ContentMetricsParams
	}{
		{
			name:   "no columns",
			params: domain.ContentMetricsParams{Scope: domain.ContentMetricsScopeMine},
		},
		{
			name: "invalid scope",
			params: domain.ContentMetricsParams{
				Columns: []domain.MetricColumn{{Ref: domain.MetricRef{Metric: domain.PerspectiveMetricQuality}, Aggregator: domain.MetricAggregatorAvg}},
				Scope:   domain.ContentMetricsScope("INVALID"),
			},
		},
		{
			name: "first exceeds max",
			params: domain.ContentMetricsParams{
				Columns: []domain.MetricColumn{{Ref: domain.MetricRef{Metric: domain.PerspectiveMetricQuality}, Aggregator: domain.MetricAggregatorAvg}},
				First:   pvInt(101),
			},
		},
	}

	for _, tc := range tests {
		t.Run(tc.name, func(t *testing.T) {
			repo := &mockPerspectiveMetricsRepo{}
			svc := services.NewPerspectiveMetricsService(repo)

			page, err := svc.ContentMetrics(context.Background(), tc.params)
			assert.Nil(t, page)
			require.Error(t, err)
			assert.ErrorIs(t, err, domain.ErrInvalidInput)
			assert.Equal(t, 0, repo.calls)
		})
	}
}

func TestPerspectiveMetricsService_WrapsRepoErrors(t *testing.T) {
	sentinel := errors.New("db down")
	repo := &mockPerspectiveMetricsRepo{err: sentinel}
	svc := services.NewPerspectiveMetricsService(repo)

	page, err := svc.ContentMetrics(context.Background(), domain.ContentMetricsParams{
		Columns: []domain.MetricColumn{
			{Ref: domain.MetricRef{Metric: domain.PerspectiveMetricQuality}, Aggregator: domain.MetricAggregatorAvg},
		},
	})

	assert.Nil(t, page)
	require.Error(t, err)
	assert.ErrorIs(t, err, sentinel)
}
