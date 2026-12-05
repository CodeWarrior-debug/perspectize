package postgres

import (
	"context"
	"encoding/json"
	"fmt"
	"strconv"
	"strings"

	"github.com/CodeWarrior-debug/perspectize/backend/internal/core/domain"
)

// setItemLabelsSQL updates the staged rows and their pages in one statement. The
// input is one JSON array, so the statement is the same for any number of rows.
//
// Nothing is written when the import is closed, or when rows staging the same
// page ask for different labels. The job row is share-locked, so the import
// cannot be closed between that check and the write.
const setItemLabelsSQL = `
WITH input AS (
	SELECT x.external_id, x.labels
	FROM jsonb_to_recordset(CAST(? AS jsonb)) AS x(external_id text, labels jsonb)
), job AS (
	SELECT j.closed_at IS NULL AS open
	FROM import_job_sources AS s
	JOIN import_jobs AS j ON j.id = s.job_id
	WHERE s.id = ?
	FOR SHARE OF j
), targets AS (
	SELECT i.id, i.external_id, i.canonical_url, input.labels
	FROM import_job_items AS i
	JOIN input ON input.external_id = i.external_id
	WHERE i.source_id = ? AND EXISTS (SELECT 1 FROM job WHERE job.open)
), conflict AS (
	SELECT canonical_url
	FROM targets
	GROUP BY canonical_url
	HAVING count(DISTINCT labels) > 1
	ORDER BY canonical_url
	LIMIT 1
), items AS (
	UPDATE import_job_items AS i
	SET facts = CASE WHEN jsonb_array_length(t.labels) = 0
			THEN COALESCE(i.facts, '{}'::jsonb) - 'labels'
			ELSE jsonb_set(COALESCE(i.facts, '{}'::jsonb), '{labels}', t.labels) END,
		updated_at = now()
	FROM targets AS t
	WHERE i.id = t.id AND NOT EXISTS (SELECT 1 FROM conflict)
	RETURNING i.external_id, i.canonical_url, t.labels
), pages AS (
	UPDATE content AS c
	SET response = CASE WHEN jsonb_array_length(u.labels) = 0
			THEN c.response - 'labels'
			ELSE jsonb_set(COALESCE(c.response, '{}'::jsonb), '{labels}', u.labels) END,
		updated_at = now()
	FROM (SELECT DISTINCT canonical_url, labels FROM items) AS u
	WHERE c.url = u.canonical_url AND c.content_type = ?
	RETURNING c.id
)
SELECT
	(SELECT open FROM job) AS open,
	(SELECT jsonb_agg(t.external_id ORDER BY t.external_id)
		FROM targets AS t
		JOIN conflict USING (canonical_url)) AS conflicting,
	(SELECT count(*) FROM items) AS items_updated,
	(SELECT count(*) FROM pages) AS pages_updated,
	COALESCE((
		SELECT jsonb_agg(input.external_id)
		FROM input
		WHERE NOT EXISTS (SELECT 1 FROM items WHERE items.external_id = input.external_id)
	), '[]'::jsonb) AS unknown`

// conflictingLabelsError names rows that stage one page with different labels.
func conflictingLabelsError(ids []string) error {
	const shown = 5
	quoted := make([]string, 0, shown)
	for _, id := range ids[:min(len(ids), shown)] {
		quoted = append(quoted, strconv.Quote(id))
	}
	return fmt.Errorf("%w: %s are the same page, so they need the same labels",
		domain.ErrInvalidInput, strings.Join(quoted, ", "))
}

type itemLabelsRow struct {
	ExternalID string   `json:"external_id"`
	Labels     []string `json:"labels"`
}

// SetItemLabels sets labels on a source's staged rows and their pages (1 statement).
// A missing source is domain.ErrNotFound. A closed import, or rows of one page
// with different labels, is domain.ErrInvalidInput.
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
		Open         *bool // nil when there is no such source
		Conflicting  []byte
		ItemsUpdated int
		PagesUpdated int
		Unknown      []byte
	}
	err = r.db.WithContext(ctx).
		Raw(setItemLabelsSQL, string(input), sourceID, sourceID, contentTypeToDBValue(domain.ContentTypeWebPage)).
		Scan(&out).Error
	if err != nil {
		return none, fmt.Errorf("failed to set import labels: %w", err)
	}
	if out.Open == nil {
		return none, fmt.Errorf("%w: import source %d", domain.ErrNotFound, sourceID)
	}
	if !*out.Open {
		return none, fmt.Errorf("%w: this import is closed", domain.ErrInvalidInput)
	}
	if len(out.Conflicting) > 0 {
		var ids []string
		if err := json.Unmarshal(out.Conflicting, &ids); err != nil {
			return none, fmt.Errorf("failed to read conflicting ids: %w", err)
		}
		return none, conflictingLabelsError(ids)
	}
	result := domain.SetLabelsResult{ItemsUpdated: out.ItemsUpdated, PagesUpdated: out.PagesUpdated}
	if err := json.Unmarshal(out.Unknown, &result.UnknownExternalIDs); err != nil {
		return none, fmt.Errorf("failed to read unknown ids: %w", err)
	}
	return result, nil
}
