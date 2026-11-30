package services

import "time"

// contentWallClock is the default clock for content snapshots when no clock is
// injected with WithClock. It is a package variable so the service method that
// reads the time holds no direct time.Now call.
var contentWallClock = time.Now
