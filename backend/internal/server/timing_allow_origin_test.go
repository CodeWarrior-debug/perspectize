package server

import (
	"net/http"
	"net/http/httptest"
	"testing"

	"github.com/go-chi/cors"
	"github.com/stretchr/testify/assert"
)

// serveTimingOrigin runs one GET through TimingAllowOrigin(origins) with the
// given Origin header (empty means no Origin header at all).
func serveTimingOrigin(t *testing.T, origins []string, origin string) *httptest.ResponseRecorder {
	t.Helper()
	h := TimingAllowOrigin(origins)(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		w.WriteHeader(http.StatusOK)
	}))
	req := httptest.NewRequest(http.MethodGet, "/graphql", nil)
	if origin != "" {
		req.Header.Set("Origin", origin)
	}
	rec := httptest.NewRecorder()
	h.ServeHTTP(rec, req)
	return rec
}

func TestTimingAllowOrigin_WildcardAllowlistSendsStarForAnyOrigin(t *testing.T) {
	for _, origin := range []string{"https://app.example.com", "https://other.io"} {
		rec := serveTimingOrigin(t, []string{"*"}, origin)
		assert.Equal(t, "*", rec.Header().Get("Timing-Allow-Origin"), origin)
		assert.Contains(t, rec.Header().Values("Vary"), "Origin", origin)
	}
}

func TestTimingAllowOrigin_WildcardAllowlistOriginlessRequestGetsNoHeaderButVaries(t *testing.T) {
	rec := serveTimingOrigin(t, []string{"*"}, "")
	assert.Empty(t, rec.Header().Values("Timing-Allow-Origin"))
	assert.Contains(t, rec.Header().Values("Vary"), "Origin")
}

func TestTimingAllowOrigin_DoesNotDuplicateVaryOriginSetByCORS(t *testing.T) {
	// CORS runs before this middleware in the real chain and already adds Vary: Origin.
	corsLike := func(next http.Handler) http.Handler {
		return http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
			w.Header().Add("Vary", "Origin")
			next.ServeHTTP(w, r)
		})
	}
	inner := http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		w.WriteHeader(http.StatusOK)
	})
	h := corsLike(TimingAllowOrigin([]string{"https://app.example.com"})(inner))
	req := httptest.NewRequest(http.MethodGet, "/graphql", nil)
	req.Header.Set("Origin", "https://evil.io")
	rec := httptest.NewRecorder()
	h.ServeHTTP(rec, req)

	assert.Len(t, rec.Header().Values("Vary"), 1)
}

// TestTimingAllowOrigin_MatchesCORSAllowOrigin checks that the middleware sends
// Timing-Allow-Origin for exactly the origins go-chi/cors answers with
// Access-Control-Allow-Origin on the same allowlist.
func TestTimingAllowOrigin_MatchesCORSAllowOrigin(t *testing.T) {
	cases := []struct {
		name      string
		allowlist []string
		origin    string
	}{
		{"exact", []string{"https://app.example.com"}, "https://app.example.com"},
		{"case-different origin", []string{"https://app.example.com"}, "https://APP.example.com"},
		{"case-different entry", []string{"https://App.Example.com"}, "https://app.example.com"},
		{"wildcard entry matches", []string{"https://*.example.com"}, "https://a.example.com"},
		{"wildcard entry does not match apex", []string{"https://*.example.com"}, "https://example.com"},
		{"lookalike", []string{"https://app.example.com"}, "https://app.example.com.evil.io"},
		{"scheme mismatch", []string{"https://app.example.com"}, "http://app.example.com"},
		{"empty allowlist", nil, "https://anything.io"},
		{"bare wildcard", []string{"*"}, "https://anything.io"},
	}
	for _, tc := range cases {
		t.Run(tc.name, func(t *testing.T) {
			corsRec := httptest.NewRecorder()
			corsReq := httptest.NewRequest(http.MethodGet, "/graphql", nil)
			corsReq.Header.Set("Origin", tc.origin)
			cors.Handler(CORSOptions(tc.allowlist))(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
				w.WriteHeader(http.StatusOK)
			})).ServeHTTP(corsRec, corsReq)

			tao := serveTimingOrigin(t, tc.allowlist, tc.origin)

			corsAllowed := corsRec.Header().Get("Access-Control-Allow-Origin") != ""
			taoAllowed := tao.Header().Get("Timing-Allow-Origin") != ""
			assert.Equal(t, corsAllowed, taoAllowed)
		})
	}
}

func TestTimingAllowOrigin_EmptyAllowlistBehavesAsWildcard(t *testing.T) {
	rec := serveTimingOrigin(t, nil, "https://app.example.com")
	assert.Equal(t, "*", rec.Header().Get("Timing-Allow-Origin"))
}

func TestTimingAllowOrigin_ListedOriginIsEchoed(t *testing.T) {
	const origin = "https://app.example.com"
	rec := serveTimingOrigin(t, []string{origin}, origin)
	assert.Equal(t, origin, rec.Header().Get("Timing-Allow-Origin"))
	assert.Contains(t, rec.Header().Values("Vary"), "Origin")
}

func TestTimingAllowOrigin_ListedOriginMatchesCaseInsensitively(t *testing.T) {
	rec := serveTimingOrigin(t, []string{"https://App.Example.com"}, "https://app.example.com")
	// The request's Origin is echoed as sent, not lowercased.
	assert.Equal(t, "https://app.example.com", rec.Header().Get("Timing-Allow-Origin"))
}

func TestTimingAllowOrigin_UnlistedOriginGetsNoHeaderButVaries(t *testing.T) {
	const allowed = "https://app.example.com"
	for _, origin := range []string{"https://evil.io", "https://app.example.com.evil.io"} {
		rec := serveTimingOrigin(t, []string{allowed}, origin)
		assert.Empty(t, rec.Header().Values("Timing-Allow-Origin"), origin)
		// The response still varies by Origin, so Vary must say so.
		assert.Contains(t, rec.Header().Values("Vary"), "Origin", origin)
	}
}

func TestTimingAllowOrigin_OriginlessRequestGetsNoHeaderButVaries(t *testing.T) {
	rec := serveTimingOrigin(t, []string{"https://app.example.com"}, "")
	assert.Empty(t, rec.Header().Values("Timing-Allow-Origin"))
	assert.Contains(t, rec.Header().Values("Vary"), "Origin")
}

func TestTimingAllowOrigin_WildcardEntryMatchesSubdomainOnly(t *testing.T) {
	const pattern = "https://*.example.com"
	rec := serveTimingOrigin(t, []string{pattern}, "https://a.example.com")
	assert.Equal(t, "https://a.example.com", rec.Header().Get("Timing-Allow-Origin"))

	for _, origin := range []string{"https://example.com", "https://a.example.com.evil.io", "http://a.example.com"} {
		rec := serveTimingOrigin(t, []string{pattern}, origin)
		assert.Empty(t, rec.Header().Values("Timing-Allow-Origin"), origin)
	}
}

func TestTimingAllowOrigin_DownstreamHeadersUntouched(t *testing.T) {
	h := TimingAllowOrigin([]string{"https://app.example.com"})(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		w.Header().Set("X-Downstream", "kept")
		w.Header().Add("Vary", "Accept")
		w.WriteHeader(http.StatusOK)
	}))
	req := httptest.NewRequest(http.MethodGet, "/graphql", nil)
	req.Header.Set("Origin", "https://app.example.com")
	rec := httptest.NewRecorder()
	h.ServeHTTP(rec, req)

	assert.Equal(t, "kept", rec.Header().Get("X-Downstream"))
	assert.Contains(t, rec.Header().Values("Vary"), "Accept")
	assert.Contains(t, rec.Header().Values("Vary"), "Origin")
}
