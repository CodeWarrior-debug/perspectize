// Package server assembles the GraphQL API handler — the gqlgen server and the
// HTTP middleware chain in front of it — so cmd/server and the request-level
// tests (test/roundtrips) run exactly the same stack.
package server

import (
	"context"
	"net/http"
	"strings"
	"time"

	"github.com/99designs/gqlgen/graphql"
	"github.com/99designs/gqlgen/graphql/handler"
	"github.com/99designs/gqlgen/graphql/handler/extension"
	"github.com/99designs/gqlgen/graphql/handler/lru"
	"github.com/99designs/gqlgen/graphql/handler/transport"
	coderws "github.com/coder/websocket"
	"github.com/go-chi/chi/v5/middleware"
	"github.com/go-chi/cors"
	"github.com/ravilushqa/otelgqlgen"
	"github.com/vektah/gqlparser/v2/ast"

	"github.com/CodeWarrior-debug/perspectize/backend/internal/adapters/auth"
	graphqldl "github.com/CodeWarrior-debug/perspectize/backend/internal/adapters/graphql/dataloader"
	"github.com/CodeWarrior-debug/perspectize/backend/internal/adapters/graphql/directives"
	"github.com/CodeWarrior-debug/perspectize/backend/internal/adapters/graphql/generated"
	"github.com/CodeWarrior-debug/perspectize/backend/internal/adapters/graphql/resolvers"
	"github.com/CodeWarrior-debug/perspectize/backend/internal/adapters/realtime"
	apimw "github.com/CodeWarrior-debug/perspectize/backend/internal/adapters/web/middleware"
	"github.com/CodeWarrior-debug/perspectize/backend/internal/core/ports/repositories"
	portservices "github.com/CodeWarrior-debug/perspectize/backend/internal/core/ports/services"
	gqltiming "github.com/CodeWarrior-debug/perspectize/backend/pkg/graphql"
	perfmw "github.com/CodeWarrior-debug/perspectize/backend/pkg/middleware"
	"github.com/CodeWarrior-debug/perspectize/backend/pkg/telemetry"
)

// Deps is everything the API handler needs. Construction of the services and
// repositories (and background workers) stays with the caller.
type Deps struct {
	ContentService     portservices.ContentService
	UserService        portservices.UserService
	PerspectiveService portservices.PerspectiveService
	CategoryService    portservices.CategoryService
	UserTodoService    portservices.UserTodoService
	MessagingService   portservices.MessagingService
	// ImportService is optional; nil leaves the import queries reporting "not configured".
	ImportService portservices.ImportService
	// SourceData is optional; nil leaves purgeSourceData reporting "not configured".
	SourceData portservices.SourceDataPurger
	// PerspectiveMetricsService is optional; nil leaves contentMetrics reporting "not configured".
	PerspectiveMetricsService portservices.PerspectiveMetricsService

	Identity   portservices.IdentityResolver
	ThreadRepo repositories.MessageThreadRepository

	Hub      *realtime.Hub
	Presence *realtime.PresenceTracker

	// Assistant is optional (the in-app assistant, Jeeves); nil when
	// JEEVES_ENABLED is off, and the assistantReply subscription then reports
	// it as disabled.
	Assistant portservices.AssistantService

	// ToolRunner is optional; nil unless WEBMCP_ENABLED is on. It runs the
	// assistant's read-only tools for the browser's own agent (WebMCP).
	ToolRunner portservices.AssistantToolService

	// TokenVerifier is shared by the HTTP middleware and the WebSocket
	// InitFunc so both transports resolve identities identically.
	TokenVerifier portservices.TokenVerifier

	CORSOrigins         []string
	RateLimitPerMin     int
	EnableIntrospection bool
}

// NewGraphQLServer builds the gqlgen server with directives, transports and
// extensions wired.
func NewGraphQLServer(d Deps) *handler.Server {
	resolver := resolvers.NewResolver(
		d.ContentService, d.UserService, d.PerspectiveService, d.CategoryService,
		d.UserTodoService, d.MessagingService, d.Hub,
	)
	resolver.ImportService = d.ImportService
	resolver.SourceData = d.SourceData
	resolver.PerspectiveMetricsService = d.PerspectiveMetricsService
	resolver.Assistant = d.Assistant
	resolver.ToolRunner = d.ToolRunner
	directiveRoot := directives.NewDirectiveRoot(d.ContentService, d.PerspectiveService)
	gqlConfig := generated.Config{
		Resolvers: resolver,
		Directives: generated.DirectiveRoot{
			Auth:  directiveRoot.Auth,
			Owner: directiveRoot.Owner,
		},
	}
	srv := handler.New(generated.NewExecutableSchema(gqlConfig))
	srv.AddTransport(transport.Options{})
	// WebSocket transport for GraphQL subscriptions. InitFunc authenticates the
	// connection from the graphql-ws connection_init payload, then starts a
	// presence session that marks the user ONLINE for the life of the socket
	// and OFFLINE a grace period after the last one closes. WithLiveness closes
	// a socket whose client stops answering pings, so a vanished browser ends
	// its session too.
	srv.AddTransport(WithLiveness(transport.Websocket{
		// gqlgen v0.17.95's default WebsocketImplementation (coder/websocket)
		// rejects cross-origin upgrades unless told otherwise. Reuse the
		// configured CORS allowlist instead of same-origin-only.
		Implementation:        coderWebsocketImplementationFor(d.CORSOrigins),
		KeepAlivePingInterval: 10 * time.Second,
		InitFunc: func(ctx context.Context, initPayload transport.InitPayload) (context.Context, *transport.InitPayload, error) {
			// Browsers can't set custom headers on a WebSocket upgrade, so the
			// frontend sends its version/platform in connection_init instead.
			// Normalize through the same bounded sets as the HTTP ClientInfo
			// middleware and store them so subscription operations see them.
			// (No span attrs here: the HTTP tracing wrapper skips WS handshakes,
			// so there is no active span on this context.)
			clientVersion, clientPlatform := perfmw.NormalizeClientInfo(
				initPayload.GetString("clientVersion"),
				initPayload.GetString("clientPlatform"),
			)
			ctx = perfmw.WithClientInfo(ctx, clientVersion, clientPlatform)

			token := initPayload.Authorization()
			if token == "" {
				if v, ok := initPayload["authToken"].(string); ok {
					token = v
				}
			}
			token = strings.TrimPrefix(token, "Bearer ")
			authUser, err := AuthenticateWebSocket(ctx, token, d.TokenVerifier, d.Identity)
			if err != nil {
				return ctx, nil, err
			}
			go realtime.RunPresenceSession(ctx, d.Presence, d.Hub, d.ThreadRepo, authUser.ID, realtime.DefaultPresenceConfig())
			return auth.WithAuthenticatedUser(ctx, authUser), &initPayload, nil
		},
	}, WebsocketPingPongInterval))
	srv.AddTransport(transport.GET{})
	srv.AddTransport(transport.POST{})
	srv.AddTransport(transport.MultipartForm{})
	srv.SetQueryCache(lru.New[*ast.QueryDocument](1000))
	srv.Use(extension.AutomaticPersistedQuery{
		Cache: lru.New[string](100),
	})
	// C-04: Query complexity limit — reject expensive queries
	srv.Use(extension.FixedComplexityLimit(500))
	// C-10: Enable introspection only in non-production
	if d.EnableIntrospection {
		srv.Use(extension.Introspection{})
	}
	InstrumentGraphQL(srv)
	srv.AroundOperations(OperationMetrics())
	return srv
}

// Middleware returns the API middleware stack, outermost first. Order
// matters: CORS wraps the rate limiter so a 429 still carries
// Access-Control-Allow-Origin (otherwise the browser reports it as a CORS
// error), and the rate limiter runs before auth to prevent DoS. Preflight
// OPTIONS requests are answered by the CORS handler and so never reach the
// rate limiter.
func Middleware(d Deps) []func(http.Handler) http.Handler {
	return []func(http.Handler) http.Handler{
		middleware.RequestID,
		middleware.RealIP,
		perfmw.ClientInfo,                        // tags every request (even unauthenticated/rate-limited) with client.version/platform
		cors.Handler(CORSOptions(d.CORSOrigins)), // C-05: CORS restricted to config origins; before the limiter so 429s carry CORS headers
		TimingAllowOrigin(d.CORSOrigins),         // same origins as CORS; before the limiter so a 429's timing and size are still reported
		apimw.GlobalRateLimit(d.RateLimitPerMin), // H-11: rate limiting before auth
		apimw.SecureHeaders(),                    // M-14: security headers (HSTS, X-Content-Type-Options, X-Frame-Options)
		apimw.ContentTypeValidation,              // M-15: CSRF protection via Content-Type
		auth.Middleware(d.Identity, d.TokenVerifier),
		// per-request GraphQL dataloaders (batches Content.primaryCategory,
		// Content.perspectiveCount/averageRating, users, thread stats)
		graphqldl.Middleware(graphqldl.Services{
			Category:    d.CategoryService,
			Perspective: d.PerspectiveService,
			User:        d.UserService,
			Content:     d.ContentService,
			Messaging:   d.MessagingService,
			UserTodo:    d.UserTodoService,
			ImportJob:   d.ImportService,
		}),
		perfmw.RequestTimer, // structured request timing (replaces chi Logger)
		perfmw.Recoverer,    // structured panic recovery (JSON via slog)
	}
}

// CORSOptions builds the CORS configuration for the given allowlist of
// origins. AllowedHeaders includes the W3C trace context headers
// (traceparent/tracestate) and the client identity headers
// (X-Client-Version/X-Client-Platform) so browser preflight doesn't reject
// requests carrying them.
func CORSOptions(origins []string) cors.Options {
	return cors.Options{
		AllowedOrigins: origins,
		AllowedMethods: []string{"GET", "POST", "OPTIONS"},
		AllowedHeaders: []string{
			"Content-Type",
			"Authorization",
			"traceparent",
			"tracestate",
			"X-Client-Version",
			"X-Client-Platform",
		},
		AllowCredentials: true,
		MaxAge:           300,
	}
}

// InstrumentGraphQL registers otelgqlgen on srv so every operation gets a
// span, and every field with a real resolver gets a child span
// (fc.IsResolver — trivial struct-field reads on batched/dataloaded types
// like Content.primaryCategory don't get their own span, which keeps list
// queries from ballooning into hundreds of spans). Variables are never
// recorded (WithoutVariables). Must run before srv.AroundOperations(...) so
// the operation span is already in context for OperationMetrics.
func InstrumentGraphQL(srv *handler.Server) {
	srv.Use(otelgqlgen.Middleware(
		otelgqlgen.WithoutVariables(),
		otelgqlgen.WithCreateSpanFromFields(func(fc *graphql.FieldContext) bool {
			return fc.IsResolver
		}),
	))
}

// maxOperationNames caps distinct graphql.operation.name values on the
// operation histogram (spec cardinality budget); extras report as "other".
const maxOperationNames = 200

// OperationMetrics builds the per-operation latency/error histogram
// middleware against the global Meter (delegates once telemetry.Setup
// installs a real MeterProvider).
func OperationMetrics() graphql.OperationMiddleware {
	return gqltiming.OperationMetrics(
		telemetry.Meter(),
		telemetry.NewBoundedSet(maxOperationNames, telemetry.OperationNamePattern),
	)
}

// coderWebsocketImplementationFor builds the coder/websocket-backed
// implementation gqlgen's transport.Websocket uses, honoring the same CORS
// allowlist as the HTTP transport. A bare "*" (the configured allow-all case)
// maps to InsecureSkipVerify, since coder/websocket's OriginPatterns
// deliberately doesn't accept "*" as a pattern (it wants InsecureSkipVerify
// used explicitly instead, to make an intentionally-open policy visible in
// the code). Anything else is passed through as an OriginPatterns entry —
// each pattern already matches "scheme://host" when it contains "://", which
// is exactly the shape our configured origins are in. The InitFunc still
// requires a valid token before any data flows regardless of origin.
func coderWebsocketImplementationFor(allowedOrigins []string) transport.CoderWebsocketImplementation {
	opts := coderws.AcceptOptions{}
	for _, allowed := range allowedOrigins {
		if allowed == "*" {
			opts.InsecureSkipVerify = true
			opts.OriginPatterns = nil
			break
		}
		opts.OriginPatterns = append(opts.OriginPatterns, allowed)
	}
	return transport.CoderWebsocketImplementation{AcceptOptions: opts}
}
