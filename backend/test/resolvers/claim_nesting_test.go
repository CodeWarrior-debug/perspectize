package resolvers_test

import (
	"context"
	"strings"
	"testing"

	"github.com/stretchr/testify/assert"
	"github.com/stretchr/testify/require"

	"github.com/CodeWarrior-debug/perspectize/backend/internal/core/domain"
)

const nestedRelatedMessage = "relatedContent cannot be nested inside relatedContent"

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

// Each rejected query must fail at the inner relatedContent with the nesting
// message, not succeed or fail some other way.
func TestRelatedContent_NestingIsRefused(t *testing.T) {
	cases := []struct {
		name  string
		query string
	}{
		{"direct nesting", `{ contentByID(id: "5") { relatedContent { relatedContent { id } } } }`},
		{"aliased nesting", `{ contentByID(id: "5") { x: relatedContent { y: relatedContent { id } } } }`},
		{"through parentContent", `{ contentByID(id: "5") { relatedContent { parentContent { relatedContent { id } } } } }`},
		{"through a fragment spread", `{ contentByID(id: "5") { relatedContent { ...F } } } fragment F on Content { relatedContent { id } }`},
	}
	for _, tc := range cases {
		t.Run(tc.name, func(t *testing.T) {
			server := setupTestServer(nestingRepo(), &mockYouTubeClient{})
			defer server.Close()

			result := executeGraphQL(t, server, tc.query)
			require.NotEmpty(t, result.Errors, "nested relatedContent must be refused")
			var found bool
			for _, e := range result.Errors {
				found = found || strings.Contains(e.Message, nestedRelatedMessage)
			}
			assert.True(t, found, "want the nesting message, got %+v", result.Errors)
		})
	}
}

// A single level, and two aliased siblings, are not nesting and must succeed.
func TestRelatedContent_SingleAndSiblingSelectionsAllowed(t *testing.T) {
	cases := []struct {
		name  string
		query string
	}{
		{"single level", `{ contentByID(id: "5") { relatedContent { id } } }`},
		{"two aliased siblings", `{ contentByID(id: "5") { a: relatedContent { id } b: relatedContent { id } } }`},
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
