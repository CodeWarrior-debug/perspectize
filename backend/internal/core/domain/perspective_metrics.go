package domain

import (
	"fmt"
	"math"
	"slices"
	"strings"
)

// PerspectiveMetric identifies a numeric dimension or feeling intensity tracked
// on a perspective. UPPERCASE values are bound directly in gqlgen.
type PerspectiveMetric string

const (
	PerspectiveMetricQuality       PerspectiveMetric = "QUALITY"
	PerspectiveMetricAgreement     PerspectiveMetric = "AGREEMENT"
	PerspectiveMetricImportance    PerspectiveMetric = "IMPORTANCE"
	PerspectiveMetricConfidence    PerspectiveMetric = "CONFIDENCE"
	PerspectiveMetricOriginality   PerspectiveMetric = "ORIGINALITY"
	PerspectiveMetricClarity       PerspectiveMetric = "CLARITY"
	PerspectiveMetricDepth         PerspectiveMetric = "DEPTH"
	PerspectiveMetricEntertainment PerspectiveMetric = "ENTERTAINMENT"
	PerspectiveMetricRigor         PerspectiveMetric = "RIGOR"
	PerspectiveMetricRelevance     PerspectiveMetric = "RELEVANCE"
	PerspectiveMetricBias          PerspectiveMetric = "BIAS"
	PerspectiveMetricActionability PerspectiveMetric = "ACTIONABILITY"
	PerspectiveMetricFeeling       PerspectiveMetric = "FEELING"
)

// MetricKind categorizes how a PerspectiveMetric is stored on a perspective.
type MetricKind string

const (
	MetricKindStandard MetricKind = "STANDARD"
	MetricKindOptional MetricKind = "OPTIONAL"
	MetricKindFeeling  MetricKind = "FEELING"
)

// MetricAggregator identifies an aggregation function applied to a metric column.
// SUM is intentionally omitted for v1 rating metrics.
type MetricAggregator string

const (
	MetricAggregatorCount  MetricAggregator = "COUNT"
	MetricAggregatorAvg    MetricAggregator = "AVG"
	MetricAggregatorMedian MetricAggregator = "MEDIAN"
	MetricAggregatorMin    MetricAggregator = "MIN"
	MetricAggregatorMax    MetricAggregator = "MAX"
	MetricAggregatorStdDev MetricAggregator = "STDDEV"
)

// ContentMetricsScope selects which perspectives feed content metric aggregates.
type ContentMetricsScope string

const (
	ContentMetricsScopeEveryone ContentMetricsScope = "EVERYONE"
	ContentMetricsScopeMine     ContentMetricsScope = "MINE"
)

// PerspectiveScope selects the visibility population for perspective list queries.
type PerspectiveScope string

const (
	PerspectiveScopeMine   PerspectiveScope = "MINE"
	PerspectiveScopePublic PerspectiveScope = "PUBLIC"
)

// MetricDefinition describes one entry in the metric registry.
type MetricDefinition struct {
	Metric             PerspectiveMetric
	Kind               MetricKind
	CustomFieldKey     string
	AllowedAggregators []MetricAggregator
}

var allRatingAggregators = []MetricAggregator{
	MetricAggregatorCount,
	MetricAggregatorAvg,
	MetricAggregatorMedian,
	MetricAggregatorMin,
	MetricAggregatorMax,
	MetricAggregatorStdDev,
}

func standardMetricDef(m PerspectiveMetric) MetricDefinition {
	return MetricDefinition{
		Metric:             m,
		Kind:               MetricKindStandard,
		AllowedAggregators: slices.Clone(allRatingAggregators),
	}
}

func optionalMetricDef(m PerspectiveMetric, key string) MetricDefinition {
	return MetricDefinition{
		Metric:             m,
		Kind:               MetricKindOptional,
		CustomFieldKey:     key,
		AllowedAggregators: slices.Clone(allRatingAggregators),
	}
}

// MetricRegistry maps every supported v1 PerspectiveMetric to its definition.
// Optional dimension keys match the lowercase custom_fields keys written by
// AddFieldSearch.svelte on the frontend.
var MetricRegistry = map[PerspectiveMetric]MetricDefinition{
	PerspectiveMetricQuality:       standardMetricDef(PerspectiveMetricQuality),
	PerspectiveMetricAgreement:     standardMetricDef(PerspectiveMetricAgreement),
	PerspectiveMetricImportance:    standardMetricDef(PerspectiveMetricImportance),
	PerspectiveMetricConfidence:    standardMetricDef(PerspectiveMetricConfidence),
	PerspectiveMetricOriginality:   optionalMetricDef(PerspectiveMetricOriginality, "originality"),
	PerspectiveMetricClarity:       optionalMetricDef(PerspectiveMetricClarity, "clarity"),
	PerspectiveMetricDepth:         optionalMetricDef(PerspectiveMetricDepth, "depth"),
	PerspectiveMetricEntertainment: optionalMetricDef(PerspectiveMetricEntertainment, "entertainment"),
	PerspectiveMetricRigor:         optionalMetricDef(PerspectiveMetricRigor, "rigor"),
	PerspectiveMetricRelevance:     optionalMetricDef(PerspectiveMetricRelevance, "relevance"),
	PerspectiveMetricBias:          optionalMetricDef(PerspectiveMetricBias, "bias"),
	PerspectiveMetricActionability: optionalMetricDef(PerspectiveMetricActionability, "actionability"),
	PerspectiveMetricFeeling: {
		Metric:             PerspectiveMetricFeeling,
		Kind:               MetricKindFeeling,
		AllowedAggregators: slices.Clone(allRatingAggregators),
	},
}

// LookupMetric returns the registry definition for m if it exists.
func LookupMetric(m PerspectiveMetric) (MetricDefinition, bool) {
	def, ok := MetricRegistry[m]
	return def, ok
}

// IsValidAggregator reports whether a is one of the supported aggregators.
func IsValidAggregator(a MetricAggregator) bool {
	return slices.Contains(allRatingAggregators, a)
}

// Policy thresholds and request limits for content metrics queries.
const (
	LowSampleThreshold         = 3
	MaxMetricColumns           = 12
	MaxMetricFeelings          = 4
	MaxGatherAllColumns        = 8
	MaxGatherAllFeelings       = 2
	MaxContentMetricsLimit     = 100
	DefaultContentMetricsLimit = 25
)

// FeelingKey identifies a feeling metric by exact emoji and optional label.
type FeelingKey struct {
	Emoji string
	Label *string
}

// NormalizedKey returns a canonical key for deduplicating feeling metrics
// across columns, ranges, and sorts. It distinguishes an omitted wildcard label
// from an explicit label and preserves whitespace to match SQL's lower(label)
// equality semantics.
func (k FeelingKey) NormalizedKey() string {
	if k.Label == nil {
		return k.Emoji + "\x00*"
	}
	return k.Emoji + "\x00=" + strings.ToLower(*k.Label)
}

// MetricRef selects one metric, plus a FeelingKey when Metric is FEELING.
type MetricRef struct {
	Metric  PerspectiveMetric
	Feeling *FeelingKey
}

// Validate checks that Metric is registered and Feeling is present iff Metric is FEELING.
func (r MetricRef) Validate() error {
	if _, ok := LookupMetric(r.Metric); !ok {
		return fmt.Errorf("%w: unknown metric %q", ErrInvalidInput, r.Metric)
	}
	if r.Metric == PerspectiveMetricFeeling {
		if r.Feeling == nil || strings.TrimSpace(r.Feeling.Emoji) == "" {
			return fmt.Errorf("%w: feeling metric requires a non-empty emoji", ErrInvalidInput)
		}
		return nil
	}
	if r.Feeling != nil {
		return fmt.Errorf("%w: feeling key is only allowed when metric is FEELING", ErrInvalidInput)
	}
	return nil
}

// MetricColumn pairs a MetricRef with an aggregator for a contentMetrics column.
type MetricColumn struct {
	Ref        MetricRef
	Aggregator MetricAggregator
}

// Validate checks that Ref is valid and Aggregator is allowed for the metric.
func (c MetricColumn) Validate() error {
	if err := c.Ref.Validate(); err != nil {
		return err
	}
	def, _ := LookupMetric(c.Ref.Metric)
	if !IsValidAggregator(c.Aggregator) || !slices.Contains(def.AllowedAggregators, c.Aggregator) {
		return fmt.Errorf("%w: aggregator %q is not allowed for metric %q", ErrInvalidInput, c.Aggregator, c.Ref.Metric)
	}
	return nil
}

func validateBound(name string, v *float64, minAllowed, maxAllowed float64, enforceMax bool) error {
	if v == nil {
		return nil
	}
	if math.IsNaN(*v) || math.IsInf(*v, 0) {
		return fmt.Errorf("%w: %s must be a finite number", ErrInvalidInput, name)
	}
	if *v < minAllowed || (enforceMax && *v > maxAllowed) {
		if enforceMax {
			return fmt.Errorf("%w: %s must be between %.0f and %.0f", ErrInvalidInput, name, minAllowed, maxAllowed)
		}
		return fmt.Errorf("%w: %s must be >= %.0f", ErrInvalidInput, name, minAllowed)
	}
	return nil
}

func validateMinMaxOrder(minVal, maxVal *float64) error {
	if minVal != nil && maxVal != nil && *minVal > *maxVal {
		return fmt.Errorf("%w: min cannot exceed max", ErrInvalidInput)
	}
	return nil
}

// MetricColumnRange filters rows by an aggregated cell value.
type MetricColumnRange struct {
	Column MetricColumn
	Min    *float64
	Max    *float64
}

// Validate checks the column, bound finiteness/range, and min <= max.
func (r MetricColumnRange) Validate() error {
	if err := r.Column.Validate(); err != nil {
		return err
	}
	if r.Column.Aggregator == MetricAggregatorCount {
		if err := validateBound("min", r.Min, 0, 0, false); err != nil {
			return err
		}
		if err := validateBound("max", r.Max, 0, 0, false); err != nil {
			return err
		}
	} else {
		if err := validateBound("min", r.Min, RatingMin, RatingMax, true); err != nil {
			return err
		}
		if err := validateBound("max", r.Max, RatingMin, RatingMax, true); err != nil {
			return err
		}
	}
	return validateMinMaxOrder(r.Min, r.Max)
}

// MetricRange filters perspectives by a metric value on the rating scale.
type MetricRange struct {
	Ref MetricRef
	Min *float64
	Max *float64
}

// Validate checks Ref, rating-scale bounds [RatingMin, RatingMax], and min <= max.
func (r MetricRange) Validate() error {
	if err := r.Ref.Validate(); err != nil {
		return err
	}
	if err := validateBound("min", r.Min, RatingMin, RatingMax, true); err != nil {
		return err
	}
	if err := validateBound("max", r.Max, RatingMin, RatingMax, true); err != nil {
		return err
	}
	return validateMinMaxOrder(r.Min, r.Max)
}

func validateSortOrder(order SortOrder) error {
	if order != "" && order != SortOrderAsc && order != SortOrderDesc {
		return fmt.Errorf("%w: invalid sort order %q", ErrInvalidInput, order)
	}
	return nil
}

// ContentMetricsSort specifies sorting by either an aggregated metric column or
// a content field. At most one of Column and ContentField may be set.
type ContentMetricsSort struct {
	Column       *MetricColumn
	ContentField *ContentSortBy
	Order        SortOrder
}

// Validate checks that Column and ContentField are not both set, validates Column
// if present, and verifies Order if non-empty.
func (s ContentMetricsSort) Validate() error {
	if s.Column != nil && s.ContentField != nil {
		return fmt.Errorf("%w: sort cannot set both column and contentField", ErrInvalidInput)
	}
	if s.Column != nil {
		if err := s.Column.Validate(); err != nil {
			return err
		}
	}
	return validateSortOrder(s.Order)
}

// PerspectiveMetricSort orders perspective lists by a single metric's value.
type PerspectiveMetricSort struct {
	Ref   MetricRef
	Order SortOrder
}

// Validate checks Ref and Order.
func (s PerspectiveMetricSort) Validate() error {
	if err := s.Ref.Validate(); err != nil {
		return err
	}
	return validateSortOrder(s.Order)
}

// ContentMetricsParams holds validated inputs for a contentMetrics query.
type ContentMetricsParams struct {
	Columns           []MetricColumn
	Filter            *ContentFilter
	ColumnRanges      []MetricColumnRange
	MinContributors   int
	Sort              *ContentMetricsSort
	First             *int
	After             *string
	Last              *int
	Before            *string
	IncludeTotalCount bool
	Scope             ContentMetricsScope
	GatherAll         bool
	ViewerID          *int
	LowSampleBelow    int
}

func trackDistinctFeeling(seen map[string]struct{}, ref MetricRef) {
	if ref.Metric == PerspectiveMetricFeeling && ref.Feeling != nil {
		seen[ref.Feeling.NormalizedKey()] = struct{}{}
	}
}

// Validate checks column/feeling caps, scope, minContributors, ranges, sort, and paging.
func (p ContentMetricsParams) Validate() error {
	maxCols := MaxMetricColumns
	maxFeelings := MaxMetricFeelings
	if p.GatherAll {
		maxCols = MaxGatherAllColumns
		maxFeelings = MaxGatherAllFeelings
	}
	if len(p.Columns) < 1 || len(p.Columns) > maxCols {
		return fmt.Errorf("%w: columns must have between 1 and %d entries", ErrInvalidInput, maxCols)
	}

	scope := p.Scope
	if scope == "" {
		scope = ContentMetricsScopeEveryone
	}
	if scope != ContentMetricsScopeEveryone && scope != ContentMetricsScopeMine {
		return fmt.Errorf("%w: invalid scope %q", ErrInvalidInput, p.Scope)
	}
	if p.MinContributors < 0 {
		return fmt.Errorf("%w: minContributors must be non-negative", ErrInvalidInput)
	}

	seenFeelings := make(map[string]struct{})
	for _, col := range p.Columns {
		if err := col.Validate(); err != nil {
			return err
		}
		trackDistinctFeeling(seenFeelings, col.Ref)
	}
	for _, cr := range p.ColumnRanges {
		if err := cr.Validate(); err != nil {
			return err
		}
		trackDistinctFeeling(seenFeelings, cr.Column.Ref)
	}
	if p.Sort != nil {
		if err := p.Sort.Validate(); err != nil {
			return err
		}
		if p.Sort.Column != nil {
			trackDistinctFeeling(seenFeelings, p.Sort.Column.Ref)
		}
	}
	if len(seenFeelings) > maxFeelings {
		return fmt.Errorf("%w: too many distinct feelings (%d > %d)", ErrInvalidInput, len(seenFeelings), maxFeelings)
	}

	if _, err := ResolvePage(p.First, p.Last, p.After, p.Before); err != nil {
		return err
	}
	return nil
}

// MetricAggregates holds every v1 aggregator computed for one metric cell when GatherAll is true.
type MetricAggregates struct {
	Count  int
	Avg    *float64
	Median *float64
	Min    *float64
	Max    *float64
	StdDev *float64
}

// MetricCell holds the aggregated result and viewer value for one column of a content row.
type MetricCell struct {
	Value     *float64
	N         int
	LowSample bool
	Mine      *float64
	All       *MetricAggregates
}

// ContentMetricsRow represents one content item and its requested metric cells.
type ContentMetricsRow struct {
	Content           *Content
	Contributors      int
	Cells             []MetricCell
	MinePerspectiveID *int
	MinePrivacy       *Privacy
}

// ContentMetricsPage is a paginated list of ContentMetricsRow values.
type ContentMetricsPage struct {
	Items       []*ContentMetricsRow
	HasNext     bool
	HasPrev     bool
	StartCursor *string
	EndCursor   *string
	TotalCount  *int
	Scope       ContentMetricsScope
}
