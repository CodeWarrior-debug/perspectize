package postgres

import (
	"context"
	"database/sql/driver"
	"encoding/base64"
	"encoding/json"
	"fmt"
	"regexp"
	"strings"
	"testing"

	"github.com/CodeWarrior-debug/perspectize/backend/internal/core/domain"
	"github.com/CodeWarrior-debug/perspectize/backend/internal/perf/querycount"
	"github.com/DATA-DOG/go-sqlmock"
	"github.com/stretchr/testify/assert"
	"github.com/stretchr/testify/require"
)

func pmFloat(v float64) *float64 { return &v }
func pmInt(v int) *int           { return &v }
func pmStr(v string) *string     { return &v }

func contentMetricsRows(extraCols ...string) *sqlmock.Rows {
	cols := []string{
		"id", "name", "url", "content_type", "added_by_user_id",
		"length", "length_units", "length_display", "response",
		"primary_category_id", "verse_start_id", "verse_end_id", "display_title",
		"custom_fields", "privacy", "import_job_id", "parent_content_id",
		"created_at", "updated_at",
		"contributors", "mine_perspective_id", "mine_privacy", "cells",
	}
	cols = append(cols, extraCols...)
	return sqlmock.NewRows(cols)
}

func addContentMetricsRow(
	rows *sqlmock.Rows,
	id int,
	contributors int,
	minePerspID *int,
	minePrivacy *string,
	cellsJSON string,
	extra ...driver.Value,
) *sqlmock.Rows {
	vals := []driver.Value{
		id, fmt.Sprintf("Item %d", id), fmt.Sprintf("https://example.com/%d", id), "youtube_video", 7,
		120, "seconds", nil, []byte(`{}`),
		nil, nil, nil, nil,
		nil, "public", nil, nil,
		contentRepoTime, contentRepoTime,
		contributors, minePerspID, minePrivacy, []byte(cellsJSON),
	}
	vals = append(vals, extra...)
	return rows.AddRow(vals...)
}

func TestPerspectiveMetricsSQL_EveryMetricAndAggregator(t *testing.T) {
	db, _ := newMockDB(t)

	allMetrics := []domain.PerspectiveMetric{
		domain.PerspectiveMetricQuality,
		domain.PerspectiveMetricAgreement,
		domain.PerspectiveMetricImportance,
		domain.PerspectiveMetricConfidence,
		domain.PerspectiveMetricOriginality,
		domain.PerspectiveMetricClarity,
		domain.PerspectiveMetricDepth,
		domain.PerspectiveMetricEntertainment,
		domain.PerspectiveMetricRigor,
		domain.PerspectiveMetricRelevance,
		domain.PerspectiveMetricBias,
		domain.PerspectiveMetricActionability,
		domain.PerspectiveMetricFeeling,
	}
	allAggs := []domain.MetricAggregator{
		domain.MetricAggregatorCount,
		domain.MetricAggregatorAvg,
		domain.MetricAggregatorMedian,
		domain.MetricAggregatorMin,
		domain.MetricAggregatorMax,
		domain.MetricAggregatorStdDev,
	}

	evilLabel := "joy'; DROP TABLE content; --"
	evilEmoji := "🔥'; SELECT 1; --"

	for _, m := range allMetrics {
		for _, agg := range allAggs {
			t.Run(fmt.Sprintf("%s/%s", m, agg), func(t *testing.T) {
				ref := domain.MetricRef{Metric: m}
				if m == domain.PerspectiveMetricFeeling {
					ref.Feeling = &domain.FeelingKey{Emoji: evilEmoji, Label: &evilLabel}
				}
				params := domain.ContentMetricsParams{
					Columns: []domain.MetricColumn{{Ref: ref, Aggregator: agg}},
				}
				plan, err := buildContentMetricsPlan(params)
				require.NoError(t, err)
				expr, err := buildContentMetricsInnerQuery(db, params, plan)
				require.NoError(t, err)

				// Zero client input strings leak as SQL identifiers.
				assert.NotContains(t, expr.SQL, "DROP TABLE")
				assert.NotContains(t, expr.SQL, "SELECT 1")

				def, ok := domain.LookupMetric(m)
				require.True(t, ok)

				switch def.Kind {
				case domain.MetricKindStandard:
					col := standardMetricColumnSQL[m]
					assert.Contains(t, expr.SQL, "v."+col+"::float8")
				case domain.MetricKindOptional:
					assert.Contains(t, expr.SQL, "jsonb_typeof(v.custom_fields -> '"+def.CustomFieldKey+"') = 'number'")
					assert.Contains(t, expr.SQL, "(v.custom_fields ->> '"+def.CustomFieldKey+"')::numeric BETWEEN 0 AND 10000")
					assert.Contains(t, expr.SQL, "ROUND((v.custom_fields ->> '"+def.CustomFieldKey+"')::numeric, 6)::float8")
				case domain.MetricKindFeeling:
					assert.Contains(t, expr.SQL, "CROSS JOIN LATERAL")
					assert.Contains(t, expr.SQL, "f->>'emoji' = ?")
					assert.Contains(t, expr.Vars, evilEmoji)
					assert.Contains(t, expr.Vars, &evilLabel)
				}

				switch agg {
				case domain.MetricAggregatorCount:
					if def.Kind == domain.MetricKindFeeling {
						assert.Contains(t, expr.SQL, "COUNT(x.i) AS n")
						assert.Contains(t, expr.SQL, "COALESCE(f0.n, 0)::float8")
					} else {
						assert.Contains(t, expr.SQL, "COUNT(")
						assert.Contains(t, expr.SQL, ")::float8 AS m0_n")
						assert.Contains(t, expr.SQL, "COALESCE(agg.m0_n, 0)::float8")
					}
					assert.NotContains(t, expr.SQL, "percentile_cont")
				case domain.MetricAggregatorAvg:
					assert.Contains(t, expr.SQL, "AVG(")
					assert.NotContains(t, expr.SQL, "percentile_cont")
				case domain.MetricAggregatorMedian:
					assert.Contains(t, expr.SQL, "percentile_cont(0.5) WITHIN GROUP (ORDER BY")
				case domain.MetricAggregatorMin:
					assert.Contains(t, expr.SQL, "MIN(")
					assert.NotContains(t, expr.SQL, "percentile_cont")
				case domain.MetricAggregatorMax:
					assert.Contains(t, expr.SQL, "MAX(")
					assert.NotContains(t, expr.SQL, "percentile_cont")
				case domain.MetricAggregatorStdDev:
					assert.Contains(t, expr.SQL, "CASE WHEN COUNT(")
					assert.Contains(t, expr.SQL, ") >= 2 THEN STDDEV_POP(")
					assert.NotContains(t, expr.SQL, "percentile_cont")
				}
			})
		}
	}
}

func TestPerspectiveMetricsSQL_FeelingDeduplicationAndMedianGate(t *testing.T) {
	db, _ := newMockDB(t)
	lblUpper := "Joy"
	lblLower := "joy"
	params := domain.ContentMetricsParams{
		Columns: []domain.MetricColumn{
			{Ref: domain.MetricRef{Metric: domain.PerspectiveMetricFeeling, Feeling: &domain.FeelingKey{Emoji: "😊", Label: &lblUpper}}, Aggregator: domain.MetricAggregatorAvg},
		},
		ColumnRanges: []domain.MetricColumnRange{
			{Column: domain.MetricColumn{Ref: domain.MetricRef{Metric: domain.PerspectiveMetricFeeling, Feeling: &domain.FeelingKey{Emoji: "😊", Label: &lblLower}}, Aggregator: domain.MetricAggregatorCount}, Min: pmFloat(2)},
		},
		Sort: &domain.ContentMetricsSort{
			Column: &domain.MetricColumn{Ref: domain.MetricRef{Metric: domain.PerspectiveMetricFeeling, Feeling: &domain.FeelingKey{Emoji: "😊", Label: &lblUpper}}, Aggregator: domain.MetricAggregatorMax},
			Order:  domain.SortOrderDesc,
		},
	}

	plan, err := buildContentMetricsPlan(params)
	require.NoError(t, err)
	assert.Len(t, plan.feelings, 1, "normalized feelings must deduplicate into one CTE")

	expr, err := buildContentMetricsInnerQuery(db, params, plan)
	require.NoError(t, err)
	assert.Contains(t, expr.SQL, "f0 AS (")
	assert.NotContains(t, expr.SQL, "f1 AS (")
	assert.NotContains(t, expr.SQL, "percentile_cont", "median_v must be omitted when MEDIAN is not requested")
}

func TestPerspectiveMetricsSQL_FeelingDistinctLabelsNotMerged(t *testing.T) {
	db, _ := newMockDB(t)
	params := domain.ContentMetricsParams{
		Columns: []domain.MetricColumn{
			{Ref: domain.MetricRef{Metric: domain.PerspectiveMetricFeeling, Feeling: &domain.FeelingKey{Emoji: "😊", Label: nil}}, Aggregator: domain.MetricAggregatorAvg},
			{Ref: domain.MetricRef{Metric: domain.PerspectiveMetricFeeling, Feeling: &domain.FeelingKey{Emoji: "😊", Label: pmStr("")}}, Aggregator: domain.MetricAggregatorAvg},
			{Ref: domain.MetricRef{Metric: domain.PerspectiveMetricFeeling, Feeling: &domain.FeelingKey{Emoji: "😊", Label: pmStr("Joy")}}, Aggregator: domain.MetricAggregatorAvg},
			{Ref: domain.MetricRef{Metric: domain.PerspectiveMetricFeeling, Feeling: &domain.FeelingKey{Emoji: "😊", Label: pmStr(" joy ")}}, Aggregator: domain.MetricAggregatorAvg},
		},
	}

	plan, err := buildContentMetricsPlan(params)
	require.NoError(t, err)
	assert.Len(t, plan.feelings, 4, "nil, empty, exact, and whitespace-padded labels must stay distinct CTEs")

	expr, err := buildContentMetricsInnerQuery(db, params, plan)
	require.NoError(t, err)
	assert.Contains(t, expr.SQL, "f0 AS (")
	assert.Contains(t, expr.SQL, "f1 AS (")
	assert.Contains(t, expr.SQL, "f2 AS (")
	assert.Contains(t, expr.SQL, "f3 AS (")
}

func TestPerspectiveMetricsSQL_SortRulesAndOneSidedRanges(t *testing.T) {
	t.Run("ADDED_BY rewrites content. to m. and non-computed fields set m. prefix", func(t *testing.T) {
		cases := []struct {
			field   domain.ContentSortBy
			order   domain.SortOrder
			wantSQL string
		}{
			{domain.ContentSortByAddedBy, domain.SortOrderAsc, "m.added_by_user_id"},
			{domain.ContentSortByCreatedAt, domain.SortOrderDesc, "m.created_at"},
			{domain.ContentSortByUpdatedAt, domain.SortOrderAsc, "m.updated_at"},
			{domain.ContentSortByName, domain.SortOrderAsc, "m.name"},
			{domain.ContentSortByLength, domain.SortOrderDesc, "m.length"},
		}
		for _, tc := range cases {
			rules := contentMetricsSortRules(&domain.ContentMetricsSort{
				ContentField: &tc.field,
				Order:        tc.order,
			})
			require.Len(t, rules, 2)
			assert.Contains(t, rules[0].SQLRepr, tc.wantSQL)
			assert.NotContains(t, rules[0].SQLRepr, "content.")
			assert.Equal(t, "m.id", rules[1].SQLRepr)
		}
	})

	t.Run("one-sided ColumnRanges emit only the set bound and never BETWEEN", func(t *testing.T) {
		db, mock := newMockDB(t)
		mock.ExpectQuery(`WHERE m\.contributors >= \$3 AND m\.r0_val >= \$4 AND m\.r1_val <= \$5`).
			WithArgs("public", "public", 3, 5000.0, 9000.0, 11).
			WillReturnRows(contentMetricsRows("r0_val", "r1_val"))

		_, err := NewGormPerspectiveMetricsRepository(db).ContentMetrics(context.Background(), domain.ContentMetricsParams{
			Columns: []domain.MetricColumn{
				{Ref: domain.MetricRef{Metric: domain.PerspectiveMetricQuality}, Aggregator: domain.MetricAggregatorAvg},
			},
			MinContributors: 3,
			ColumnRanges: []domain.MetricColumnRange{
				{Column: domain.MetricColumn{Ref: domain.MetricRef{Metric: domain.PerspectiveMetricQuality}, Aggregator: domain.MetricAggregatorAvg}, Min: pmFloat(5000)},
				{Column: domain.MetricColumn{Ref: domain.MetricRef{Metric: domain.PerspectiveMetricAgreement}, Aggregator: domain.MetricAggregatorMax}, Max: pmFloat(9000)},
			},
		})
		require.NoError(t, err)
		assertAllExpectationsMet(t, mock)
	})
}

func TestQueryCount_ContentMetrics_OneStatementFor1And12Columns(t *testing.T) {
	ctx := context.Background()

	t.Run("1 column", func(t *testing.T) {
		db, mock := newMockDB(t)
		mock.ExpectQuery(`WITH vc AS .* jsonb_build_array\(.*\) AS cells`).
			WillReturnRows(addContentMetricsRow(contentMetricsRows(), 10, 4, nil, nil, `[{"v":8200,"n":4,"mine":null}]`))

		c := querycount.Attach(t, db)
		page, err := NewGormPerspectiveMetricsRepository(db).ContentMetrics(ctx, domain.ContentMetricsParams{
			Columns:        []domain.MetricColumn{{Ref: domain.MetricRef{Metric: domain.PerspectiveMetricQuality}, Aggregator: domain.MetricAggregatorAvg}},
			LowSampleBelow: 3,
		})
		require.NoError(t, err)
		c.AssertExactly(t, 1)
		require.Len(t, page.Items, 1)
		assert.Equal(t, 4, page.Items[0].Contributors)
		require.Len(t, page.Items[0].Cells, 1)
		require.NotNil(t, page.Items[0].Cells[0].Value)
		assert.Equal(t, 8200.0, *page.Items[0].Cells[0].Value)
		assert.Equal(t, 4, page.Items[0].Cells[0].N)
		assert.False(t, page.Items[0].Cells[0].LowSample)
		assert.Equal(t, domain.ContentMetricsScopeEveryone, page.Scope)
		assertAllExpectationsMet(t, mock)
	})

	t.Run("12 columns including 4 distinct feelings", func(t *testing.T) {
		db, mock := newMockDB(t)
		cols := []domain.MetricColumn{
			{Ref: domain.MetricRef{Metric: domain.PerspectiveMetricQuality}, Aggregator: domain.MetricAggregatorAvg},
			{Ref: domain.MetricRef{Metric: domain.PerspectiveMetricAgreement}, Aggregator: domain.MetricAggregatorAvg},
			{Ref: domain.MetricRef{Metric: domain.PerspectiveMetricImportance}, Aggregator: domain.MetricAggregatorAvg},
			{Ref: domain.MetricRef{Metric: domain.PerspectiveMetricConfidence}, Aggregator: domain.MetricAggregatorAvg},
			{Ref: domain.MetricRef{Metric: domain.PerspectiveMetricOriginality}, Aggregator: domain.MetricAggregatorAvg},
			{Ref: domain.MetricRef{Metric: domain.PerspectiveMetricClarity}, Aggregator: domain.MetricAggregatorAvg},
			{Ref: domain.MetricRef{Metric: domain.PerspectiveMetricDepth}, Aggregator: domain.MetricAggregatorAvg},
			{Ref: domain.MetricRef{Metric: domain.PerspectiveMetricRigor}, Aggregator: domain.MetricAggregatorAvg},
			{Ref: domain.MetricRef{Metric: domain.PerspectiveMetricFeeling, Feeling: &domain.FeelingKey{Emoji: "😊"}}, Aggregator: domain.MetricAggregatorCount},
			{Ref: domain.MetricRef{Metric: domain.PerspectiveMetricFeeling, Feeling: &domain.FeelingKey{Emoji: "🔥"}}, Aggregator: domain.MetricAggregatorAvg},
			{Ref: domain.MetricRef{Metric: domain.PerspectiveMetricFeeling, Feeling: &domain.FeelingKey{Emoji: "🤔"}}, Aggregator: domain.MetricAggregatorMin},
			{Ref: domain.MetricRef{Metric: domain.PerspectiveMetricFeeling, Feeling: &domain.FeelingKey{Emoji: "😮"}}, Aggregator: domain.MetricAggregatorMax},
		}
		cells := `[` +
			`{"v":8000,"n":2,"mine":null},{"v":7000,"n":2,"mine":null},{"v":6000,"n":2,"mine":null},{"v":5000,"n":2,"mine":null},` +
			`{"v":4000,"n":1,"mine":null},{"v":3000,"n":1,"mine":null},{"v":2000,"n":1,"mine":null},{"v":1000,"n":1,"mine":null},` +
			`{"v":2,"n":2,"mine":null},{"v":8500,"n":2,"mine":null},{"v":3000,"n":1,"mine":null},{"v":9000,"n":1,"mine":null}` +
			`]`
		mock.ExpectQuery(`f3 AS \(.*SELECT vc\.\*`).
			WillReturnRows(addContentMetricsRow(contentMetricsRows(), 10, 2, nil, nil, cells))

		c := querycount.Attach(t, db)
		page, err := NewGormPerspectiveMetricsRepository(db).ContentMetrics(ctx, domain.ContentMetricsParams{
			Columns:        cols,
			LowSampleBelow: 3,
		})
		require.NoError(t, err)
		c.AssertExactly(t, 1)
		require.Len(t, page.Items, 1)
		require.Len(t, page.Items[0].Cells, 12)
		assert.True(t, page.Items[0].Cells[0].LowSample)
		assertAllExpectationsMet(t, mock)
	})
}

func TestQueryCount_ContentMetrics_GatherAllSameStatement(t *testing.T) {
	ctx := context.Background()
	db, mock := newMockDB(t)

	cols := []domain.MetricColumn{
		{Ref: domain.MetricRef{Metric: domain.PerspectiveMetricQuality}, Aggregator: domain.MetricAggregatorAvg},
		{Ref: domain.MetricRef{Metric: domain.PerspectiveMetricAgreement}, Aggregator: domain.MetricAggregatorAvg},
		{Ref: domain.MetricRef{Metric: domain.PerspectiveMetricImportance}, Aggregator: domain.MetricAggregatorAvg},
		{Ref: domain.MetricRef{Metric: domain.PerspectiveMetricConfidence}, Aggregator: domain.MetricAggregatorAvg},
		{Ref: domain.MetricRef{Metric: domain.PerspectiveMetricOriginality}, Aggregator: domain.MetricAggregatorAvg},
		{Ref: domain.MetricRef{Metric: domain.PerspectiveMetricClarity}, Aggregator: domain.MetricAggregatorAvg},
		{Ref: domain.MetricRef{Metric: domain.PerspectiveMetricFeeling, Feeling: &domain.FeelingKey{Emoji: "😊"}}, Aggregator: domain.MetricAggregatorAvg},
		{Ref: domain.MetricRef{Metric: domain.PerspectiveMetricFeeling, Feeling: &domain.FeelingKey{Emoji: "🔥"}}, Aggregator: domain.MetricAggregatorMax},
	}
	oneAll := `{"v":8000,"n":4,"mine":9000,"all":{"count":4,"avg":8000,"median":8100,"min":6000,"max":9500,"stddev":1200}}`
	cells := "[" + strings.Join([]string{oneAll, oneAll, oneAll, oneAll, oneAll, oneAll, oneAll, oneAll}, ",") + "]"

	rows := addContentMetricsRow(contentMetricsRows(), 10, 4, pmInt(77), pmStr("public"), cells)
	mock.ExpectQuery(`percentile_cont\(0\.5\).*jsonb_build_object\('v'.*'all'`).
		WillReturnRows(rows)

	c := querycount.Attach(t, db)
	page, err := NewGormPerspectiveMetricsRepository(db).ContentMetrics(ctx, domain.ContentMetricsParams{
		Columns:        cols,
		GatherAll:      true,
		ViewerID:       pmInt(5),
		LowSampleBelow: 3,
	})
	require.NoError(t, err)
	c.AssertExactly(t, 1)
	require.Len(t, page.Items, 1)
	require.NotNil(t, page.Items[0].Cells[0].All)
	assert.Equal(t, 4, page.Items[0].Cells[0].All.Count)
	require.NotNil(t, page.Items[0].Cells[0].All.Median)
	assert.Equal(t, 8100.0, *page.Items[0].Cells[0].All.Median)
	require.NotNil(t, page.Items[0].MinePerspectiveID)
	assert.Equal(t, 77, *page.Items[0].MinePerspectiveID)
	require.NotNil(t, page.Items[0].MinePrivacy)
	assert.Equal(t, domain.PrivacyPublic, *page.Items[0].MinePrivacy)
	assertAllExpectationsMet(t, mock)
}

func TestQueryCount_ContentMetrics_TotalCountFolded(t *testing.T) {
	ctx := context.Background()
	db, mock := newMockDB(t)

	rows := addContentMetricsRow(contentMetricsRows("total_count"), 10, 3, nil, nil, `[{"v":7500,"n":3,"mine":null}]`, int64(42))
	mock.ExpectQuery(`SELECT m\.\*, \(SELECT COUNT\(\*\) FROM \(WITH vc AS`).
		WillReturnRows(rows)

	search := "matrix"
	c := querycount.Attach(t, db)
	page, err := NewGormPerspectiveMetricsRepository(db).ContentMetrics(ctx, domain.ContentMetricsParams{
		Columns:           []domain.MetricColumn{{Ref: domain.MetricRef{Metric: domain.PerspectiveMetricQuality}, Aggregator: domain.MetricAggregatorAvg}},
		Filter:            &domain.ContentFilter{Search: &search},
		IncludeTotalCount: true,
		First:             pmInt(10),
	})
	require.NoError(t, err)
	c.AssertExactly(t, 1)
	require.NotNil(t, page.TotalCount)
	assert.Equal(t, 42, *page.TotalCount)
	assertAllExpectationsMet(t, mock)
}

func TestQueryCount_ContentMetrics_ScopeMine(t *testing.T) {
	ctx := context.Background()
	db, mock := newMockDB(t)

	// Scope MINE must omit the separate `mine AS (` CTE and LEFT JOIN votes mine directly.
	rows := addContentMetricsRow(contentMetricsRows(), 10, 1, pmInt(99), pmStr("private"), `[{"v":9000,"n":1,"mine":9000}]`)
	mock.ExpectQuery(`WHERE p\.user_id = \$3 .* LEFT JOIN votes mine ON mine\.content_id = vc\.id`).
		WillReturnRows(rows)

	c := querycount.Attach(t, db)
	page, err := NewGormPerspectiveMetricsRepository(db).ContentMetrics(ctx, domain.ContentMetricsParams{
		Columns:  []domain.MetricColumn{{Ref: domain.MetricRef{Metric: domain.PerspectiveMetricQuality}, Aggregator: domain.MetricAggregatorAvg}},
		Scope:    domain.ContentMetricsScopeMine,
		ViewerID: pmInt(7),
	})
	require.NoError(t, err)
	c.AssertExactly(t, 1)
	assert.Equal(t, domain.ContentMetricsScopeMine, page.Scope)
	require.Len(t, page.Items, 1)
	require.NotNil(t, page.Items[0].MinePerspectiveID)
	assert.Equal(t, 99, *page.Items[0].MinePerspectiveID)
	require.NotNil(t, page.Items[0].MinePrivacy)
	assert.Equal(t, domain.PrivacyPrivate, *page.Items[0].MinePrivacy)
	require.NotNil(t, page.Items[0].Cells[0].Mine)
	assert.Equal(t, 9000.0, *page.Items[0].Cells[0].Mine)
	assertAllExpectationsMet(t, mock)
}

func TestContentMetrics_CursorEncodingAndPageTwo(t *testing.T) {
	ctx := context.Background()

	t.Run("Sort.Column produces EndCursor and page 2 binds SortValue and ID", func(t *testing.T) {
		db, mock := newMockDB(t)
		repo := NewGormPerspectiveMetricsRepository(db)

		rows1 := contentMetricsRows("sort_value")
		addContentMetricsRow(rows1, 20, 2, nil, nil, `[{"v":8500,"n":2,"mine":null}]`, 8500.0)
		addContentMetricsRow(rows1, 19, 2, nil, nil, `[{"v":7000,"n":2,"mine":null}]`, 7000.0)
		mock.ExpectQuery(`AS sort_value FROM vc .* ORDER BY COALESCE\(m\.sort_value, '-1'\) DESC, m\.id DESC LIMIT \$3`).
			WillReturnRows(rows1)

		params := domain.ContentMetricsParams{
			Columns: []domain.MetricColumn{{Ref: domain.MetricRef{Metric: domain.PerspectiveMetricQuality}, Aggregator: domain.MetricAggregatorAvg}},
			Sort: &domain.ContentMetricsSort{
				Column: &domain.MetricColumn{Ref: domain.MetricRef{Metric: domain.PerspectiveMetricQuality}, Aggregator: domain.MetricAggregatorAvg},
				Order:  domain.SortOrderDesc,
			},
			First: pmInt(1),
		}
		page1, err := repo.ContentMetrics(ctx, params)
		require.NoError(t, err)
		require.True(t, page1.HasNext)
		require.NotNil(t, page1.EndCursor)

		raw, err := base64.StdEncoding.DecodeString(*page1.EndCursor)
		require.NoError(t, err)
		var elems []json.RawMessage
		require.NoError(t, json.Unmarshal(raw, &elems))
		require.Len(t, elems, 2)
		assert.JSONEq(t, `8500`, string(elems[0]))
		assert.JSONEq(t, `20`, string(elems[1]))

		params.After = page1.EndCursor
		mock.ExpectQuery(`\(COALESCE\(m\.sort_value, '-1'\), m\.id\) < \(\$3,\$4\)`).
			WithArgs("public", "public", derefArg{8500.0}, derefArg{int64(20)}, 2).
			WillReturnRows(contentMetricsRows("sort_value"))

		_, err = repo.ContentMetrics(ctx, params)
		require.NoError(t, err)
		assertAllExpectationsMet(t, mock)
	})

	t.Run("Sort.Column NULL sorts last and encodes null in cursor", func(t *testing.T) {
		db, mock := newMockDB(t)
		repo := NewGormPerspectiveMetricsRepository(db)

		rows1 := contentMetricsRows("sort_value")
		addContentMetricsRow(rows1, 30, 1, nil, nil, `[{"v":null,"n":0,"mine":null}]`, nil)
		addContentMetricsRow(rows1, 29, 1, nil, nil, `[{"v":null,"n":0,"mine":null}]`, nil)
		mock.ExpectQuery(`ORDER BY COALESCE\(m\.sort_value, '1e\+18'\) ASC, m\.id ASC`).
			WillReturnRows(rows1)

		params := domain.ContentMetricsParams{
			Columns: []domain.MetricColumn{{Ref: domain.MetricRef{Metric: domain.PerspectiveMetricQuality}, Aggregator: domain.MetricAggregatorAvg}},
			Sort: &domain.ContentMetricsSort{
				Column: &domain.MetricColumn{Ref: domain.MetricRef{Metric: domain.PerspectiveMetricQuality}, Aggregator: domain.MetricAggregatorAvg},
				Order:  domain.SortOrderAsc,
			},
			First: pmInt(1),
		}
		page1, err := repo.ContentMetrics(ctx, params)
		require.NoError(t, err)
		require.NotNil(t, page1.EndCursor)

		params.After = page1.EndCursor
		mock.ExpectQuery(`\(COALESCE\(m\.sort_value, '1e\+18'\), m\.id\) > \(\$3,\$4\)`).
			WithArgs("public", "public", derefArg{1e18}, derefArg{int64(30)}, 2).
			WillReturnRows(contentMetricsRows("sort_value"))

		_, err = repo.ContentMetrics(ctx, params)
		require.NoError(t, err)
		assertAllExpectationsMet(t, mock)
	})

	t.Run("Sort.ContentField ADDED_BY produces EndCursor and uses m.added_by_user_id", func(t *testing.T) {
		db, mock := newMockDB(t)
		repo := NewGormPerspectiveMetricsRepository(db)

		addedBy := domain.ContentSortByAddedBy
		rows1 := contentMetricsRows("added_by")
		addContentMetricsRow(rows1, 50, 2, nil, nil, `[{"v":8000,"n":2,"mine":null}]`, "alice")
		addContentMetricsRow(rows1, 51, 2, nil, nil, `[{"v":7000,"n":2,"mine":null}]`, "bob")
		mock.ExpectQuery(`SELECT m\.\*, \(LOWER\(\(SELECT u\.username FROM users u WHERE u\.id = m\.added_by_user_id\)\)\) AS added_by FROM`).
			WillReturnRows(rows1)

		params := domain.ContentMetricsParams{
			Columns: []domain.MetricColumn{{Ref: domain.MetricRef{Metric: domain.PerspectiveMetricQuality}, Aggregator: domain.MetricAggregatorAvg}},
			Sort: &domain.ContentMetricsSort{
				ContentField: &addedBy,
				Order:        domain.SortOrderAsc,
			},
			First: pmInt(1),
		}
		page1, err := repo.ContentMetrics(ctx, params)
		require.NoError(t, err)
		require.True(t, page1.HasNext)
		require.NotNil(t, page1.EndCursor)

		params.After = page1.EndCursor
		mock.ExpectQuery(`\(COALESCE\(LOWER\(\(SELECT u\.username FROM users u WHERE u\.id = m\.added_by_user_id\)\), ''\), m\.id\) > \(\$3,\$4\)`).
			WithArgs("public", "public", derefArg{"alice"}, derefArg{int64(50)}, 2).
			WillReturnRows(contentMetricsRows("added_by"))

		_, err = repo.ContentMetrics(ctx, params)
		require.NoError(t, err)
		assertAllExpectationsMet(t, mock)
	})

	t.Run("invalid params fail before hitting DB", func(t *testing.T) {
		db, mock := newMockDB(t)
		c := querycount.Attach(t, db)
		_, err := NewGormPerspectiveMetricsRepository(db).ContentMetrics(ctx, domain.ContentMetricsParams{})
		require.ErrorIs(t, err, domain.ErrInvalidInput)
		c.AssertExactly(t, 0)
		assertAllExpectationsMet(t, mock)
	})
}

func perspectiveRowsWithMetricSort() *sqlmock.Rows {
	return sqlmock.NewRows([]string{
		"id", "user_id", "content_id", "like", "quality", "agreement", "importance",
		"confidence", "privacy", "parts", "category", "labels", "description",
		"categorized_ratings", "primary_perspective_id",
		"related_perspective_ids", "custom_fields", "review", "created_at", "updated_at",
		"metric_sort",
	})
}

func TestPerspectiveList_MetricFiltersAndSort(t *testing.T) {
	ctx := context.Background()

	t.Run("Scope MINE and PUBLIC, ContentTypes replaces perspectiveContentSQL, Search trimmed", func(t *testing.T) {
		db, mock := newMockDB(t)
		scopeMine := domain.PerspectiveScopeMine
		search := "  great insight  "
		viewer := 14

		mock.ExpectQuery(`perspectives\.user_id = \$1 AND \(\(perspectives\.description ILIKE \$2 OR perspectives\.review ILIKE \$3 OR EXISTS \(SELECT 1 FROM content cs WHERE cs\.id = perspectives\.content_id AND cs\.name ILIKE \$4\)\)\) AND \(EXISTS \(SELECT 1 FROM content c WHERE c\.id = perspectives\.content_id AND c\.content_type IN \(\$5,\$6\) AND \(c\.privacy = \$7 OR c\.added_by_user_id = \$8\)\)\)`).
			WithArgs(14, "%great insight%", "%great insight%", "%great insight%", "movie", "book", "public", 14, 11).
			WillReturnRows(perspectiveRows())

		_, err := NewGormPerspectiveRepository(db).List(ctx, domain.PerspectiveListParams{
			ViewerID: &viewer,
			Filter: &domain.PerspectiveFilter{
				Scope:        &scopeMine,
				ContentTypes: []domain.ContentType{domain.ContentTypeMovie, domain.ContentTypeBook},
				Search:       &search,
			},
		})
		require.NoError(t, err)
		assertAllExpectationsMet(t, mock)
	})

	t.Run("Scope PUBLIC and MetricRanges one-sided bounds across standard, optional, feeling", func(t *testing.T) {
		db, mock := newMockDB(t)
		scopePublic := domain.PerspectiveScopePublic
		label := "Awe"

		expectedPatterns := []string{
			`perspectives\.privacy = \$1`,
			`perspectives\.quality::float8 >= \$2`,
			`jsonb_typeof\(perspectives\.custom_fields -> 'clarity'\) = 'number'`,
			`\(perspectives\.custom_fields ->> 'clarity'\)::numeric BETWEEN 0 AND 10000`,
			`<= \$3`,
			`unnest\(perspectives\.feelings\)`,
			`>= \$7`,
			`<= \$11`,
		}

		mock.ExpectQuery(strings.Join(expectedPatterns, `.*`)).
			WillReturnRows(perspectiveRows())

		_, err := NewGormPerspectiveRepository(db).List(ctx, domain.PerspectiveListParams{
			Filter: &domain.PerspectiveFilter{
				Scope: &scopePublic,
				MetricRanges: []domain.MetricRange{
					{Ref: domain.MetricRef{Metric: domain.PerspectiveMetricQuality}, Min: pmFloat(7000)},
					{Ref: domain.MetricRef{Metric: domain.PerspectiveMetricClarity}, Max: pmFloat(9500)},
					{Ref: domain.MetricRef{Metric: domain.PerspectiveMetricFeeling, Feeling: &domain.FeelingKey{Emoji: "😮", Label: &label}}, Min: pmFloat(4000), Max: pmFloat(8000)},
				},
			},
		})
		require.NoError(t, err)
		assertAllExpectationsMet(t, mock)
	})

	t.Run("MetricSort uses derived table FROM (?) AS p, encodes EndCursor, and pages forward", func(t *testing.T) {
		db, mock := newMockDB(t)
		repo := NewGormPerspectiveRepository(db)

		rows1 := perspectiveRowsWithMetricSort()
		for _, pair := range []struct {
			id  int
			val float64
		}{{101, 8800.0}, {102, 7200.0}} {
			rows1.AddRow(
				pair.id, 2, 11, nil, 8800, nil, nil,
				nil, "public", nil, nil, nil, nil,
				nil, nil, nil, nil, nil, perspRepoTime, perspRepoTime,
				pair.val,
			)
		}

		mock.ExpectQuery(regexp.QuoteMeta(`SELECT * FROM (SELECT perspectives.*, (`) + `.*` + regexp.QuoteMeta(`) AS metric_sort FROM "perspectives"`) + `.*` + regexp.QuoteMeta(`) AS p ORDER BY COALESCE(p.metric_sort, '-1') DESC, p.id DESC LIMIT`)).
			WillReturnRows(rows1)

		params := domain.PerspectiveListParams{
			First: pmInt(1),
			MetricSort: &domain.PerspectiveMetricSort{
				Ref:   domain.MetricRef{Metric: domain.PerspectiveMetricFeeling, Feeling: &domain.FeelingKey{Emoji: "🔥"}},
				Order: domain.SortOrderDesc,
			},
		}
		page1, err := repo.List(ctx, params)
		require.NoError(t, err)
		require.True(t, page1.HasNext)
		require.NotNil(t, page1.EndCursor)

		params.After = page1.EndCursor
		mock.ExpectQuery(`\(COALESCE\(p\.metric_sort, '-1'\), p\.id\) < \(\$5,\$6\)`).
			WithArgs("🔥", nil, nil, "public", derefArg{8800.0}, derefArg{int64(101)}, 2).
			WillReturnRows(perspectiveRowsWithMetricSort())

		_, err = repo.List(ctx, params)
		require.NoError(t, err)
		assertAllExpectationsMet(t, mock)
	})
}

func TestQueryCount_PerspectiveList_MetricSortAndRanges(t *testing.T) {
	db, mock := newMockDB(t)
	scopePublic := domain.PerspectiveScopePublic

	mock.ExpectQuery(`FROM \(SELECT perspectives\.\*, .* AS metric_sort FROM "perspectives"`).
		WillReturnRows(perspectiveRowsWithMetricSort().AddRow(
			1, 2, 11, nil, 9000, nil, nil,
			nil, "public", nil, nil, nil, nil,
			nil, nil, nil, nil, nil, perspRepoTime, perspRepoTime,
			9000.0,
		))

	c := querycount.Attach(t, db)
	got, err := NewGormPerspectiveRepository(db).List(context.Background(), domain.PerspectiveListParams{
		First: pmInt(10),
		Filter: &domain.PerspectiveFilter{
			Scope:        &scopePublic,
			ContentTypes: []domain.ContentType{domain.ContentTypeYouTubeVideo},
			MetricRanges: []domain.MetricRange{
				{Ref: domain.MetricRef{Metric: domain.PerspectiveMetricQuality}, Min: pmFloat(5000)},
			},
		},
		MetricSort: &domain.PerspectiveMetricSort{
			Ref:   domain.MetricRef{Metric: domain.PerspectiveMetricDepth},
			Order: domain.SortOrderAsc,
		},
	})
	require.NoError(t, err)
	c.AssertExactly(t, 1)
	require.Len(t, got.Items, 1)
	assertAllExpectationsMet(t, mock)
}
