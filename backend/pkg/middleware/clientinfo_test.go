package middleware_test

import (
	"context"
	"net/http"
	"net/http/httptest"
	"strings"
	"testing"

	"github.com/stretchr/testify/assert"
	"github.com/stretchr/testify/require"
	"go.opentelemetry.io/otel/sdk/trace"
	"go.opentelemetry.io/otel/sdk/trace/tracetest"

	"github.com/CodeWarrior-debug/perspectize/backend/pkg/middleware"
)

func TestClientInfo_HeadersPropagateToContext(t *testing.T) {
	var gotVersion, gotPlatform string
	next := http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		gotVersion, gotPlatform = middleware.ClientInfoFrom(r.Context())
		w.WriteHeader(http.StatusOK)
	})

	req := httptest.NewRequest(http.MethodGet, "/test", nil)
	req.Header.Set("X-Client-Version", "1.2.3")
	req.Header.Set("X-Client-Platform", "ios")
	rec := httptest.NewRecorder()

	middleware.ClientInfo(next).ServeHTTP(rec, req)

	assert.Equal(t, "1.2.3", gotVersion)
	assert.Equal(t, "ios", gotPlatform)
}

func TestClientInfo_MissingHeaders_BecomeUnknown(t *testing.T) {
	var gotVersion, gotPlatform string
	next := http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		gotVersion, gotPlatform = middleware.ClientInfoFrom(r.Context())
	})

	req := httptest.NewRequest(http.MethodGet, "/test", nil)
	rec := httptest.NewRecorder()

	middleware.ClientInfo(next).ServeHTTP(rec, req)

	assert.Equal(t, "unknown", gotVersion)
	assert.Equal(t, "unknown", gotPlatform)
}

func TestClientInfoFrom_NoMiddleware_ReturnsUnknown(t *testing.T) {
	version, platform := middleware.ClientInfoFrom(httptest.NewRequest(http.MethodGet, "/", nil).Context())
	assert.Equal(t, "unknown", version)
	assert.Equal(t, "unknown", platform)
}

func TestClientInfo_GarbageVersion_BecomesOther(t *testing.T) {
	var gotVersion string
	next := http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		gotVersion, _ = middleware.ClientInfoFrom(r.Context())
	})

	req := httptest.NewRequest(http.MethodGet, "/test", nil)
	req.Header.Set("X-Client-Version", "not a version!! ??")
	rec := httptest.NewRecorder()

	middleware.ClientInfo(next).ServeHTTP(rec, req)

	assert.Equal(t, "other", gotVersion)
}

func TestClientInfo_HugeHeader_BecomesOtherWithoutPanic(t *testing.T) {
	var gotVersion string
	next := http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		gotVersion, _ = middleware.ClientInfoFrom(r.Context())
	})

	req := httptest.NewRequest(http.MethodGet, "/test", nil)
	req.Header.Set("X-Client-Version", strings.Repeat("a", 10000))
	rec := httptest.NewRecorder()

	assert.NotPanics(t, func() {
		middleware.ClientInfo(next).ServeHTTP(rec, req)
	})
	assert.Equal(t, "other", gotVersion)
}

func TestClientInfo_SetsSpanAttributes(t *testing.T) {
	recorder := tracetest.NewSpanRecorder()
	tp := trace.NewTracerProvider(trace.WithSpanProcessor(recorder))
	tracer := tp.Tracer("test")

	next := http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {})

	req := httptest.NewRequest(http.MethodGet, "/test", nil)
	req.Header.Set("X-Client-Version", "2.0.0")
	req.Header.Set("X-Client-Platform", "android")
	rec := httptest.NewRecorder()

	ctx, span := tracer.Start(req.Context(), "test-span")
	req = req.WithContext(ctx)

	middleware.ClientInfo(next).ServeHTTP(rec, req)
	span.End()

	spans := recorder.Ended()
	require.Len(t, spans, 1)

	attrs := spans[0].Attributes()
	var gotVersion, gotPlatform string
	for _, a := range attrs {
		switch a.Key {
		case "client.version":
			gotVersion = a.Value.AsString()
		case "client.platform":
			gotPlatform = a.Value.AsString()
		}
	}
	assert.Equal(t, "2.0.0", gotVersion)
	assert.Equal(t, "android", gotPlatform)
}

func TestNormalizeClientInfo_ValidValuesPassThrough(t *testing.T) {
	version, platform := middleware.NormalizeClientInfo("1.4.2", "ios")
	assert.Equal(t, "1.4.2", version)
	assert.Equal(t, "ios", platform)
}

func TestNormalizeClientInfo_MissingValuesBecomeUnknown(t *testing.T) {
	version, platform := middleware.NormalizeClientInfo("", "")
	assert.Equal(t, "unknown", version)
	assert.Equal(t, "unknown", platform)
}

func TestNormalizeClientInfo_GarbageBecomesOther(t *testing.T) {
	version, platform := middleware.NormalizeClientInfo("not a version; DROP TABLE", strings.Repeat("x", 4096))
	assert.Equal(t, "other", version)
	assert.Equal(t, "other", platform)
}

func TestWithClientInfo_RoundTripsThroughClientInfoFrom(t *testing.T) {
	ctx := middleware.WithClientInfo(context.Background(), "3.1.0", "web")
	version, platform := middleware.ClientInfoFrom(ctx)
	assert.Equal(t, "3.1.0", version)
	assert.Equal(t, "web", platform)
}

func TestWithClientInfo_OverridesEarlierValue(t *testing.T) {
	// The WS upgrade request passes through the HTTP ClientInfo middleware
	// without headers (browsers can't set them on a WebSocket), so the
	// connection_init values must replace the "unknown" stored there.
	ctx := middleware.WithClientInfo(context.Background(), "unknown", "unknown")
	ctx = middleware.WithClientInfo(ctx, "3.1.0", "android")
	version, platform := middleware.ClientInfoFrom(ctx)
	assert.Equal(t, "3.1.0", version)
	assert.Equal(t, "android", platform)
}
