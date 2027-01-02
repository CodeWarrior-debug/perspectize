package postgres

import (
	"fmt"
	"strings"

	"github.com/CodeWarrior-debug/perspectize/backend/internal/core/domain"
	"gorm.io/gorm"
	"gorm.io/gorm/clause"
)

type aggFlags struct {
	needAvg    bool
	needMedian bool
	needMin    bool
	needMax    bool
	needStdDev bool
}

func (f *aggFlags) mark(agg domain.MetricAggregator) {
	switch agg {
	case domain.MetricAggregatorAvg:
		f.needAvg = true
	case domain.MetricAggregatorMedian:
		f.needMedian = true
	case domain.MetricAggregatorMin:
		f.needMin = true
	case domain.MetricAggregatorMax:
		f.needMax = true
	case domain.MetricAggregatorStdDev:
		f.needStdDev = true
	}
}

func (f *aggFlags) markAll() {
	f.needAvg = true
	f.needMedian = true
	f.needMin = true
	f.needMax = true
	f.needStdDev = true
}

type feelingSpec struct {
	index int
	key   domain.FeelingKey
	flags aggFlags
}

type stdMetricSpec struct {
	index   int
	metric  domain.PerspectiveMetric
	rawExpr string
	flags   aggFlags
}

type contentMetricsPlan struct {
	scope         domain.ContentMetricsScope
	hasViewerMine bool
	feelings      []feelingSpec
	feelingIdx    map[string]int
	stdMetrics    []stdMetricSpec
	stdIdx        map[domain.PerspectiveMetric]int
}

func buildContentMetricsPlan(params domain.ContentMetricsParams) (*contentMetricsPlan, error) {
	scope := params.Scope
	if scope == "" {
		scope = domain.ContentMetricsScopeEveryone
	}
	plan := &contentMetricsPlan{
		scope:         scope,
		hasViewerMine: scope == domain.ContentMetricsScopeMine || params.ViewerID != nil,
		feelingIdx:    make(map[string]int),
		stdIdx:        make(map[domain.PerspectiveMetric]int),
	}

	register := func(col domain.MetricColumn, fromColumns bool) error {
		if err := col.Validate(); err != nil {
			return err
		}
		if col.Ref.Metric == domain.PerspectiveMetricFeeling {
			nk := col.Ref.Feeling.NormalizedKey()
			idx, ok := plan.feelingIdx[nk]
			if !ok {
				idx = len(plan.feelings)
				plan.feelingIdx[nk] = idx
				plan.feelings = append(plan.feelings, feelingSpec{
					index: idx,
					key:   *col.Ref.Feeling,
				})
			}
			if fromColumns && params.GatherAll {
				plan.feelings[idx].flags.markAll()
			} else {
				plan.feelings[idx].flags.mark(col.Aggregator)
			}
			return nil
		}

		idx, ok := plan.stdIdx[col.Ref.Metric]
		if !ok {
			rawExpr, err := voteMetricExpr("v", col.Ref.Metric)
			if err != nil {
				return err
			}
			idx = len(plan.stdMetrics)
			plan.stdIdx[col.Ref.Metric] = idx
			plan.stdMetrics = append(plan.stdMetrics, stdMetricSpec{
				index:   idx,
				metric:  col.Ref.Metric,
				rawExpr: rawExpr,
			})
		}
		if fromColumns && params.GatherAll {
			plan.stdMetrics[idx].flags.markAll()
		} else {
			plan.stdMetrics[idx].flags.mark(col.Aggregator)
		}
		return nil
	}

	for _, col := range params.Columns {
		if err := register(col, true); err != nil {
			return nil, err
		}
	}
	for _, cr := range params.ColumnRanges {
		if err := register(cr.Column, false); err != nil {
			return nil, err
		}
	}
	if params.Sort != nil && params.Sort.Column != nil {
		if err := register(*params.Sort.Column, false); err != nil {
			return nil, err
		}
	}
	return plan, nil
}

func (p *contentMetricsPlan) refValueExpr(ref domain.MetricRef, agg domain.MetricAggregator) string {
	if ref.Metric == domain.PerspectiveMetricFeeling {
		idx := p.feelingIdx[ref.Feeling.NormalizedKey()]
		alias := fmt.Sprintf("f%d", idx)
		switch agg {
		case domain.MetricAggregatorCount:
			return fmt.Sprintf("COALESCE(%s.n, 0)::float8", alias)
		case domain.MetricAggregatorAvg:
			return alias + ".avg_v"
		case domain.MetricAggregatorMedian:
			return alias + ".median_v"
		case domain.MetricAggregatorMin:
			return alias + ".min_v"
		case domain.MetricAggregatorMax:
			return alias + ".max_v"
		case domain.MetricAggregatorStdDev:
			return alias + ".stddev_v"
		}
	}
	idx := p.stdIdx[ref.Metric]
	prefix := fmt.Sprintf("agg.m%d_", idx)
	switch agg {
	case domain.MetricAggregatorCount:
		return fmt.Sprintf("COALESCE(%sn, 0)::float8", prefix)
	case domain.MetricAggregatorAvg:
		return prefix + "avg"
	case domain.MetricAggregatorMedian:
		return prefix + "median"
	case domain.MetricAggregatorMin:
		return prefix + "min"
	case domain.MetricAggregatorMax:
		return prefix + "max"
	case domain.MetricAggregatorStdDev:
		return prefix + "stddev"
	}
	return "NULL::float8"
}

func (p *contentMetricsPlan) refCountIntExpr(ref domain.MetricRef) string {
	if ref.Metric == domain.PerspectiveMetricFeeling {
		idx := p.feelingIdx[ref.Feeling.NormalizedKey()]
		return fmt.Sprintf("COALESCE(f%d.n, 0)::int", idx)
	}
	idx := p.stdIdx[ref.Metric]
	return fmt.Sprintf("COALESCE(agg.m%d_n, 0)::int", idx)
}

func (p *contentMetricsPlan) mineValueExpr(ref domain.MetricRef) (string, []any, error) {
	if !p.hasViewerMine {
		return "NULL::float8", nil, nil
	}
	if ref.Metric == domain.PerspectiveMetricFeeling {
		sql := "(SELECT MAX((f->>'intensity')::float8) FROM unnest(mine.feelings) f " +
			"WHERE f->>'emoji' = ? AND (?::text IS NULL OR lower(f->>'label') = lower(?)))"
		return sql, []any{ref.Feeling.Emoji, ref.Feeling.Label, ref.Feeling.Label}, nil
	}
	expr, err := voteMetricExpr("mine", ref.Metric)
	return expr, nil, err
}

func appendAggSelectCols(cols []string, spec stdMetricSpec) ([]string, error) {
	cntExpr, err := metricAggSQL(spec.rawExpr, domain.MetricAggregatorCount)
	if err != nil {
		return nil, err
	}
	cols = append(cols, fmt.Sprintf("%s AS m%d_n", cntExpr, spec.index))
	pairs := []struct {
		need bool
		agg  domain.MetricAggregator
		sfx  string
	}{
		{spec.flags.needAvg, domain.MetricAggregatorAvg, "avg"},
		{spec.flags.needMedian, domain.MetricAggregatorMedian, "median"},
		{spec.flags.needMin, domain.MetricAggregatorMin, "min"},
		{spec.flags.needMax, domain.MetricAggregatorMax, "max"},
		{spec.flags.needStdDev, domain.MetricAggregatorStdDev, "stddev"},
	}
	for _, p := range pairs {
		if !p.need {
			continue
		}
		expr, err := metricAggSQL(spec.rawExpr, p.agg)
		if err != nil {
			return nil, err
		}
		cols = append(cols, fmt.Sprintf("%s AS m%d_%s", expr, spec.index, p.sfx))
	}
	return cols, nil
}

func buildFeelingCTEs(feelings []feelingSpec) (string, []any, error) {
	if len(feelings) == 0 {
		return "", nil, nil
	}
	var sb strings.Builder
	var args []any
	for _, f := range feelings {
		selects := []string{"v.content_id", "COUNT(x.i) AS n"}
		pairs := []struct {
			need bool
			agg  domain.MetricAggregator
			col  string
		}{
			{f.flags.needAvg, domain.MetricAggregatorAvg, "avg_v"},
			{f.flags.needMedian, domain.MetricAggregatorMedian, "median_v"},
			{f.flags.needMin, domain.MetricAggregatorMin, "min_v"},
			{f.flags.needMax, domain.MetricAggregatorMax, "max_v"},
			{f.flags.needStdDev, domain.MetricAggregatorStdDev, "stddev_v"},
		}
		for _, p := range pairs {
			if !p.need {
				continue
			}
			expr, err := metricAggSQL("x.i", p.agg)
			if err != nil {
				return "", nil, err
			}
			selects = append(selects, fmt.Sprintf("%s AS %s", expr, p.col))
		}
		fmt.Fprintf(&sb, ", f%d AS ("+
			"SELECT %s FROM votes v "+
			"CROSS JOIN LATERAL ("+
			"SELECT MAX((f->>'intensity')::float8) AS i FROM unnest(v.feelings) f "+
			"WHERE f->>'emoji' = ? AND (?::text IS NULL OR lower(f->>'label') = lower(?))"+
			") x WHERE x.i IS NOT NULL GROUP BY v.content_id)",
			f.index, strings.Join(selects, ", "))
		args = append(args, f.key.Emoji, f.key.Label, f.key.Label)
	}
	return sb.String(), args, nil
}

func buildContentMetricsInnerQuery(db *gorm.DB, params domain.ContentMetricsParams, plan *contentMetricsPlan) (clause.Expr, error) {
	vcDB := db.Session(&gorm.Session{NewDB: true}).Model(&ContentModel{})
	vcDB = applyContentFilter(vcDB, params.Filter, params.ViewerID)
	vcDB = applyContentVisibility(vcDB, params.ViewerID)
	vcExpr, err := subqueryExpr(vcDB)
	if err != nil {
		return clause.Expr{}, err
	}

	publicVal := privacyToDBValue(domain.PrivacyPublic)
	args := []any{vcExpr}

	var votesWhere string
	switch plan.scope {
	case domain.ContentMetricsScopeMine:
		if params.ViewerID != nil {
			votesWhere = "p.user_id = ?"
			args = append(args, *params.ViewerID)
		} else {
			votesWhere = "FALSE"
		}
	default:
		votesWhere = "p.privacy = ?"
		args = append(args, publicVal)
	}

	var sb strings.Builder
	fmt.Fprintf(&sb,
		"WITH vc AS (?), "+
			"votes AS ("+
			"SELECT DISTINCT ON (p.content_id, p.user_id) "+
			"p.id, p.content_id, p.user_id, p.privacy, "+
			"p.quality, p.agreement, p.importance, p.confidence, p.custom_fields, p.feelings "+
			"FROM perspectives p JOIN vc ON vc.id = p.content_id "+
			"WHERE %s "+
			"ORDER BY p.content_id, p.user_id, (p.privacy = '%s') DESC, p.id)",
		votesWhere, publicVal)

	if plan.scope == domain.ContentMetricsScopeEveryone && params.ViewerID != nil {
		fmt.Fprintf(&sb,
			", mine AS ("+
				"SELECT DISTINCT ON (p.content_id) "+
				"p.content_id, p.id, p.privacy, "+
				"p.quality, p.agreement, p.importance, p.confidence, p.custom_fields, p.feelings "+
				"FROM perspectives p JOIN vc ON vc.id = p.content_id "+
				"WHERE p.user_id = ? "+
				"ORDER BY p.content_id, (p.privacy = '%s') DESC, p.id)",
			publicVal)
		args = append(args, *params.ViewerID)
	}

	aggCols := []string{"v.content_id", "COUNT(*)::int AS contributors"}
	for _, spec := range plan.stdMetrics {
		var err error
		aggCols, err = appendAggSelectCols(aggCols, spec)
		if err != nil {
			return clause.Expr{}, err
		}
	}
	fmt.Fprintf(&sb, ", agg AS (SELECT %s FROM votes v GROUP BY v.content_id)", strings.Join(aggCols, ", "))

	feelingSQL, feelingArgs, err := buildFeelingCTEs(plan.feelings)
	if err != nil {
		return clause.Expr{}, err
	}
	sb.WriteString(feelingSQL)
	args = append(args, feelingArgs...)

	mineSelect := "NULL::int AS mine_perspective_id, NULL::text AS mine_privacy"
	if plan.hasViewerMine {
		mineSelect = "mine.id AS mine_perspective_id, mine.privacy AS mine_privacy"
	}

	cellExprs := make([]string, 0, len(params.Columns))
	for _, col := range params.Columns {
		mineExpr, mineArgs, err := plan.mineValueExpr(col.Ref)
		if err != nil {
			return clause.Expr{}, err
		}
		args = append(args, mineArgs...)

		valExpr := plan.refValueExpr(col.Ref, col.Aggregator)
		nExpr := plan.refCountIntExpr(col.Ref)
		if params.GatherAll {
			cellExprs = append(cellExprs, fmt.Sprintf(
				"jsonb_build_object('v', %s, 'n', %s, 'mine', %s, 'all', jsonb_build_object("+
					"'count', %s, 'avg', %s, 'median', %s, 'min', %s, 'max', %s, 'stddev', %s))",
				valExpr, nExpr, mineExpr, nExpr,
				plan.refValueExpr(col.Ref, domain.MetricAggregatorAvg),
				plan.refValueExpr(col.Ref, domain.MetricAggregatorMedian),
				plan.refValueExpr(col.Ref, domain.MetricAggregatorMin),
				plan.refValueExpr(col.Ref, domain.MetricAggregatorMax),
				plan.refValueExpr(col.Ref, domain.MetricAggregatorStdDev),
			))
		} else {
			cellExprs = append(cellExprs, fmt.Sprintf(
				"jsonb_build_object('v', %s, 'n', %s, 'mine', %s)",
				valExpr, nExpr, mineExpr,
			))
		}
	}

	extraCols := make([]string, 0, len(params.ColumnRanges)+1)
	for i, cr := range params.ColumnRanges {
		extraCols = append(extraCols, fmt.Sprintf("%s AS r%d_val", plan.refValueExpr(cr.Column.Ref, cr.Column.Aggregator), i))
	}
	if params.Sort != nil && params.Sort.Column != nil {
		extraCols = append(extraCols, fmt.Sprintf("%s AS sort_value", plan.refValueExpr(params.Sort.Column.Ref, params.Sort.Column.Aggregator)))
	}

	fmt.Fprintf(&sb,
		" SELECT vc.*, COALESCE(agg.contributors, 0) AS contributors, %s, jsonb_build_array(%s) AS cells",
		mineSelect, strings.Join(cellExprs, ", "))
	if len(extraCols) > 0 {
		sb.WriteString(", " + strings.Join(extraCols, ", "))
	}

	sb.WriteString(" FROM vc LEFT JOIN agg ON agg.content_id = vc.id")
	if plan.scope == domain.ContentMetricsScopeEveryone && params.ViewerID != nil {
		sb.WriteString(" LEFT JOIN mine ON mine.content_id = vc.id")
	} else if plan.scope == domain.ContentMetricsScopeMine {
		sb.WriteString(" LEFT JOIN votes mine ON mine.content_id = vc.id")
	}
	for _, f := range plan.feelings {
		fmt.Fprintf(&sb, " LEFT JOIN f%d ON f%d.content_id = vc.id", f.index, f.index)
	}

	return clause.Expr{SQL: sb.String(), Vars: args}, nil
}
