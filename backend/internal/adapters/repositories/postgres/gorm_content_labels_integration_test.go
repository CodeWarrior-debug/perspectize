package postgres

// Run against the local throwaway testdb only; see gorm_import_job_integration_test.go.

import (
	"fmt"
	"testing"

	"github.com/stretchr/testify/assert"
	"github.com/stretchr/testify/require"

	"github.com/CodeWarrior-debug/perspectize/backend/internal/core/domain"
)

func TestImportJobIntegration_FilterByWebPageLabel(t *testing.T) {
	f := newImportJobFixture(t)
	insert := func(name, contentType, response string) {
		require.NoError(t, f.db.Exec(
			`INSERT INTO content (name, url, content_type, added_by_user_id, response) VALUES (?, ?, ?, ?, ?::jsonb)`,
			name, fmt.Sprintf("https://l.example/%d/%s", f.salt, name), contentType, f.admin, response).Error)
	}
	insert("history", "web_page", `{"labels":["Family","History"]}`)
	insert("percent", "web_page", `{"labels":["100% True"]}`)
	insert("none", "web_page", `{}`)
	insert("bad", "web_page", `{"labels":"History"}`)

	names := func(label string) []string {
		var out []string
		query := f.db.Table("content").Select("name").Where("added_by_user_id = ?", f.admin)
		require.NoError(t, applyWebPageFilters(query, &domain.ContentFilter{WebPageLabel: &label}).Order("name").Scan(&out).Error)
		return out
	}

	assert.Equal(t, []string{"history"}, names("histo"))
	assert.Equal(t, []string{"percent"}, names("%"), "a typed % is literal")
	assert.Empty(t, names("_amily"), "a typed _ is literal")
	assert.Len(t, names("  "), 4, "a blank filter adds no condition")
}
