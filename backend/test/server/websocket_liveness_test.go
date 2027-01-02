package server_test

import (
	"context"
	"net/http/httptest"
	"strings"
	"testing"
	"time"

	"github.com/99designs/gqlgen/graphql"
	"github.com/99designs/gqlgen/graphql/handler"
	"github.com/99designs/gqlgen/graphql/handler/transport"
	"github.com/coder/websocket"
	"github.com/coder/websocket/wsjson"
	"github.com/stretchr/testify/assert"
	"github.com/stretchr/testify/require"
	"github.com/vektah/gqlparser/v2"
	"github.com/vektah/gqlparser/v2/ast"

	"github.com/CodeWarrior-debug/perspectize/backend/internal/server"
)

// livenessInterval is short so the tests run fast.
const livenessInterval = 100 * time.Millisecond

// newLivenessServer serves a WebSocket transport built with server.WithLiveness.
// connClosed is closed when the connection's context ends, which is what ends a
// presence session in production.
func newLivenessServer(t *testing.T) (url string, connClosed <-chan struct{}) {
	t.Helper()
	schema := gqlparser.MustLoadSchema(&ast.Source{Input: "type Query { ok: Boolean }"})
	srv := handler.New(&graphql.ExecutableSchemaMock{
		SchemaFunc: func() *ast.Schema { return schema },
	})
	closed := make(chan struct{})
	srv.AddTransport(server.WithLiveness(transport.Websocket{
		InitFunc: func(ctx context.Context, p transport.InitPayload) (context.Context, *transport.InitPayload, error) {
			go func() {
				<-ctx.Done()
				close(closed)
			}()
			return ctx, &p, nil
		},
	}, livenessInterval))

	httpSrv := httptest.NewServer(srv)
	t.Cleanup(httpSrv.Close)
	return "ws" + strings.TrimPrefix(httpSrv.URL, "http"), closed
}

// dialAndInit opens a graphql-transport-ws connection and completes the
// connection_init / connection_ack handshake.
func dialAndInit(t *testing.T, url string) *websocket.Conn {
	t.Helper()
	ctx, cancel := context.WithTimeout(context.Background(), 5*time.Second)
	defer cancel()
	conn, _, err := websocket.Dial(ctx, url, &websocket.DialOptions{Subprotocols: []string{"graphql-transport-ws"}})
	require.NoError(t, err)
	t.Cleanup(func() { _ = conn.CloseNow() })

	require.NoError(t, wsjson.Write(ctx, conn, map[string]any{"type": "connection_init"}))
	var ack map[string]any
	require.NoError(t, wsjson.Read(ctx, conn, &ack))
	require.Equal(t, "connection_ack", ack["type"])
	return conn
}

// A browser that vanishes without closing its socket stops answering pings;
// the server must close the connection so its presence session ends.
func TestWithLiveness_SilentClientIsDisconnected(t *testing.T) {
	url, connClosed := newLivenessServer(t)
	dialAndInit(t, url) // and then never read again: pings go unanswered

	select {
	case <-connClosed:
	case <-time.After(20 * livenessInterval):
		t.Fatal("server kept a connection whose client stopped answering pings")
	}
}

// A live browser answers every ping and must stay connected.
func TestWithLiveness_AnsweringClientStaysConnected(t *testing.T) {
	url, connClosed := newLivenessServer(t)
	conn := dialAndInit(t, url)

	ctx, cancel := context.WithCancel(context.Background())
	defer cancel()
	pings := make(chan struct{}, 64)
	go func() {
		for {
			var msg map[string]any
			if err := wsjson.Read(ctx, conn, &msg); err != nil {
				return
			}
			if msg["type"] == "ping" {
				_ = wsjson.Write(ctx, conn, map[string]any{"type": "pong"})
				pings <- struct{}{}
			}
		}
	}()

	select {
	case <-connClosed:
		t.Fatal("server closed a connection whose client answered every ping")
	case <-time.After(10 * livenessInterval):
	}
	assert.NotEmpty(t, pings, "the server pinged the client")
}

func TestWithLiveness_ClientGoesSilentAfterPong(t *testing.T) {
	url, connClosed := newLivenessServer(t)
	conn := dialAndInit(t, url)

	ctx, cancel := context.WithTimeout(context.Background(), time.Second)
	defer cancel()
	var ping map[string]any
	require.NoError(t, wsjson.Read(ctx, conn, &ping))
	require.Equal(t, "ping", ping["type"])
	require.NoError(t, wsjson.Write(ctx, conn, map[string]any{"type": "pong"}))

	// A client ping and its echoed pong confirm the server read our pong.
	require.NoError(t, wsjson.Write(ctx, conn, map[string]any{"type": "ping"}))
	var reply map[string]any
	require.NoError(t, wsjson.Read(ctx, conn, &reply))
	require.Equal(t, "pong", reply["type"])

	select {
	case <-connClosed:
	case <-time.After(4 * livenessInterval): // Three intervals plus scheduling slack.
		t.Fatal("server did not close the connection after the client stopped answering pings")
	}
}

// After a pong, the next ping can take one interval and the rearmed read
// deadline takes two more. Presence applies its offline grace after closure.
func TestWebsocketPingPongInterval_GivesThirtySecondTimeout(t *testing.T) {
	assert.LessOrEqual(t, 3*server.WebsocketPingPongInterval, 30*time.Second)
}
