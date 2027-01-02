package resolvers

import (
	"context"
	"fmt"
	"log/slog"

	"github.com/CodeWarrior-debug/perspectize/backend/internal/adapters/auth"
	"github.com/CodeWarrior-debug/perspectize/backend/internal/adapters/graphql/model"
	"github.com/CodeWarrior-debug/perspectize/backend/internal/core/domain"
)

// ContentMetrics is the resolver for the contentMetrics field.
func (r *queryResolver) ContentMetrics(ctx context.Context, columns []*model.MetricColumnInput, filter *model.ContentFilter, columnRanges []*model.MetricColumnRangeInput, minContributors *int, sort *model.ContentMetricsSortInput, first *int, after *string, last *int, before *string, includeTotalCount *bool, scope *domain.ContentMetricsScope, gatherAll *bool) (*model.ContentMetricsPage, error) {
	if r.PerspectiveMetricsService == nil {
		return nil, fmt.Errorf("content metrics service not configured")
	}

	var viewerID *int
	if viewer, ok := auth.ForContext(ctx); ok {
		id := viewer.ID
		viewerID = &id
	}

	params := modelToContentMetricsParams(
		columns, filter, columnRanges, minContributors, sort,
		first, after, last, before, includeTotalCount, scope, gatherAll, viewerID,
	)

	page, err := r.PerspectiveMetricsService.ContentMetrics(ctx, params)
	if err != nil {
		if domain.KindOf(err) == domain.KindInvalid {
			return nil, kindedError(fmt.Sprintf("invalid contentMetrics arguments: %v", err), domain.KindInvalid)
		}
		slog.Error("querying content metrics failed", "error", err)
		return nil, fmt.Errorf("failed to get content metrics")
	}

	return contentMetricsPageToModel(page), nil
}

// MetricValues is the resolver for the metricValues field.
func (r *perspectiveResolver) MetricValues(ctx context.Context, obj *model.Perspective, metrics []*model.MetricRefInput) ([]*float64, error) {
	source := perspectiveModelToMetricSource(obj)
	out := make([]*float64, len(metrics))
	for i, m := range metrics {
		ref := modelToMetricRef(m)
		if err := ref.Validate(); err != nil {
			return nil, kindedError(fmt.Sprintf("invalid metricValues arguments: %v", err), domain.KindInvalid)
		}
		out[i] = source.ValueOf(ref)
	}
	return out, nil
}
