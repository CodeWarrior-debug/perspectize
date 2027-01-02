package roundtrips

import (
	"fmt"
	"testing"
	"time"

	"github.com/stretchr/testify/assert"
	"github.com/stretchr/testify/require"
)

const setImportItemLabelsMutation = `mutation($input: SetImportItemLabelsInput!) {
  setImportItemLabels(input: $input) { itemsUpdated pagesUpdated unknownExternalIds }
}`

const labelFilterQuery = `query($label: String!) {
  content(first: 10, filter: { webPageLabel: $label }) { items { id webPage } }
}`

// TestImportLabelsRoundTrips pins setImportItemLabels (one statement for the
// rows and their pages, whatever the number of entries) and a Library read
// filtered by label (one statement).
func TestImportLabelsRoundTrips(t *testing.T) {
	h := newHarness(t)
	_, token := adminUser(t, h, "imp-lbl")
	host := fmt.Sprintf("labels-rt-%d.test", time.Now().UnixNano())
	pageURL := "https://" + host + "/post"
	label := "Label " + host

	staged := h.gql(token, stageImportFromFileMutation, map[string]any{"input": map[string]any{
		"name": "Labels", "items": []map[string]any{{
			"externalId": "p1", "url": pageURL, "title": "Post", "position": 0, "facts": map[string]any{"kind": "PAGE"},
		}},
	}})
	job := decode[rtImportJob](t, staged, "stageImportFromFile")
	type createResult struct {
		Content struct {
			ID string `json:"id"`
		} `json:"content"`
	}
	created := h.gql(token, createFromWebPageMutation, map[string]any{"input": map[string]any{"url": pageURL}})
	pageID := decode[createResult](t, created, "createContentFromWebPage").Content.ID
	h.trackContent(pageID)
	h.warm(token)

	data := h.roundTrips(1, token, setImportItemLabelsMutation, map[string]any{"input": map[string]any{
		"sourceId": job.Sources[0].ID,
		"items": []map[string]any{
			{"externalId": "p1", "labels": []string{label}},
			{"externalId": "gone", "labels": []string{}},
		},
	}})
	type result struct {
		ItemsUpdated       int      `json:"itemsUpdated"`
		PagesUpdated       int      `json:"pagesUpdated"`
		UnknownExternalIDs []string `json:"unknownExternalIds"`
	}
	assert.Equal(t, result{ItemsUpdated: 1, PagesUpdated: 1, UnknownExternalIDs: []string{"gone"}},
		decode[result](t, data, "setImportItemLabels"))

	data = h.roundTrips(1, token, labelFilterQuery, map[string]any{"label": label})
	type page struct {
		Items []struct {
			ID      string         `json:"id"`
			WebPage map[string]any `json:"webPage"`
		} `json:"items"`
	}
	found := decode[page](t, data, "content")
	require.Len(t, found.Items, 1)
	assert.Equal(t, pageID, found.Items[0].ID)
	assert.Equal(t, []any{label}, found.Items[0].WebPage["labels"])
}
