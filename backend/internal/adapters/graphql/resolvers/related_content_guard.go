package resolvers

// Operation guard for relatedContent. A claim's relatedContent is a list, and
// each item can reach another list, so a nested or repeated selection multiplies
// the response. The guard runs once per operation, before execution. It walks the
// operation's selection sets with fragment spreads and inline fragments expanded,
// and memoises each fragment, so a shared fragment is expanded once.

import (
	"context"

	"github.com/99designs/gqlgen/graphql"
	"github.com/vektah/gqlparser/v2/ast"
	"github.com/vektah/gqlparser/v2/gqlerror"
)

const (
	relatedContentField = "relatedContent"

	// nestedRelatedMessage is the client message for a relatedContent selected
	// anywhere under another relatedContent.
	nestedRelatedMessage = "relatedContent cannot be nested inside relatedContent"
	// repeatedRelatedMessage is the client message for two response keys of
	// relatedContent in one selection set.
	repeatedRelatedMessage = "relatedContent can be selected only once per item"
)

// RelatedContentGuard refuses an operation that nests relatedContent inside
// relatedContent, or that selects more than one response key for relatedContent
// in the same flattened selection set. Repeating one key is allowed: GraphQL
// merges it into a single field.
type RelatedContentGuard struct{}

var _ interface {
	graphql.HandlerExtension
	graphql.OperationContextMutator
} = RelatedContentGuard{}

// ExtensionName implements graphql.HandlerExtension.
func (RelatedContentGuard) ExtensionName() string { return "RelatedContentGuard" }

// Validate implements graphql.HandlerExtension. The guard reads only the document.
func (RelatedContentGuard) Validate(graphql.ExecutableSchema) error { return nil }

// MutateOperationContext walks the operation and refuses it on the first rule it breaks.
func (RelatedContentGuard) MutateOperationContext(_ context.Context, opCtx *graphql.OperationContext) *gqlerror.Error {
	op := opCtx.Doc.Operations.ForName(opCtx.OperationName)
	if op == nil {
		return nil
	}
	w := relatedWalk{
		doc:       opCtx.Doc,
		fragments: map[string][]*ast.Field{},
		visited:   map[relatedVisit]bool{},
	}
	return w.walkSet(op.SelectionSet, false)
}

// relatedWalk holds the memo tables for one operation.
type relatedWalk struct {
	doc *ast.QueryDocument
	// fragments maps a fragment name to the fields it selects, flattened.
	fragments map[string][]*ast.Field
	// visited records fields already walked, and whether they sit under relatedContent.
	visited map[relatedVisit]bool
}

type relatedVisit struct {
	field  *ast.Field
	inside bool
}

// walkSet checks one object's selection set. inside reports whether the set sits
// under a relatedContent field.
func (w *relatedWalk) walkSet(set ast.SelectionSet, inside bool) *gqlerror.Error {
	fields := w.flatten(set)
	keys := map[string]bool{}
	for _, f := range fields {
		if f.Name != relatedContentField {
			continue
		}
		if inside {
			return &gqlerror.Error{Message: nestedRelatedMessage}
		}
		keys[responseKey(f)] = true
		if len(keys) > 1 {
			return &gqlerror.Error{Message: repeatedRelatedMessage}
		}
	}
	for _, f := range fields {
		if err := w.walkField(f, inside || f.Name == relatedContentField); err != nil {
			return err
		}
	}
	return nil
}

// walkField walks the selection set under one field, once per inside value.
func (w *relatedWalk) walkField(f *ast.Field, inside bool) *gqlerror.Error {
	key := relatedVisit{field: f, inside: inside}
	if w.visited[key] {
		return nil
	}
	w.visited[key] = true
	return w.walkSet(f.SelectionSet, inside)
}

// flatten returns the fields a selection set selects, with inline fragments and
// fragment spreads expanded. The result is a new slice.
func (w *relatedWalk) flatten(set ast.SelectionSet) []*ast.Field {
	var out []*ast.Field
	for _, sel := range set {
		switch s := sel.(type) {
		case *ast.Field:
			out = append(out, s)
		case *ast.InlineFragment:
			out = append(out, w.flatten(s.SelectionSet)...)
		case *ast.FragmentSpread:
			out = append(out, w.fragmentFields(s.Name)...)
		}
	}
	return out
}

// fragmentFields returns the flattened fields of a named fragment, expanding it
// once. Validation refuses fragment cycles before the guard runs; the placeholder
// set first only keeps a cycle from recursing forever.
func (w *relatedWalk) fragmentFields(name string) []*ast.Field {
	if fields, ok := w.fragments[name]; ok {
		return fields
	}
	w.fragments[name] = nil
	def := w.doc.Fragments.ForName(name)
	if def == nil {
		return nil
	}
	fields := w.flatten(def.SelectionSet)
	w.fragments[name] = fields
	return fields
}

// responseKey is the key a field's value is returned under: its alias, or its name.
func responseKey(f *ast.Field) string {
	if f.Alias != "" {
		return f.Alias
	}
	return f.Name
}
