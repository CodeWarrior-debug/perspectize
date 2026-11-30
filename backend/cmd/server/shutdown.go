package main

import (
	"context"
	"errors"
	"fmt"
	"net"
	"net/http"
	"time"
)

// shutdownTimeout bounds how long in-flight requests get to finish.
const shutdownTimeout = 30 * time.Second

// errDrain marks an error from draining after a requested stop, as opposed to
// the server failing on its own.
var errDrain = errors.New("shutdown")

// serveUntilDone serves on ln until ctx is cancelled, then drains in-flight
// requests for up to timeout. It returns only once draining has ended, so the
// caller's cleanup never runs underneath a live request. http.Server.Serve
// returns as soon as Shutdown starts, which is why Shutdown is called from
// here and not from a separate goroutine. Hijacked connections (WebSockets)
// are not waited for.
func serveUntilDone(ctx context.Context, srv *http.Server, ln net.Listener, timeout time.Duration) error {
	serveErr := make(chan error, 1)
	go func() { serveErr <- srv.Serve(ln) }()

	select {
	case err := <-serveErr:
		return fmt.Errorf("serve: %w", err)
	case <-ctx.Done():
	}

	shutdownCtx, cancel := context.WithTimeout(context.Background(), timeout)
	defer cancel()
	err := srv.Shutdown(shutdownCtx)
	if served := <-serveErr; !errors.Is(served, http.ErrServerClosed) {
		return fmt.Errorf("serve: %w", served)
	}
	if err != nil {
		return fmt.Errorf("%w: %w", errDrain, err)
	}
	return nil
}
