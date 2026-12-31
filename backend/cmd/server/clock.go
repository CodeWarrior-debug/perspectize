package main

import "time"

// wallClock is the real time source for services.Clock. It lives here, in the
// composition root, because core services must not read the wall clock
// themselves.
type wallClock struct{}

func (wallClock) Now() time.Time                         { return time.Now() }
func (wallClock) After(d time.Duration) <-chan time.Time { return time.After(d) }
