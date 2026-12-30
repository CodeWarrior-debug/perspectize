package postgres

import "time"

// StoreOption configures a GORM repository when it is constructed.
type StoreOption func(*storeConfig)

type storeConfig struct {
	now func() time.Time
}

// storeClock resolves options into the repository's clock function.
func storeClock(opts []StoreOption) func() time.Time {
	c := storeConfig{now: time.Now}
	for _, opt := range opts {
		opt(&c)
	}
	return c.now
}
