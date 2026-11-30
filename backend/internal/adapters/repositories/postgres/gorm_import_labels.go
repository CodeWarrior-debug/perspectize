package postgres

import (
	"context"
	"encoding/json"
	"fmt"

	"github.com/CodeWarrior-debug/perspectize/backend/internal/core/domain"
)

// setItemLabelsSQL updates the staged rows and their pages in one statement. The
// input is one JSON array, so the statement is the same for any number of rows.
const setItemLabelsSQL = `
WITH input AS (
	SELECT x.external_id, x.labels
	FROM jsonb_to_recordset(CAST(? AS jsonb)) AS x(external_id text, labels jsonb)
), items AS (
	UPDATE import_job_items AS i
	SET facts = CASE WHEN jsonb_array_length(input.labels) = 0
			THEN COALESCE(i.facts, '{}'::jsonb) - 'labels'
			ELSE jsonb_set(COALESCE(i.facts, '{}'::jsonb), '{labels}', input.labels) END,
		updated_at = now()
	FROM input
	WHERE i.source_id = ? AND i.external_id = input.external_id
	RETURNING i.external_id, i.canonical_url, input.labels
), pages AS (
	UPDATE content AS c
	SET response = CASE WHEN jsonb_array_length(items.labels) = 0
			THEN c.response - 'labels'
			ELSE jsonb_set(COALESCE(c.response, '{}'::jsonb), '{labels}', items.labels) END,
		updated_at = now()
	FROM items
	WHERE c.url = items.canonical_url AND c.content_type = ?
	RETURNING c.id
)
SELECT
	(SELECT count(*) FROM items) AS items_updated,
	(SELECT count(*) FROM pages) AS pages_updated,
	COALESCE((
		SELECT jsonb_agg(input.external_id)
		FROM input
		WHERE NOT EXISTS (SELECT 1 FROM items WHERE items.external_id = input.external_id)
	), '[]'::jsonb) AS unknown`

type itemLabelsRow struct {
	ExternalID string   `json:"external_id"`
	Labels     []string `json:"labels"`
}

// SetItemLabels sets labels on a source's staged rows and their pages (1 statement).
func (r *GormImportJobRepository) SetItemLabels(ctx context.Context, sourceID int, items []domain.ItemLabels) (domain.SetLabelsResult, error) {
	var none domain.SetLabelsResult
	if len(items) == 0 {
		return none, nil
	}
	rows := make([]itemLabelsRow, len(items))
	for i, it := range items {
		labels := it.Labels
		if labels == nil {
			labels = []string{}
		}
		rows[i] = itemLabelsRow{ExternalID: it.ExternalID, Labels: labels}
	}
	input, err := json.Marshal(rows)
	if err != nil {
		return none, fmt.Errorf("failed to encode labels: %w", err)
	}

	var out struct {
		ItemsUpdated int
		PagesUpdated int
		Unknown      []byte
	}
	err = r.db.WithContext(ctx).
		Raw(setItemLabelsSQL, string(input), sourceID, contentTypeToDBValue(domain.ContentTypeWebPage)).
		Scan(&out).Error
	if err != nil {
		return none, fmt.Errorf("failed to set import labels: %w", err)
	}
	result := domain.SetLabelsResult{ItemsUpdated: out.ItemsUpdated, PagesUpdated: out.PagesUpdated}
	if err := json.Unmarshal(out.Unknown, &result.UnknownExternalIDs); err != nil {
		return none, fmt.Errorf("failed to read unknown ids: %w", err)
	}
	return result, nil
}
