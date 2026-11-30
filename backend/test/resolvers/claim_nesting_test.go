package resolvers_test

import (
	"context"
	"strings"
	"testing"

	"github.com/stretchr/testify/assert"
	"github.com/stretchr/testify/require"

	"github.com/CodeWarrior-debug/perspectize/backend/internal/core/domain"
)

const (
	nestedRelatedMessage   = "relatedContent cannot be nested inside relatedContent"
	repeatedRelatedMessage = "relatedContent can be selected only once per item"
)

// nestingRepo: claim 5 links to content 7, and 7 has parent 8. A nested
// relatedContent or a parentContent hop can reach them.
func nestingRepo() *mockContentRepository {
	return &mockContentRepository{
		getByIDFn: func(ctx context.Context, id int) (*domain.Content, error) {
			switch id {
			case 5:
				return claimOwnedBy(5, 1, `{"relatedContentIds":[7]}`), nil
			case 7:
				child := plainContent(7, 2)
				parent := 8
				child.ParentContentID = &parent
				return child, nil
			case 8:
				return plainContent(8, 2), nil
			}
			return nil, domain.ErrNotFound
		},
	}
}

// Each rejected query must fail with the message for its rule, and the server
// must refuse it before any resolver runs.
func TestRelatedContent_RefusedSelections(t *testing.T) {
	cases := []struct {
		name  string
		query string
		want  string
	}{
		{"direct nesting", `{ contentByID(id: "5") { relatedContent { relatedContent { id } } } }`, nestedRelatedMessage},
		{"aliased nesting", `{ contentByID(id: "5") { x: relatedContent { y: relatedContent { id } } } }`, nestedRelatedMessage},
		{"through parentContent", `{ contentByID(id: "5") { relatedContent { parentContent { relatedContent { id } } } } }`, nestedRelatedMessage},
		{"through a fragment spread", `{ contentByID(id: "5") { relatedContent { ...F } } } fragment F on Content { relatedContent { id } }`, nestedRelatedMessage},
		{"through an inline fragment", `{ contentByID(id: "5") { relatedContent { ... on Content { relatedContent { id } } } } }`, nestedRelatedMessage},
		{"two aliased siblings", `{ contentByID(id: "5") { a: relatedContent { id } b: relatedContent { id } } }`, repeatedRelatedMessage},
		{"aliased sibling beside a plain one, inline fragment", `{ contentByID(id: "5") { relatedContent { id } ... on Content { x: relatedContent { id } } } }`, repeatedRelatedMessage},
		{"two keys split across fragment spreads", `{ contentByID(id: "5") { ...A ...B } } fragment A on Content { relatedContent { id } } fragment B on Content { x: relatedContent { id } }`, repeatedRelatedMessage},
		{"two keys through a fragment and a field", `{ contentByID(id: "5") { ...A relatedContent { id } } } fragment A on Content { x: relatedContent { id } }`, repeatedRelatedMessage},
	}
	for _, tc := range cases {
		t.Run(tc.name, func(t *testing.T) {
			server := setupTestServer(nestingRepo(), &mockYouTubeClient{})
			defer server.Close()

			result := executeGraphQL(t, server, tc.query)
			require.NotEmpty(t, result.Errors, "the selection must be refused")
			var found bool
			for _, e := range result.Errors {
				found = found || strings.Contains(e.Message, tc.want)
			}
			assert.True(t, found, "want %q, got %+v", tc.want, result.Errors)
		})
	}
}

// One key per item is allowed, however many times it is selected: a single
// level, the same plain key repeated (GraphQL merges it), and the same key
// spread across fragments.
func TestRelatedContent_SingleKeySelectionsAllowed(t *testing.T) {
	cases := []struct {
		name  string
		query string
	}{
		{"single level", `{ contentByID(id: "5") { relatedContent { id } } }`},
		{"same plain key repeated", `{ contentByID(id: "5") { relatedContent { id } relatedContent { id } } }`},
		{"same key in an inline fragment", `{ contentByID(id: "5") { relatedContent { id } ... on Content { relatedContent { id } } } }`},
		{"same key across two fragment spreads", `{ contentByID(id: "5") { ...A ...B } } fragment A on Content { relatedContent { id } } fragment B on Content { relatedContent { id } }`},
		{"one key on a parent and on a child item", `{ contentByID(id: "5") { relatedContent { id } parentContent { id relatedContent { id } } } }`},
	}
	for _, tc := range cases {
		t.Run(tc.name, func(t *testing.T) {
			server := setupTestServer(nestingRepo(), &mockYouTubeClient{})
			defer server.Close()

			result := executeGraphQL(t, server, tc.query)
			require.Empty(t, result.Errors)
		})
	}
}
