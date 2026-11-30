package server_test

import (
	"bytes"
	"context"
	"encoding/json"
	"fmt"
	"net/http"
	"net/http/httptest"
	"strings"
	"testing"
	"time"

	"github.com/99designs/gqlgen/complexity"
	"github.com/99designs/gqlgen/graphql"
	"github.com/stretchr/testify/assert"
	"github.com/stretchr/testify/require"
	"github.com/vektah/gqlparser/v2"

	"github.com/CodeWarrior-debug/perspectize/backend/internal/adapters/graphql/generated"
	"github.com/CodeWarrior-debug/perspectize/backend/internal/server"
)

// complexityLimit is the limit the real server enforces (api.go).
const complexityLimit = 500

// costSchema is the executable schema with the same field prices as the server.
func costSchema() graphql.ExecutableSchema {
	cfg := generated.Config{}
	server.ApplyFieldComplexity(&cfg)
	return generated.NewExecutableSchema(cfg)
}

// queryCost is the complexity gqlgen assigns the operation in q.
func queryCost(es graphql.ExecutableSchema, q string) (int, error) {
	doc, errs := gqlparser.LoadQuery(es.Schema(), q)
	if len(errs) > 0 {
		return 0, errs
	}
	return complexity.Calculate(context.Background(), es, doc.Operations.ForName(""), nil), nil
}

func repeat(n int, piece string) string { return strings.Repeat(piece, n) }

// shapes that repeat one selection: copies under one object, or aliases of it.
func sameNameCopies(n int) string {
	return `{ contentByID(id: "5") { ` + repeat(n, `relatedContent { id } `) + `} }`
}

func aliasedCopies(n int) string {
	var b strings.Builder
	b.WriteString(`{ contentByID(id: "5") { `)
	for i := 0; i < n; i++ {
		fmt.Fprintf(&b, "r%d: relatedContent { id } ", i)
	}
	b.WriteString(`} }`)
	return b.String()
}

func rootAliases(n int) string {
	var b strings.Builder
	b.WriteString(`{ `)
	for i := 0; i < n; i++ {
		fmt.Fprintf(&b, "c%d: contentByID(id: \"5\") { relatedContent { id } } ", i)
	}
	b.WriteString(`}`)
	return b.String()
}

// largestPassing is the largest n for which shape(n) costs no more than the limit.
func largestPassing(t *testing.T, es graphql.ExecutableSchema, shape func(int) string) int {
	t.Helper()
	best := 0
	for n := 1; n <= 1000; n++ {
		cost, err := queryCost(es, shape(n))
		require.NoError(t, err)
		if cost > complexityLimit {
			break
		}
		best = n
	}
	return best
}

func TestRelatedContentCosts(t *testing.T) {
	es := costSchema()
	cases := []struct {
		name  string
		query string
		want  int
	}{
		// relatedContent { id } is 1 + 25*1 = 26; contentByID adds 1.
		{"single level", `{ contentByID(id: "5") { relatedContent { id } } }`, 27},
		// The outer item costs 1 + 25*26 = 651, past the limit on its own.
		{"nested", `{ contentByID(id: "5") { relatedContent { relatedContent { id } } } }`, 652},
		// Two aliased siblings are two fields: 2 * 26 + 1.
		{"two aliased siblings", `{ contentByID(id: "5") { a: relatedContent { id } b: relatedContent { id } } }`, 53},
	}
	for _, tc := range cases {
		t.Run(tc.name, func(t *testing.T) {
			cost, err := queryCost(es, tc.query)
			require.NoError(t, err)
			assert.Equal(t, tc.want, cost)
		})
	}
}

// A 100-item page selecting relatedContent. gqlgen does not multiply a list's
// child cost by its page size, so the cost is one item's.
func TestClaimPageCost(t *testing.T) {
	es := costSchema()
	q := `{ content(first: 100) { items { id name url contentType relatedContent { id name contentType url } } } }`
	cost, err := queryCost(es, q)
	require.NoError(t, err)
	t.Logf("100-item claim page with relatedContent {id name contentType url}: cost %d (limit %d)", cost, complexityLimit)
	assert.LessOrEqual(t, cost, complexityLimit)
}

// rootListAliases aliases a 100-item content page that selects relatedContent.
func rootListAliases(n int) string {
	var b strings.Builder
	b.WriteString(`{ `)
	for i := 0; i < n; i++ {
		fmt.Fprintf(&b, "p%d: content(first: 100) { items { id relatedContent { id } } } ", i)
	}
	b.WriteString(`}`)
	return b.String()
}

func TestMergedAndAliasedCopiesLimit(t *testing.T) {
	es := costSchema()
	same := largestPassing(t, es, sameNameCopies)
	aliased := largestPassing(t, es, aliasedCopies)
	roots := largestPassing(t, es, rootAliases)
	pages := largestPassing(t, es, rootListAliases)
	t.Logf("largest passing copies: same-name %d, aliased %d, root aliases %d, root list aliases %d", same, aliased, roots, pages)
	// Each relatedContent returns up to MaxClaimRelatedItems (50) items. Same-name
	// copies merge into one field at execution, so their real object count is one
	// field's, not copies * 50; the cost overcharges them. Aliases and root
	// aliases each execute, so they multiply. A root list alias returns 100 items
	// and each item's relatedContent up to 50.
	t.Logf("worst-case related objects: same-name %d (merged, executes once), aliased %d, root aliases %d, root list aliases %d",
		50, aliased*50, roots*50, pages*100*50)
	assert.Positive(t, same)
	assert.Positive(t, aliased)
	assert.Positive(t, roots)
	assert.Positive(t, pages)
}

// postGraphQL sends q to the real server and decodes the response.
func postGraphQL(t *testing.T, srv *httptest.Server, q string) (errMsgs []string, data string) {
	t.Helper()
	body, err := json.Marshal(map[string]string{"query": q})
	require.NoError(t, err)
	client := &http.Client{Timeout: 15 * time.Second}
	resp, err := client.Post(srv.URL, "application/json", bytes.NewReader(body))
	require.NoError(t, err)
	defer resp.Body.Close()
	var out struct {
		Data   json.RawMessage `json:"data"`
		Errors []struct {
			Message string `json:"message"`
		} `json:"errors"`
	}
	require.NoError(t, json.NewDecoder(resp.Body).Decode(&out))
	for _, e := range out.Errors {
		errMsgs = append(errMsgs, e.Message)
	}
	return errMsgs, string(out.Data)
}

func TestRealServerComplexityRefusals(t *testing.T) {
	srv := httptest.NewServer(server.NewGraphQLServer(server.Deps{}))
	defer srv.Close()

	cases := []struct {
		name  string
		query string
	}{
		{"nested relatedContent", `{ contentByID(id: "5") { relatedContent { relatedContent { id } } } }`},
		{"same-name copies past the limit", sameNameCopies(largestPassingSameName(t) + 1)},
		{"aliased copies past the limit", aliasedCopies(largestPassingAliased(t) + 1)},
		{"root aliases past the limit", rootAliases(largestPassingRoots(t) + 1)},
	}
	for _, tc := range cases {
		t.Run(tc.name, func(t *testing.T) {
			msgs, _ := postGraphQL(t, srv, tc.query)
			require.NotEmpty(t, msgs)
			assert.True(t, strings.Contains(msgs[0], "exceeds the limit of 500"), "got %v", msgs)
		})
	}
}

func largestPassingSameName(t *testing.T) int {
	return largestPassing(t, costSchema(), sameNameCopies)
}

func largestPassingAliased(t *testing.T) int {
	return largestPassing(t, costSchema(), aliasedCopies)
}

func largestPassingRoots(t *testing.T) int {
	return largestPassing(t, costSchema(), rootAliases)
}

// A chain of fragments, each spread twice, under __schema. The complexity pass
// skips __Schema subtrees, so the deep chain must not stall the request.
// fragmentChain builds the operation head (a selection that spreads F0), then
// fragments F0..F(depth-1), each spreading the next twice.
func fragmentChain(depth int, head string) string {
	var b strings.Builder
	fmt.Fprintf(&b, "{ %s }\n", head)
	for i := 0; i < depth; i++ {
		fmt.Fprintf(&b, "fragment F%d on __Type { fields(includeDeprecated: true) { type { ...F%d ...F%d } } }\n", i, i+1, i+1)
	}
	fmt.Fprintf(&b, "fragment F%d on __Type { name }\n", depth)
	return b.String()
}

func TestRealServerDeepFragmentChainReturnsQuickly(t *testing.T) {
	srv := httptest.NewServer(server.NewGraphQLServer(server.Deps{}))
	defer srv.Close()

	for _, q := range []string{
		fragmentChain(30, "__schema { queryType { ...F0 } }"),
		fragmentChain(25, "__type(name: \"Query\") { ...F0 }"),
	} {
		start := time.Now()
		msgs, _ := postGraphQL(t, srv, q)
		elapsed := time.Since(start)
		t.Logf("deep fragment chain under __schema answered in %s with errors %q", elapsed, msgs)
		assert.Less(t, elapsed, 5*time.Second)
	}
}

// contentFragmentChain doubles spreads through Content.parentContent, a
// non-introspection path. Its complexity is computed before the limit check.
func contentFragmentChain(depth int) string {
	var b strings.Builder
	b.WriteString("{ contentByID(id: \"5\") { ...F0 } }\n")
	for i := 0; i < depth; i++ {
		fmt.Fprintf(&b, "fragment F%d on Content { parentContent { ...F%d ...F%d } }\n", i, i+1, i+1)
	}
	fmt.Fprintf(&b, "fragment F%d on Content { id }\n", depth)
	return b.String()
}

// TestComplexityOnDoubledContentFragments logs how the request time grows with
// the depth of a doubled-spread chain. It does not assert a time.
func TestComplexityOnDoubledContentFragments(t *testing.T) {
	srv := httptest.NewServer(server.NewGraphQLServer(server.Deps{}))
	defer srv.Close()
	for _, depth := range []int{10, 14, 18} {
		start := time.Now()
		msgs, _ := postGraphQL(t, srv, contentFragmentChain(depth))
		t.Logf("doubled Content fragment chain depth %d answered in %s with errors %q", depth, time.Since(start), msgs)
	}
}
