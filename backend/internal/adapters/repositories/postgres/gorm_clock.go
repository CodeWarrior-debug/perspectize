package postgres

import "time"

// StoreOption configures a GORM repository when it is constructed.
type StoreOption func(*storeConfig)

type storeConfig struct {
	now func() time.Time
}

// WithStoreClock sets the clock a repository stamps rows with (updated_at,
// imported_at). Without it the repository reads the wall clock.
func WithStoreClock(now func() time.Time) StoreOption {
	return func(c *storeConfig) { c.now = now }
}

// storeClock resolves options into the repository's clock function.
func storeClock(opts []StoreOption) func() time.Time {
	c := storeConfig{now: time.Now}
	for _, opt := range opts {
		opt(&c)
	}
	return c.now
}
