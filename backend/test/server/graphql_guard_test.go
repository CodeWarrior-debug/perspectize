package server_test

import (
	"bytes"
	"encoding/json"
	"net/http"
	"net/http/httptest"
	"testing"

	"github.com/stretchr/testify/assert"
	"github.com/stretchr/testify/require"

	"github.com/CodeWarrior-debug/perspectize/backend/internal/server"
)

// The real GraphQL server refuses a nested relatedContent before any resolver
// runs. Deps is empty, so a resolver that ran would fail with a different error
// (a nil service), and the nesting message would not appear.
func TestNewGraphQLServer_RefusesNestedRelatedContentBeforeExecution(t *testing.T) {
	srv := httptest.NewServer(server.NewGraphQLServer(server.Deps{}))
	defer srv.Close()

	body, err := json.Marshal(map[string]string{
		"query": `{ contentByID(id: "5") { relatedContent { relatedContent { id } } } }`,
	})
	require.NoError(t, err)
	resp, err := http.Post(srv.URL, "application/json", bytes.NewReader(body))
	require.NoError(t, err)
	defer resp.Body.Close()

	var out struct {
		Data   json.RawMessage `json:"data"`
		Errors []struct {
			Message string `json:"message"`
		} `json:"errors"`
	}
	require.NoError(t, json.NewDecoder(resp.Body).Decode(&out))
	require.Len(t, out.Errors, 1)
	assert.Equal(t, "relatedContent cannot be nested inside relatedContent", out.Errors[0].Message)
	assert.Equal(t, "null", string(out.Data), "a refused operation returns no data")
}
