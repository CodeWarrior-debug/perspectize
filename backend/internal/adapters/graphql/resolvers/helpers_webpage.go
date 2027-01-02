package resolvers

import (
	"github.com/CodeWarrior-debug/perspectize/backend/internal/adapters/graphql/model"
	"github.com/CodeWarrior-debug/perspectize/backend/internal/core/domain"
)

// webPageGridPayload is the trimmed webpage payload the grid reads, taken from the
// stored response already loaded with the row. A key the page never declared is
// null (missing is not a value); webPageRoles and labels are never null, [] when
// there are none.
func webPageGridPayload(response map[string]any) map[string]any {
	list := func(key string) []any {
		v, ok := response[key].([]any)
		if !ok || v == nil {
			return []any{}
		}
		return v
	}
	return map[string]any{
		"siteName":     response["siteName"],
		"domain":       response["domain"],
		"imageUrl":     response["imageUrl"],
		"faviconUrl":   response["faviconUrl"],
		"publishedAt":  response["publishedAt"],
		"author":       response["author"],
		"webPageRoles": list("webPageRoles"),
		"labels":       list("labels"),
	}
}

// websiteGridPayload is the same payload for a website, which has no publish date,
// author or roles of its own: those stay empty even if the site's root page declares them.
func websiteGridPayload(response map[string]any) map[string]any {
	payload := webPageGridPayload(response)
	payload["publishedAt"] = nil
	payload["author"] = nil
	payload["webPageRoles"] = []any{}
	return payload
}

// applyWebPageFilterInput copies the webpage-only filters from the request.
func applyWebPageFilterInput(in *model.ContentFilter, out *domain.ContentFilter) {
	out.WebPageRoles = in.WebPageRoles
	out.WebPageLabel = in.WebPageLabel
}
