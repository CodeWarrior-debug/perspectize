package server

import (
	"net/http"
	"strings"
)

// TimingAllowOrigin sends Timing-Allow-Origin for the origins the CORS
// allowlist accepts. A browser only reports the body sizes of a cross-origin
// response in the Resource Timing API when this header is present. The header
// exposes timing detail only, never response data.
//
// Origin matching mirrors go-chi/cors v1.2.2 so the two never disagree: an
// empty allowlist or a "*" entry allows every origin, comparison is
// case-insensitive, and an entry with one "*" matches any origin that has the
// text before and after it.
//
// A matching request is answered with its own Origin (or "*" when the
// allowlist is the bare wildcard). Any other request gets no header, but when
// the allowlist is not the bare wildcard the response still varies by Origin,
// so Vary: Origin is added on it too. Vary is added with Add so the Vary
// header that CORS sets survives.
func TimingAllowOrigin(origins []string) func(http.Handler) http.Handler {
	allowed := newTimingOrigins(origins)
	return func(next http.Handler) http.Handler {
		return http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
			origin := r.Header.Get("Origin")
			h := w.Header()
			if origin != "" && allowed.allows(origin) {
				if allowed.all {
					h.Set("Timing-Allow-Origin", "*")
				} else {
					h.Set("Timing-Allow-Origin", origin)
				}
				h.Add("Vary", "Origin")
			} else if !allowed.all {
				h.Add("Vary", "Origin")
			}
			next.ServeHTTP(w, r)
		})
	}
}

// timingWildcard is an allowlist entry split at its single "*".
type timingWildcard struct {
	prefix string
	suffix string
}

// timingOrigins is the normalized allowlist used by TimingAllowOrigin.
type timingOrigins struct {
	all      bool
	exact    map[string]bool
	wildcard []timingWildcard
}

func newTimingOrigins(origins []string) timingOrigins {
	if len(origins) == 0 {
		return timingOrigins{all: true}
	}
	t := timingOrigins{exact: map[string]bool{}}
	for _, origin := range origins {
		origin = strings.ToLower(origin)
		if origin == "*" {
			return timingOrigins{all: true}
		}
		if i := strings.IndexByte(origin, '*'); i >= 0 {
			t.wildcard = append(t.wildcard, timingWildcard{prefix: origin[:i], suffix: origin[i+1:]})
		} else {
			t.exact[origin] = true
		}
	}
	return t
}

func (t timingOrigins) allows(origin string) bool {
	if t.all {
		return true
	}
	origin = strings.ToLower(origin)
	if t.exact[origin] {
		return true
	}
	for _, w := range t.wildcard {
		if len(origin) >= len(w.prefix)+len(w.suffix) &&
			strings.HasPrefix(origin, w.prefix) && strings.HasSuffix(origin, w.suffix) {
			return true
		}
	}
	return false
}
