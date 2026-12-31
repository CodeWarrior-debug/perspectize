package postgres

import (
	"strings"

	"gorm.io/gorm"

	"github.com/CodeWarrior-debug/perspectize/backend/internal/core/domain"
)

// labelMatchSQL matches a webpage with any one label containing the pattern. A
// row whose labels key is missing or not an array has none.
const labelMatchSQL = `content_type = ? AND EXISTS (SELECT 1 FROM jsonb_array_elements_text(` +
	`CASE WHEN jsonb_typeof(response->'labels') = 'array' THEN response->'labels' ELSE '[]'::jsonb END` +
	`) AS l(label) WHERE l.label ILIKE ?)`

// likeLiteral escapes LIKE's wildcards, so what was typed is matched as typed.
var likeLiteral = strings.NewReplacer(`\`, `\\`, `%`, `\%`, `_`, `\_`)

// applyWebPageFilters adds the filters that only webpage rows can match.
func applyWebPageFilters(query *gorm.DB, f *domain.ContentFilter) *gorm.DB {
	query = applyWebPageRoleFilter(query, f.WebPageRoles)
	if f.WebPageLabel == nil || strings.TrimSpace(*f.WebPageLabel) == "" {
		return query
	}
	pattern := "%" + likeLiteral.Replace(strings.TrimSpace(*f.WebPageLabel)) + "%"
	return query.Where(labelMatchSQL, contentTypeToDBValue(domain.ContentTypeWebPage), pattern)
}
