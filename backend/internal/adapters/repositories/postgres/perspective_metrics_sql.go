package postgres

import (
	"fmt"
	"strings"

	"github.com/CodeWarrior-debug/perspectize/backend/internal/core/domain"
	paginator "github.com/pilagod/gorm-cursor-paginator/v2/paginator"
	"gorm.io/gorm"
	"gorm.io/gorm/callbacks"
	"gorm.io/gorm/clause"
)

// standardMetricColumnSQL whitelists the four standard rating columns on perspectives.
var standardMetricColumnSQL = map[domain.PerspectiveMetric]string{
	domain.PerspectiveMetricQuality:    "quality",
	domain.PerspectiveMetricAgreement:  "agreement",
	domain.PerspectiveMetricImportance: "importance",
	domain.PerspectiveMetricConfidence: "confidence",
}

// allowedCustomFieldKeys freezes the optional metric JSONB keys from domain.MetricRegistry
// so zero client strings can ever reach cfNumExpr as SQL identifiers.
var allowedCustomFieldKeys = func() map[string]struct{} {
	keys := make(map[string]struct{})
	for _, def := range domain.MetricRegistry {
		if def.Kind == domain.MetricKindOptional && def.CustomFieldKey != "" {
			keys[def.CustomFieldKey] = struct{}{}
		}
	}
	return keys
}()

func optionalMetricCFKey(m domain.PerspectiveMetric) (string, bool) {
	def, ok := domain.LookupMetric(m)
	if !ok || def.Kind != domain.MetricKindOptional || def.CustomFieldKey == "" {
		return "", false
	}
	return def.CustomFieldKey, true
}

// cfNumExpr reads a numeric optional metric from alias.custom_fields -> key.
// The nested CASE guarantees jsonb_typeof(...) = 'number' is evaluated before
// casting to ::numeric, and the 0..10000 bounds check plus ROUND(..., 6) keeps
// the subsequent ::float8 conversion safe against both overflow (e.g. 1e500)
// and subnormal underflow (e.g. 1e-1000).
func cfNumExpr(alias, key string) string {
	if _, ok := allowedCustomFieldKeys[key]; !ok {
		panic(fmt.Sprintf("cfNumExpr: key %q is not in domain.MetricRegistry", key))
	}
	return fmt.Sprintf(
		"(CASE WHEN jsonb_typeof(%s.custom_fields -> '%s') = 'number' THEN "+
			"CASE WHEN (%s.custom_fields ->> '%s')::numeric BETWEEN 0 AND 10000 "+
			"THEN ROUND((%s.custom_fields ->> '%s')::numeric, 6)::float8 END END)",
		alias, key, alias, key, alias, key,
	)
}

// metricAggSQL builds the SQL aggregate expression over expr for agg.
func metricAggSQL(expr string, agg domain.MetricAggregator) (string, error) {
	switch agg {
	case domain.MetricAggregatorCount:
		return fmt.Sprintf("COUNT(%s)::float8", expr), nil
	case domain.MetricAggregatorAvg:
		return fmt.Sprintf("AVG(%s)", expr), nil
	case domain.MetricAggregatorMedian:
		return fmt.Sprintf("percentile_cont(0.5) WITHIN GROUP (ORDER BY %s)", expr), nil
	case domain.MetricAggregatorMin:
		return fmt.Sprintf("MIN(%s)", expr), nil
	case domain.MetricAggregatorMax:
		return fmt.Sprintf("MAX(%s)", expr), nil
	case domain.MetricAggregatorStdDev:
		return fmt.Sprintf("CASE WHEN COUNT(%s) >= 2 THEN STDDEV_POP(%s) ELSE NULL END", expr, expr), nil
	default:
		return "", fmt.Errorf("%w: unsupported aggregator %q", domain.ErrInvalidInput, agg)
	}
}

func voteMetricExpr(alias string, m domain.PerspectiveMetric) (string, error) {
	if col, ok := standardMetricColumnSQL[m]; ok {
		return alias + "." + col + "::float8", nil
	}
	if key, ok := optionalMetricCFKey(m); ok {
		return cfNumExpr(alias, key), nil
	}
	return "", fmt.Errorf("%w: unknown metric %q", domain.ErrInvalidInput, m)
}

// subqueryExpr compiles sub into a clause.Expr without executing Query callbacks
// (preventing DryRun subquery expansion from double-counting in querycount).
func subqueryExpr(sub *gorm.DB) (clause.Expr, error) {
	tx := sub.Session(&gorm.Session{DryRun: true})
	if tx.Statement.Model != nil && tx.Statement.Schema == nil {
		if err := tx.Statement.Parse(tx.Statement.Model); err != nil {
			return clause.Expr{}, err
		}
	}
	if len(tx.Statement.BuildClauses) == 0 {
		tx.Statement.BuildClauses = []string{"SELECT", "FROM", "WHERE", "GROUP BY", "HAVING", "ORDER BY", "LIMIT", "OFFSET", "FOR"}
	}
	callbacks.BuildQuerySQL(tx)
	if tx.Error != nil {
		return clause.Expr{}, tx.Error
	}
	sqlStr := tx.Statement.SQL.String()
	vars := tx.Statement.Vars
	// Replace from highest placeholder index down to 1 so "$1" never collides
	// with "$10", "$11", etc.
	for i := len(vars); i >= 1; i-- {
		var b strings.Builder
		tx.Dialector.BindVarTo(&b, &gorm.Statement{Vars: vars[:i]}, vars[i-1])
		sqlStr = strings.Replace(sqlStr, b.String(), "?", 1)
	}
	return clause.Expr{SQL: sqlStr, Vars: vars}, nil
}

func contentMetricsSortRules(sort *domain.ContentMetricsSort) []paginator.Rule {
	order := domain.SortOrderDesc
	if sort != nil && sort.Order == domain.SortOrderAsc {
		order = domain.SortOrderAsc
	}
	pagOrder := paginator.DESC
	if order == domain.SortOrderAsc {
		pagOrder = paginator.ASC
	}

	if sort != nil && sort.Column != nil {
		nullVal := -1.0
		if pagOrder == paginator.ASC {
			nullVal = 1e18
		}
		return []paginator.Rule{
			{
				Key:             "SortValue",
				Order:           pagOrder,
				SQLRepr:         "m.sort_value",
				NULLReplacement: nullVal,
			},
			{
				Key:     "ID",
				Order:   pagOrder,
				SQLRepr: "m.id",
			},
		}
	}

	if sort != nil && sort.ContentField != nil {
		primary := adaptContentSortRuleForAlias(contentSortRule(*sort.ContentField, order), "m")
		return []paginator.Rule{
			primary,
			{
				Key:     "ID",
				Order:   primary.Order,
				SQLRepr: "m.id",
			},
		}
	}

	return []paginator.Rule{
		{
			Key:     "CreatedAt",
			Order:   paginator.DESC,
			SQLRepr: "m.created_at",
		},
		{
			Key:     "ID",
			Order:   paginator.DESC,
			SQLRepr: "m.id",
		},
	}
}

func adaptContentSortRuleForAlias(r paginator.Rule, alias string) paginator.Rule {
	if r.SQLRepr != "" {
		r.SQLRepr = strings.ReplaceAll(r.SQLRepr, "content.", alias+".")
		return r
	}
	switch r.Key {
	case "CreatedAt":
		r.SQLRepr = alias + ".created_at"
	case "UpdatedAt":
		r.SQLRepr = alias + ".updated_at"
	case "Name":
		r.SQLRepr = alias + ".name"
	case "Length":
		r.SQLRepr = alias + ".length"
	}
	return r
}
