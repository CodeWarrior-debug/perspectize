package resolvers

import (
	"github.com/CodeWarrior-debug/perspectize/backend/internal/adapters/graphql/generated"
	portservices "github.com/CodeWarrior-debug/perspectize/backend/internal/core/ports/services"
)

// This file serves as dependency injection for your app. It also holds the
// root resolver wiring (the Resolver struct, its constructor, and the
// generated.*Resolver getter methods) so that content.resolvers.go,
// perspective.resolvers.go, user.resolvers.go, and category.resolvers.go
// each contain only the field resolvers for their own domain.
//
// gqlgen recognizes existing implementations by receiver + method signature
// regardless of which file they live in, so this split survives
// `make graphql-gen`: newly added fields land as stubs in schema.resolvers.go
// (there is only one schema.graphql source file) and should be moved into
// the matching domain file above.

type Resolver struct {
	ContentService     portservices.ContentService
	UserService        portservices.UserService
	PerspectiveService portservices.PerspectiveService
	CategoryService    portservices.CategoryService
	UserTodoService    portservices.UserTodoService
	// ImportService is set after NewResolver by cmd/server (nil in tests that
	// don't exercise imports; the import resolvers then report "not configured").
	ImportService portservices.ImportService
	// SourceData backs purgeSourceData; set after NewResolver by cmd/server.
	SourceData portservices.SourceDataPurger
	// PerspectiveMetricsService backs contentMetrics; set after NewResolver by cmd/server.
	PerspectiveMetricsService portservices.PerspectiveMetricsService

	// Messaging feature dependencies.
	Messaging portservices.MessagingService
	Hub       portservices.MessageHub

	// Assistant is the in-app assistant (Jeeves). Nil when JEEVES_ENABLED is
	// off; the subscription then returns ErrAssistantDisabled. Set after
	// NewResolver by server.NewGraphQLServer, so existing callers and tests
	// are unaffected.
	Assistant portservices.AssistantService

	// ToolRunner runs the assistant's read-only tools for the browser's
	// own agent (WebMCP). Nil when WEBMCP_ENABLED is off.
	ToolRunner portservices.AssistantToolService
}

// NewResolver creates a new resolver with dependencies
func NewResolver(
	contentService portservices.ContentService,
	userService portservices.UserService,
	perspectiveService portservices.PerspectiveService,
	categoryService portservices.CategoryService,
	userTodoService portservices.UserTodoService,
	messagingService portservices.MessagingService,
	hub portservices.MessageHub,
) *Resolver {
	return &Resolver{
		ContentService:     contentService,
		UserService:        userService,
		PerspectiveService: perspectiveService,
		CategoryService:    categoryService,
		UserTodoService:    userTodoService,
		Messaging:          messagingService,
		Hub:                hub,
	}
}

// Content returns generated.ContentResolver implementation.
func (r *Resolver) Content() generated.ContentResolver { return &contentResolver{r} }

// Mutation returns generated.MutationResolver implementation.
func (r *Resolver) Mutation() generated.MutationResolver { return &mutationResolver{r} }

// Query returns generated.QueryResolver implementation.
func (r *Resolver) Query() generated.QueryResolver { return &queryResolver{r} }

// ImportJob returns generated.ImportJobResolver implementation.
func (r *Resolver) ImportJob() generated.ImportJobResolver { return &importJobResolver{r} }

// User returns generated.UserResolver implementation.
func (r *Resolver) User() generated.UserResolver { return &userResolver{r} }

type contentResolver struct{ *Resolver }
type mutationResolver struct{ *Resolver }
type queryResolver struct{ *Resolver }
type userResolver struct{ *Resolver }
type importJobResolver struct{ *Resolver }
