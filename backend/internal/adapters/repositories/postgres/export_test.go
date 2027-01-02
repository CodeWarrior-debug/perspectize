package postgres

import "time"

// WithStoreClock sets the clock a repository stamps rows with (updated_at,
// imported_at). Test-only: production constructors read the wall clock.
func WithStoreClock(now func() time.Time) StoreOption {
	return func(c *storeConfig) { c.now = now }
}
