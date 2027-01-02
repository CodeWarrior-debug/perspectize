package main

import (
	"context"
	"io"
	"net"
	"net/http"
	"testing"
	"time"

	"github.com/stretchr/testify/assert"
	"github.com/stretchr/testify/require"
)

// startSlowServer runs serveUntilDone on a handler that blocks until release is
// closed, and sends one request that is in flight when it returns.
func startSlowServer(t *testing.T, ctx context.Context, timeout time.Duration) (release chan struct{}, done chan error, body chan string) {
	t.Helper()
	ln, err := net.Listen("tcp", "127.0.0.1:0")
	require.NoError(t, err)

	started := make(chan struct{})
	release = make(chan struct{})
	srv := &http.Server{Handler: http.HandlerFunc(func(w http.ResponseWriter, _ *http.Request) {
		close(started)
		<-release
		_, _ = w.Write([]byte("finished"))
	})}

	done = make(chan error, 1)
	go func() { done <- serveUntilDone(ctx, srv, ln, timeout) }()

	body = make(chan string, 1)
	go func() {
		resp, err := http.Get("http://" + ln.Addr().String())
		if err != nil {
			body <- "error: " + err.Error()
			return
		}
		defer resp.Body.Close()
		b, _ := io.ReadAll(resp.Body)
		body <- string(b)
	}()

	select {
	case <-started:
	case <-time.After(5 * time.Second):
		t.Fatal("request never reached the handler")
	}
	return release, done, body
}

func TestServeUntilDone_WaitsForInFlightRequests(t *testing.T) {
	ctx, cancel := context.WithCancel(context.Background())
	defer cancel()
	release, done, body := startSlowServer(t, ctx, 5*time.Second)

	cancel()
	select {
	case err := <-done:
		t.Fatalf("returned while a request was still in flight: %v", err)
	case <-time.After(100 * time.Millisecond):
	}

	close(release)
	assert.NoError(t, <-done)
	assert.Equal(t, "finished", <-body)
}

func TestServeUntilDone_ReportsTimeout(t *testing.T) {
	ctx, cancel := context.WithCancel(context.Background())
	defer cancel()
	release, done, _ := startSlowServer(t, ctx, 10*time.Millisecond)
	defer close(release)

	cancel()
	err := <-done
	assert.ErrorIs(t, err, context.DeadlineExceeded)
	assert.ErrorIs(t, err, errDrain)
}

func TestServeUntilDone_ReturnsServeError(t *testing.T) {
	ln, err := net.Listen("tcp", "127.0.0.1:0")
	require.NoError(t, err)
	require.NoError(t, ln.Close())

	err = serveUntilDone(context.Background(), &http.Server{}, ln, time.Second)
	assert.ErrorIs(t, err, net.ErrClosed)
	assert.NotErrorIs(t, err, errDrain, "a server that failed on its own is not a drain error")
}
