package openlibrary

import (
	"testing"

	"github.com/stretchr/testify/assert"
	"github.com/stretchr/testify/require"
)

// TestParseSearch_OnlyWorkKeysSurvive: a search doc whose key is an edition id
// (OL…M) is not a work and must not become a result with that key.
func TestParseSearch_OnlyWorkKeysSurvive(t *testing.T) {
	raw := []byte(`{"numFound":3,"docs":[
		{"key":"/works/OL23166W","title":"East of Eden"},
		{"key":"/works/OL20944919M","title":"East of Eden (edition)"},
		{"key":"/books/OL22640535M","title":"Edition key outside works"},
		{"key":"/works/OL1Wx","title":"Malformed work key"}
	]}`)

	page, err := parseSearch(raw, 1)
	require.NoError(t, err)

	var keys []string
	for _, item := range page.Items {
		keys = append(keys, item.WorkKey)
	}
	assert.Equal(t, []string{"OL23166W"}, keys)
}

// TestParseTrending_OnlyWorkKeysSurvive: the same rule applies to trending
// works, which share the search doc shape.
func TestParseTrending_OnlyWorkKeysSurvive(t *testing.T) {
	raw := []byte(`{"works":[
		{"key":"/works/OL20944919M","title":"Edition id"},
		{"key":"/works/OL23166W","title":"East of Eden"}
	]}`)

	page, err := parseTrending(raw, 1)
	require.NoError(t, err)

	var keys []string
	for _, item := range page.Items {
		keys = append(keys, item.WorkKey)
	}
	assert.Equal(t, []string{"OL23166W"}, keys)
}
