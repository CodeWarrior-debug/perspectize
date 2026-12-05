package server

import (
	"time"

	"github.com/99designs/gqlgen/graphql/handler/transport"
)

// WebsocketPingPongInterval is how often the server pings each
// graphql-transport-ws connection. A pong clears gqlgen's read deadline; the
// next ping rearms it for twice the interval. This gives a silent client up to
// three intervals (30 s) after its last pong before the socket closes, plus
// the presence offline grace before it is marked offline.
const WebsocketPingPongInterval = 10 * time.Second

// WithLiveness returns ws with server-driven ping/pong turned on: a ping every
// interval, with a read deadline of twice the interval when armed.
func WithLiveness(ws transport.Websocket, interval time.Duration) transport.Websocket {
	ws.PingPongInterval = interval
	ws.MissingPongOk = false
	return ws
}
