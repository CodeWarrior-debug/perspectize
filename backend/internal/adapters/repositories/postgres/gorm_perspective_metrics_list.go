package postgres

import (
	"context"
	"fmt"
	"slices"
	"strings"

	"github.com/CodeWarrior-debug/perspectize/backend/internal/core/domain"
	paginator "github.com/pilagod/gorm-cursor-paginator/v2/paginator"
	"gorm.io/gorm"
	"gorm.io/gorm/clause"
)

// perspectiveMetricExpr renders a MetricRef as a float8 SQL expression on alias,
// returning any bound parameters required (non-empty only for FEELING).
func perspectiveMetricExpr(alias string, ref domain.MetricRef) (string, []any, error) {
	if col, ok := standardMetricColumnSQL[ref.Metric]; ok {
		return alias + "." + col + "::float8", nil, nil
	}
	if key, ok := optionalMetricCFKey(ref.Metric); ok {
		return cfNumExpr(alias, key), nil, nil
	}
	if ref.Metric == domain.PerspectiveMetricFeeling && ref.Feeling != nil {
		sql := "(SELECT MAX((f->>'intensity')::float8) FROM unnest(" + alias + ".feelings) f " +
			"WHERE f->>'emoji' = ? AND (?::text IS NULL OR lower(f->>'label') = lower(?)))"
		return sql, []any{ref.Feeling.Emoji, ref.Feeling.Label, ref.Feeling.Label}, nil
	}
	return "", nil, fmt.Errorf("%w: unknown metric %q", domain.ErrInvalidInput, ref.Metric)
}

// applyPerspectiveMetricFilters applies perspective list filters (Scope,
// ContentTypes, Search, MetricRanges) and content privacy visibility to query.
// When ContentTypes is non-empty it replaces perspectiveContentSQL so
// contentless perspectives do not pass.
func applyPerspectiveMetricFilters(query *gorm.DB, params domain.PerspectiveListParams) (*gorm.DB, error) {
	hasContentTypes := params.Filter != nil && len(params.Filter.ContentTypes) > 0

	if params.Filter != nil {
		if params.Filter.Scope != nil {
			switch *params.Filter.Scope {
			case domain.PerspectiveScopeMine:
				if params.ViewerID != nil {
					query = query.Where("perspectives.user_id = ?", *params.ViewerID)
				} else {
					query = query.Where("FALSE")
				}
			case domain.PerspectiveScopePublic:
				query = query.Where("perspectives.privacy = ?", privacyToDBValue(domain.PrivacyPublic))
			}
		}

		if params.Filter.Search != nil {
			if trimmed := strings.TrimSpace(*params.Filter.Search); trimmed != "" {
				pattern := "%" + trimmed + "%"
				query = query.Where(
					"(perspectives.description ILIKE ? OR perspectives.review ILIKE ? OR "+
						"EXISTS (SELECT 1 FROM content cs WHERE cs.id = perspectives.content_id AND cs.name ILIKE ?))",
					pattern, pattern, pattern,
				)
			}
		}

		for _, mr := range params.Filter.MetricRanges {
			expr, args, err := perspectiveMetricExpr("perspectives", mr.Ref)
			if err != nil {
				return nil, err
			}
			if mr.Min != nil {
				query = query.Where(expr+" >= ?", append(slices.Clone(args), *mr.Min)...)
			}
			if mr.Max != nil {
				query = query.Where(expr+" <= ?", append(slices.Clone(args), *mr.Max)...)
			}
		}
	}

	if hasContentTypes {
		dbTypes := make([]string, len(params.Filter.ContentTypes))
		for i, ct := range params.Filter.ContentTypes {
			dbTypes[i] = contentTypeToDBValue(ct)
		}
		cond, readArgs := contentAudience.readableSQL("c.", params.ViewerID)
		allArgs := append([]any{dbTypes}, readArgs...)
		query = query.Where(
			"EXISTS (SELECT 1 FROM content c WHERE c.id = perspectives.content_id AND c.content_type IN ? AND ("+cond+"))",
			allArgs...,
		)
	} else {
		contentCond, contentArgs := perspectiveContentSQL("perspectives", params.ViewerID)
		query = query.Where(contentCond, contentArgs...)
	}

	return query, nil
}

// listPerspectivesWithMetricSort wraps baseQuery in a derived table `FROM (?) AS p`
// so feeling bind params remain isolated inside the subquery while
// gorm-cursor-paginator operates on clean `p.metric_sort` and `p.id` columns.
func listPerspectivesWithMetricSort(
	ctx context.Context,
	db *gorm.DB,
	baseQuery *gorm.DB,
	sort domain.PerspectiveMetricSort,
	window domain.PageWindow,
	includeTotalCount bool,
) (*domain.PaginatedPerspectives, error) {
	expr, args, err := perspectiveMetricExpr("perspectives", sort.Ref)
	if err != nil {
		return nil, fmt.Errorf("failed to list perspectives: %w", err)
	}

	var totalCountInt *int
	if includeTotalCount {
		var count int64
		if err := baseQuery.Session(&gorm.Session{}).Count(&count).Error; err != nil {
			return nil, fmt.Errorf("failed to count perspectives: %w", err)
		}
		c := int(count)
		totalCountInt = &c
	}

	pagOrder := paginator.DESC
	nullVal := -1.0
	if sort.Order == domain.SortOrderAsc {
		pagOrder = paginator.ASC
		nullVal = 1e18
	}
	rules := []paginator.Rule{
		{
			Key:             "MetricSort",
			Order:           pagOrder,
			SQLRepr:         "p.metric_sort",
			NULLReplacement: nullVal,
		},
		{
			Key:     "ID",
			Order:   pagOrder,
			SQLRepr: "p.id",
		},
	}

	inner := baseQuery.Session(&gorm.Session{}).Clauses(clause.Select{
		Expression: clause.Expr{
			SQL:  "perspectives.*, (" + expr + ") AS metric_sort",
			Vars: args,
		},
	})
	innerExpr, err := subqueryExpr(inner)
	if err != nil {
		return nil, fmt.Errorf("failed to list perspectives: %w", err)
	}
	outer := db.WithContext(ctx).Table("(?) AS p", innerExpr)

	var models []PerspectiveModel
	cursor, err := listPage(outer, rules, window, &models)
	if err != nil {
		return nil, fmt.Errorf("failed to list perspectives: %w", err)
	}

	items := make([]*domain.Perspective, len(models))
	for i := range models {
		items[i] = perspectiveModelToDomain(&models[i])
	}

	return &domain.PaginatedPerspectives{
		Items:       items,
		HasNext:     cursor.HasNext,
		HasPrev:     cursor.HasPrev,
		StartCursor: cursor.StartCursor,
		EndCursor:   cursor.EndCursor,
		TotalCount:  totalCountInt,
	}, nil
}
