package domain_test

import (
	"encoding/json"
	"math"
	"testing"

	"github.com/CodeWarrior-debug/perspectize/backend/internal/core/domain"
	"github.com/stretchr/testify/assert"
	"github.com/stretchr/testify/require"
)

func pmF64(v float64) *float64 { return &v }
func pmStr(s string) *string   { return &s }
func pmInt(i int) *int         { return &i }

func TestMetricRegistry_CompletenessAndKeys(t *testing.T) {
	expectedStandard := []domain.PerspectiveMetric{
		domain.PerspectiveMetricQuality,
		domain.PerspectiveMetricAgreement,
		domain.PerspectiveMetricImportance,
		domain.PerspectiveMetricConfidence,
	}
	expectedOptional := map[domain.PerspectiveMetric]string{
		domain.PerspectiveMetricOriginality:   "originality",
		domain.PerspectiveMetricClarity:       "clarity",
		domain.PerspectiveMetricDepth:         "depth",
		domain.PerspectiveMetricEntertainment: "entertainment",
		domain.PerspectiveMetricRigor:         "rigor",
		domain.PerspectiveMetricRelevance:     "relevance",
		domain.PerspectiveMetricBias:          "bias",
		domain.PerspectiveMetricActionability: "actionability",
	}
	expectedAggs := []domain.MetricAggregator{
		domain.MetricAggregatorCount,
		domain.MetricAggregatorAvg,
		domain.MetricAggregatorMedian,
		domain.MetricAggregatorMin,
		domain.MetricAggregatorMax,
		domain.MetricAggregatorStdDev,
	}

	assert.Len(t, domain.MetricRegistry, 13)

	for _, m := range expectedStandard {
		def, ok := domain.LookupMetric(m)
		require.True(t, ok, "missing standard metric %s", m)
		assert.Equal(t, domain.MetricKindStandard, def.Kind)
		assert.Empty(t, def.CustomFieldKey)
		assert.Equal(t, expectedAggs, def.AllowedAggregators)
	}

	for m, key := range expectedOptional {
		def, ok := domain.LookupMetric(m)
		require.True(t, ok, "missing optional metric %s", m)
		assert.Equal(t, domain.MetricKindOptional, def.Kind)
		assert.Equal(t, key, def.CustomFieldKey)
		assert.Equal(t, expectedAggs, def.AllowedAggregators)
	}

	def, ok := domain.LookupMetric(domain.PerspectiveMetricFeeling)
	require.True(t, ok)
	assert.Equal(t, domain.MetricKindFeeling, def.Kind)
	assert.Empty(t, def.CustomFieldKey)
	assert.Equal(t, expectedAggs, def.AllowedAggregators)

	_, ok = domain.LookupMetric(domain.PerspectiveMetric("UNKNOWN"))
	assert.False(t, ok)

	for _, a := range expectedAggs {
		assert.True(t, domain.IsValidAggregator(a))
	}
	assert.False(t, domain.IsValidAggregator(domain.MetricAggregator("SUM")))
	assert.False(t, domain.IsValidAggregator(domain.MetricAggregator("")))
}

func TestMetricConstants(t *testing.T) {
	assert.Equal(t, 3, domain.LowSampleThreshold)
	assert.Equal(t, 12, domain.MaxMetricColumns)
	assert.Equal(t, 4, domain.MaxMetricFeelings)
	assert.Equal(t, 8, domain.MaxGatherAllColumns)
	assert.Equal(t, 2, domain.MaxGatherAllFeelings)
	assert.Equal(t, 100, domain.MaxContentMetricsLimit)
	assert.Equal(t, 25, domain.DefaultContentMetricsLimit)
}

func TestFeelingKey_NormalizedKey(t *testing.T) {
	kNil := domain.FeelingKey{Emoji: "🔥", Label: nil}
	kEmpty := domain.FeelingKey{Emoji: "🔥", Label: pmStr("")}
	kSpaces := domain.FeelingKey{Emoji: "🔥", Label: pmStr("   ")}
	assert.Equal(t, "🔥\x00*", kNil.NormalizedKey())
	assert.Equal(t, "🔥\x00=", kEmpty.NormalizedKey())
	assert.NotEqual(t, kNil.NormalizedKey(), kEmpty.NormalizedKey())
	assert.NotEqual(t, kNil.NormalizedKey(), kSpaces.NormalizedKey())
	assert.NotEqual(t, kEmpty.NormalizedKey(), kSpaces.NormalizedKey())

	kUpper := domain.FeelingKey{Emoji: "🔥", Label: pmStr("Joy")}
	kLower := domain.FeelingKey{Emoji: "🔥", Label: pmStr("joy")}
	kSpaced := domain.FeelingKey{Emoji: "🔥", Label: pmStr(" joy ")}
	assert.Equal(t, "🔥\x00=joy", kUpper.NormalizedKey())
	assert.Equal(t, kUpper.NormalizedKey(), kLower.NormalizedKey())
	assert.NotEqual(t, kUpper.NormalizedKey(), kSpaced.NormalizedKey())

	kOtherEmoji := domain.FeelingKey{Emoji: "🥰", Label: pmStr("joy")}
	assert.NotEqual(t, kLower.NormalizedKey(), kOtherEmoji.NormalizedKey())
}

func TestMetricRef_Validate(t *testing.T) {
	tests := []struct {
		name    string
		ref     domain.MetricRef
		wantErr bool
	}{
		{"standard quality", domain.MetricRef{Metric: domain.PerspectiveMetricQuality}, false},
		{"optional clarity", domain.MetricRef{Metric: domain.PerspectiveMetricClarity}, false},
		{"feeling with emoji only", domain.MetricRef{Metric: domain.PerspectiveMetricFeeling, Feeling: &domain.FeelingKey{Emoji: "🔥"}}, false},
		{"feeling with emoji and label", domain.MetricRef{Metric: domain.PerspectiveMetricFeeling, Feeling: &domain.FeelingKey{Emoji: "🔥", Label: pmStr("hype")}}, false},
		{"unknown metric", domain.MetricRef{Metric: domain.PerspectiveMetric("BOGUS")}, true},
		{"standard with feeling rejected", domain.MetricRef{Metric: domain.PerspectiveMetricQuality, Feeling: &domain.FeelingKey{Emoji: "🔥"}}, true},
		{"optional with feeling rejected", domain.MetricRef{Metric: domain.PerspectiveMetricClarity, Feeling: &domain.FeelingKey{Emoji: "🔥"}}, true},
		{"feeling missing FeelingKey", domain.MetricRef{Metric: domain.PerspectiveMetricFeeling}, true},
		{"feeling empty emoji", domain.MetricRef{Metric: domain.PerspectiveMetricFeeling, Feeling: &domain.FeelingKey{Emoji: ""}}, true},
		{"feeling whitespace emoji", domain.MetricRef{Metric: domain.PerspectiveMetricFeeling, Feeling: &domain.FeelingKey{Emoji: "  \t "}}, true},
	}
	for _, tc := range tests {
		t.Run(tc.name, func(t *testing.T) {
			err := tc.ref.Validate()
			if tc.wantErr {
				require.Error(t, err)
				assert.ErrorIs(t, err, domain.ErrInvalidInput)
			} else {
				require.NoError(t, err)
			}
		})
	}
}

func TestMetricColumn_Validate(t *testing.T) {
	valid := domain.MetricColumn{
		Ref:        domain.MetricRef{Metric: domain.PerspectiveMetricQuality},
		Aggregator: domain.MetricAggregatorMedian,
	}
	require.NoError(t, valid.Validate())

	badAgg := domain.MetricColumn{
		Ref:        domain.MetricRef{Metric: domain.PerspectiveMetricQuality},
		Aggregator: domain.MetricAggregator("SUM"),
	}
	require.ErrorIs(t, badAgg.Validate(), domain.ErrInvalidInput)

	badRef := domain.MetricColumn{
		Ref:        domain.MetricRef{Metric: domain.PerspectiveMetricFeeling},
		Aggregator: domain.MetricAggregatorAvg,
	}
	require.ErrorIs(t, badRef.Validate(), domain.ErrInvalidInput)
}

func TestMetricColumnRange_Validate(t *testing.T) {
	avgCol := domain.MetricColumn{Ref: domain.MetricRef{Metric: domain.PerspectiveMetricQuality}, Aggregator: domain.MetricAggregatorAvg}
	countCol := domain.MetricColumn{Ref: domain.MetricRef{Metric: domain.PerspectiveMetricQuality}, Aggregator: domain.MetricAggregatorCount}

	tests := []struct {
		name    string
		r       domain.MetricColumnRange
		wantErr bool
	}{
		{"both nil no-op", domain.MetricColumnRange{Column: avgCol}, false},
		{"rating bounds inclusive", domain.MetricColumnRange{Column: avgCol, Min: pmF64(0), Max: pmF64(10000)}, false},
		{"rating min equal max", domain.MetricColumnRange{Column: avgCol, Min: pmF64(5000), Max: pmF64(5000)}, false},
		{"rating min > max", domain.MetricColumnRange{Column: avgCol, Min: pmF64(6000), Max: pmF64(5000)}, true},
		{"rating min negative", domain.MetricColumnRange{Column: avgCol, Min: pmF64(-0.1)}, true},
		{"rating max above 10000", domain.MetricColumnRange{Column: avgCol, Max: pmF64(10000.1)}, true},
		{"rating NaN", domain.MetricColumnRange{Column: avgCol, Min: pmF64(math.NaN())}, true},
		{"rating +Inf", domain.MetricColumnRange{Column: avgCol, Max: pmF64(math.Inf(1))}, true},
		{"count uncapped above 10000", domain.MetricColumnRange{Column: countCol, Min: pmF64(0), Max: pmF64(25000)}, false},
		{"count negative rejected", domain.MetricColumnRange{Column: countCol, Min: pmF64(-1)}, true},
		{"count min > max rejected", domain.MetricColumnRange{Column: countCol, Min: pmF64(10), Max: pmF64(5)}, true},
		{"count -Inf rejected", domain.MetricColumnRange{Column: countCol, Min: pmF64(math.Inf(-1))}, true},
	}
	for _, tc := range tests {
		t.Run(tc.name, func(t *testing.T) {
			err := tc.r.Validate()
			if tc.wantErr {
				require.Error(t, err)
				assert.ErrorIs(t, err, domain.ErrInvalidInput)
			} else {
				require.NoError(t, err)
			}
		})
	}
}

func TestMetricRange_Validate(t *testing.T) {
	ref := domain.MetricRef{Metric: domain.PerspectiveMetricConfidence}
	require.NoError(t, (domain.MetricRange{Ref: ref}).Validate())
	require.NoError(t, (domain.MetricRange{Ref: ref, Min: pmF64(0), Max: pmF64(10000)}).Validate())
	require.ErrorIs(t, (domain.MetricRange{Ref: ref, Min: pmF64(8000), Max: pmF64(4000)}).Validate(), domain.ErrInvalidInput)
	require.ErrorIs(t, (domain.MetricRange{Ref: ref, Min: pmF64(-1)}).Validate(), domain.ErrInvalidInput)
	require.ErrorIs(t, (domain.MetricRange{Ref: ref, Max: pmF64(10001)}).Validate(), domain.ErrInvalidInput)
	require.ErrorIs(t, (domain.MetricRange{Ref: ref, Max: pmF64(math.NaN())}).Validate(), domain.ErrInvalidInput)
	require.ErrorIs(t, (domain.MetricRange{Ref: domain.MetricRef{Metric: domain.PerspectiveMetricFeeling}}).Validate(), domain.ErrInvalidInput)
}

func TestContentMetricsSort_Validate(t *testing.T) {
	col := &domain.MetricColumn{Ref: domain.MetricRef{Metric: domain.PerspectiveMetricQuality}, Aggregator: domain.MetricAggregatorAvg}
	field := domain.ContentSortByCreatedAt

	require.NoError(t, (domain.ContentMetricsSort{}).Validate())
	require.NoError(t, (domain.ContentMetricsSort{Column: col, Order: domain.SortOrderDesc}).Validate())
	require.NoError(t, (domain.ContentMetricsSort{ContentField: &field, Order: domain.SortOrderAsc}).Validate())
	require.ErrorIs(t, (domain.ContentMetricsSort{Column: col, ContentField: &field, Order: domain.SortOrderAsc}).Validate(), domain.ErrInvalidInput)
	require.ErrorIs(t, (domain.ContentMetricsSort{Column: col, Order: domain.SortOrder("SIDEWAYS")}).Validate(), domain.ErrInvalidInput)
}

func TestPerspectiveMetricSort_Validate(t *testing.T) {
	require.NoError(t, (domain.PerspectiveMetricSort{
		Ref:   domain.MetricRef{Metric: domain.PerspectiveMetricRigor},
		Order: domain.SortOrderDesc,
	}).Validate())
	require.ErrorIs(t, (domain.PerspectiveMetricSort{
		Ref:   domain.MetricRef{Metric: domain.PerspectiveMetric("BAD")},
		Order: domain.SortOrderAsc,
	}).Validate(), domain.ErrInvalidInput)
	require.ErrorIs(t, (domain.PerspectiveMetricSort{
		Ref:   domain.MetricRef{Metric: domain.PerspectiveMetricRigor},
		Order: domain.SortOrder("UP"),
	}).Validate(), domain.ErrInvalidInput)
}

func makeColumns(n int, metric domain.PerspectiveMetric) []domain.MetricColumn {
	cols := make([]domain.MetricColumn, n)
	for i := range cols {
		cols[i] = domain.MetricColumn{
			Ref:        domain.MetricRef{Metric: metric},
			Aggregator: domain.MetricAggregatorAvg,
		}
	}
	return cols
}

func feelingCol(emoji string, label *string) domain.MetricColumn {
	return domain.MetricColumn{
		Ref: domain.MetricRef{
			Metric:  domain.PerspectiveMetricFeeling,
			Feeling: &domain.FeelingKey{Emoji: emoji, Label: label},
		},
		Aggregator: domain.MetricAggregatorAvg,
	}
}

func TestContentMetricsParams_Validate(t *testing.T) {
	baseCol := domain.MetricColumn{
		Ref:        domain.MetricRef{Metric: domain.PerspectiveMetricQuality},
		Aggregator: domain.MetricAggregatorAvg,
	}

	t.Run("column counts and gatherAll cap", func(t *testing.T) {
		require.ErrorIs(t, (domain.ContentMetricsParams{}).Validate(), domain.ErrInvalidInput)
		require.NoError(t, (domain.ContentMetricsParams{Columns: makeColumns(12, domain.PerspectiveMetricQuality)}).Validate())
		require.ErrorIs(t, (domain.ContentMetricsParams{Columns: makeColumns(13, domain.PerspectiveMetricQuality)}).Validate(), domain.ErrInvalidInput)

		require.NoError(t, (domain.ContentMetricsParams{Columns: makeColumns(8, domain.PerspectiveMetricQuality), GatherAll: true}).Validate())
		require.ErrorIs(t, (domain.ContentMetricsParams{Columns: makeColumns(9, domain.PerspectiveMetricQuality), GatherAll: true}).Validate(), domain.ErrInvalidInput)
	})

	t.Run("distinct feeling caps across columns, columnRanges, and sort", func(t *testing.T) {
		// 4 distinct feelings across columns, ranges, and sort should pass when GatherAll is false.
		params := domain.ContentMetricsParams{
			Columns: []domain.MetricColumn{
				feelingCol("🔥", pmStr("Hype")),
				feelingCol("🔥", pmStr("hype")), // duplicate after case-folding normalization
				feelingCol("🥰", nil),
			},
			ColumnRanges: []domain.MetricColumnRange{
				{Column: feelingCol("🤔", nil), Min: pmF64(1000)},
			},
			Sort: &domain.ContentMetricsSort{
				Column: &[]domain.MetricColumn{feelingCol("😮", nil)}[0],
				Order:  domain.SortOrderDesc,
			},
		}
		require.NoError(t, params.Validate())

		// Adding a 5th distinct feeling in sort breaks the cap.
		params.Columns = append(params.Columns, feelingCol("😢", nil))
		require.ErrorIs(t, params.Validate(), domain.ErrInvalidInput)

		// GatherAll lowers distinct feeling cap to 2, even if spread across columns & ranges & sort.
		ga := domain.ContentMetricsParams{
			GatherAll: true,
			Columns:   []domain.MetricColumn{feelingCol("🔥", nil)},
			ColumnRanges: []domain.MetricColumnRange{
				{Column: feelingCol("🥰", nil), Min: pmF64(1000)},
			},
		}
		require.NoError(t, ga.Validate())

		ga.Sort = &domain.ContentMetricsSort{
			Column: &[]domain.MetricColumn{feelingCol("🤔", nil)}[0],
			Order:  domain.SortOrderAsc,
		}
		require.ErrorIs(t, ga.Validate(), domain.ErrInvalidInput)
	})

	t.Run("scope, minContributors, and pagination", func(t *testing.T) {
		require.NoError(t, (domain.ContentMetricsParams{Columns: []domain.MetricColumn{baseCol}, Scope: domain.ContentMetricsScopeEveryone}).Validate())
		require.NoError(t, (domain.ContentMetricsParams{Columns: []domain.MetricColumn{baseCol}, Scope: domain.ContentMetricsScopeMine}).Validate())
		require.ErrorIs(t, (domain.ContentMetricsParams{Columns: []domain.MetricColumn{baseCol}, Scope: domain.ContentMetricsScope("INCLUDE_OPTED_IN_PRIVATE")}).Validate(), domain.ErrInvalidInput)

		require.ErrorIs(t, (domain.ContentMetricsParams{Columns: []domain.MetricColumn{baseCol}, MinContributors: -1}).Validate(), domain.ErrInvalidInput)
		require.ErrorIs(t, (domain.ContentMetricsParams{Columns: []domain.MetricColumn{baseCol}, First: pmInt(101)}).Validate(), domain.ErrInvalidInput)
		require.ErrorIs(t, (domain.ContentMetricsParams{Columns: []domain.MetricColumn{baseCol}, First: pmInt(0)}).Validate(), domain.ErrInvalidInput)
		require.ErrorIs(t, (domain.ContentMetricsParams{Columns: []domain.MetricColumn{baseCol}, After: pmStr("a"), Before: pmStr("b")}).Validate(), domain.ErrInvalidInput)
		require.ErrorIs(t, (domain.ContentMetricsParams{Columns: []domain.MetricColumn{baseCol}, Last: pmInt(5)}).Validate(), domain.ErrInvalidInput)
		require.NoError(t, (domain.ContentMetricsParams{Columns: []domain.MetricColumn{baseCol}, Last: pmInt(100), Before: pmStr("b")}).Validate())
	})
}

func TestPerspective_ValueOf(t *testing.T) {
	var nilP *domain.Perspective
	assert.Nil(t, nilP.ValueOf(domain.MetricRef{Metric: domain.PerspectiveMetricQuality}))

	p := &domain.Perspective{
		Quality:    pmInt(8500),
		Agreement:  pmInt(0),
		Confidence: pmInt(10000),
		CustomFields: json.RawMessage(`{
			"clarity": 7250,
			"depth": 0,
			"rigor": 10000,
			"originality": "8000",
			"entertainment": true,
			"relevance": null,
			"bias": [5000],
			"actionability": 10001
		}`),
		Feelings: []domain.FeelingEntry{
			{Emoji: "🔥", Label: "Excited", Intensity: 4000},
			{Emoji: "🔥", Label: "excited", Intensity: 8200},
			{Emoji: "🔥", Label: "Calm", Intensity: 9500},
			{Emoji: "🥰", Label: "Warm", Intensity: 6000},
			{Emoji: "✨", Label: "", Intensity: 5500},
		},
	}

	// Standard dimensions
	q := p.ValueOf(domain.MetricRef{Metric: domain.PerspectiveMetricQuality})
	require.NotNil(t, q)
	assert.Equal(t, 8500.0, *q)
	assert.Nil(t, p.ValueOf(domain.MetricRef{Metric: domain.PerspectiveMetricImportance}))

	// Optional dimensions: valid numbers only, strict JSON type & [0, 10000]
	clarity := p.ValueOf(domain.MetricRef{Metric: domain.PerspectiveMetricClarity})
	require.NotNil(t, clarity)
	assert.Equal(t, 7250.0, *clarity)

	depth := p.ValueOf(domain.MetricRef{Metric: domain.PerspectiveMetricDepth})
	require.NotNil(t, depth)
	assert.Equal(t, 0.0, *depth)

	rigor := p.ValueOf(domain.MetricRef{Metric: domain.PerspectiveMetricRigor})
	require.NotNil(t, rigor)
	assert.Equal(t, 10000.0, *rigor)

	assert.Nil(t, p.ValueOf(domain.MetricRef{Metric: domain.PerspectiveMetricOriginality}), "string rejected")
	assert.Nil(t, p.ValueOf(domain.MetricRef{Metric: domain.PerspectiveMetricEntertainment}), "bool rejected")
	assert.Nil(t, p.ValueOf(domain.MetricRef{Metric: domain.PerspectiveMetricRelevance}), "null rejected")
	assert.Nil(t, p.ValueOf(domain.MetricRef{Metric: domain.PerspectiveMetricBias}), "array rejected")
	assert.Nil(t, p.ValueOf(domain.MetricRef{Metric: domain.PerspectiveMetricActionability}), "> 10000 rejected")

	// Negative optional value and malformed JSON
	pNeg := &domain.Perspective{CustomFields: json.RawMessage(`{"clarity": -1}`)}
	assert.Nil(t, pNeg.ValueOf(domain.MetricRef{Metric: domain.PerspectiveMetricClarity}))
	pMalformed := &domain.Perspective{CustomFields: json.RawMessage(`{not json`)}
	assert.Nil(t, pMalformed.ValueOf(domain.MetricRef{Metric: domain.PerspectiveMetricClarity}))

	// Feeling: without label takes MAX across all entries with matching emoji
	fireAny := p.ValueOf(domain.MetricRef{
		Metric:  domain.PerspectiveMetricFeeling,
		Feeling: &domain.FeelingKey{Emoji: "🔥"},
	})
	require.NotNil(t, fireAny)
	assert.Equal(t, 9500.0, *fireAny)

	// Feeling: with label matches case-insensitively and takes MAX among matches
	fireExcited := p.ValueOf(domain.MetricRef{
		Metric:  domain.PerspectiveMetricFeeling,
		Feeling: &domain.FeelingKey{Emoji: "🔥", Label: pmStr("EXCITED")},
	})
	require.NotNil(t, fireExcited)
	assert.Equal(t, 8200.0, *fireExcited)

	// Feeling: unlabeled feeling matches wildcard nil label, not explicit empty string
	sparkleWildcard := p.ValueOf(domain.MetricRef{
		Metric:  domain.PerspectiveMetricFeeling,
		Feeling: &domain.FeelingKey{Emoji: "✨", Label: nil},
	})
	require.NotNil(t, sparkleWildcard)
	assert.Equal(t, 5500.0, *sparkleWildcard)
	assert.Nil(t, p.ValueOf(domain.MetricRef{
		Metric:  domain.PerspectiveMetricFeeling,
		Feeling: &domain.FeelingKey{Emoji: "✨", Label: pmStr("")},
	}))

	// Feeling: missing match returns nil
	assert.Nil(t, p.ValueOf(domain.MetricRef{
		Metric:  domain.PerspectiveMetricFeeling,
		Feeling: &domain.FeelingKey{Emoji: "🔥", Label: pmStr("bored")},
	}))
	assert.Nil(t, p.ValueOf(domain.MetricRef{
		Metric:  domain.PerspectiveMetricFeeling,
		Feeling: &domain.FeelingKey{Emoji: "😭"},
	}))
	// Invalid ref returns nil
	assert.Nil(t, p.ValueOf(domain.MetricRef{Metric: domain.PerspectiveMetricFeeling}))
}

func TestValidatePerspectiveListMetrics(t *testing.T) {
	mine := domain.PerspectiveScopeMine
	pub := domain.PerspectiveScopePublic
	badScope := domain.PerspectiveScope("OTHER")

	require.NoError(t, domain.ValidatePerspectiveListMetrics(domain.PerspectiveListParams{}))
	require.NoError(t, domain.ValidatePerspectiveListMetrics(domain.PerspectiveListParams{
		Filter: &domain.PerspectiveFilter{Scope: &mine},
	}))
	require.NoError(t, domain.ValidatePerspectiveListMetrics(domain.PerspectiveListParams{
		Filter: &domain.PerspectiveFilter{Scope: &pub},
	}))
	require.ErrorIs(t, domain.ValidatePerspectiveListMetrics(domain.PerspectiveListParams{
		Filter: &domain.PerspectiveFilter{Scope: &badScope},
	}), domain.ErrInvalidInput)

	// Distinct feeling cap across MetricRanges + MetricSort (max 4)
	valid := domain.PerspectiveListParams{
		Filter: &domain.PerspectiveFilter{
			MetricRanges: []domain.MetricRange{
				{Ref: feelingCol("🔥", pmStr("A")).Ref, Min: pmF64(1000)},
				{Ref: feelingCol("🔥", pmStr("a")).Ref, Max: pmF64(9000)}, // same normalized key
				{Ref: feelingCol("🥰", nil).Ref, Min: pmF64(2000)},
				{Ref: feelingCol("🤔", nil).Ref, Min: pmF64(3000)},
			},
		},
		MetricSort: &domain.PerspectiveMetricSort{
			Ref:   feelingCol("😮", nil).Ref,
			Order: domain.SortOrderDesc,
		},
	}
	require.NoError(t, domain.ValidatePerspectiveListMetrics(valid))

	valid.Filter.MetricRanges = append(valid.Filter.MetricRanges, domain.MetricRange{
		Ref: feelingCol("😢", nil).Ref,
	})
	require.ErrorIs(t, domain.ValidatePerspectiveListMetrics(valid), domain.ErrInvalidInput)
}
