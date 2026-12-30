package domain

import (
	"bytes"
	"encoding/json"
	"fmt"
	"math"
	"strings"
)

// ValueOf reads this perspective's numeric value for ref through the metric
// registry, returning nil when the perspective is nil, the ref is invalid, or
// the value is unset/out of range/non-numeric.
func (p *Perspective) ValueOf(ref MetricRef) *float64 {
	if p == nil || ref.Validate() != nil {
		return nil
	}
	def, _ := LookupMetric(ref.Metric)
	switch def.Kind {
	case MetricKindStandard:
		return p.standardMetricValue(ref.Metric)
	case MetricKindOptional:
		return p.optionalMetricValue(def.CustomFieldKey)
	case MetricKindFeeling:
		return p.feelingMetricValue(ref.Feeling)
	default:
		return nil
	}
}

func (p *Perspective) standardMetricValue(m PerspectiveMetric) *float64 {
	var raw *int
	switch m {
	case PerspectiveMetricQuality:
		raw = p.Quality
	case PerspectiveMetricAgreement:
		raw = p.Agreement
	case PerspectiveMetricImportance:
		raw = p.Importance
	case PerspectiveMetricConfidence:
		raw = p.Confidence
	}
	if raw == nil {
		return nil
	}
	v := float64(*raw)
	return &v
}

func (p *Perspective) optionalMetricValue(key string) *float64 {
	if len(p.CustomFields) == 0 {
		return nil
	}
	var fields map[string]json.RawMessage
	if err := json.Unmarshal(p.CustomFields, &fields); err != nil || fields == nil {
		return nil
	}
	raw, ok := fields[key]
	if !ok {
		return nil
	}
	trimmed := bytes.TrimSpace(raw)
	if len(trimmed) == 0 || (trimmed[0] != '-' && (trimmed[0] < '0' || trimmed[0] > '9')) {
		return nil
	}
	var v float64
	if err := json.Unmarshal(trimmed, &v); err != nil {
		return nil
	}
	if math.IsNaN(v) || math.IsInf(v, 0) || v < float64(RatingMin) || v > float64(RatingMax) {
		return nil
	}
	return &v
}

func (p *Perspective) feelingMetricValue(key *FeelingKey) *float64 {
	if key == nil {
		return nil
	}
	var maxVal float64
	found := false
	for _, f := range p.Feelings {
		if f.Emoji != key.Emoji {
			continue
		}
		if key.Label != nil && (f.Label == "" || !strings.EqualFold(f.Label, *key.Label)) {
			continue
		}
		val := float64(f.Intensity)
		if !found || val > maxVal {
			maxVal = val
			found = true
		}
	}
	if !found {
		return nil
	}
	return &maxVal
}

// ValidatePerspectiveListMetrics validates the perspective-list scope, metric
// ranges, and metric sort parameters on PerspectiveListParams.
func ValidatePerspectiveListMetrics(params PerspectiveListParams) error {
	seenFeelings := make(map[string]struct{})
	if params.Filter != nil {
		if params.Filter.Scope != nil {
			s := *params.Filter.Scope
			if s != PerspectiveScopeMine && s != PerspectiveScopePublic {
				return fmt.Errorf("%w: invalid perspective scope %q", ErrInvalidInput, s)
			}
		}
		for _, mr := range params.Filter.MetricRanges {
			if err := mr.Validate(); err != nil {
				return err
			}
			trackDistinctFeeling(seenFeelings, mr.Ref)
		}
	}
	if params.MetricSort != nil {
		if err := params.MetricSort.Validate(); err != nil {
			return err
		}
		trackDistinctFeeling(seenFeelings, params.MetricSort.Ref)
	}
	if len(seenFeelings) > MaxMetricFeelings {
		return fmt.Errorf("%w: too many distinct feelings (%d > %d)", ErrInvalidInput, len(seenFeelings), MaxMetricFeelings)
	}
	return nil
}
