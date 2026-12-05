package server

import (
	"time"

	"github.com/99designs/gqlgen/graphql/handler/transport"
)

// WebsocketPingPongInterval is how often the server pings each
// graphql-transport-ws connection. A client that does not answer within twice
// this interval (30 s) has its socket closed, which ends its presence session.
// So a browser that disappears without closing the socket (sleep, lost
// network) reads as offline about 30 s later, plus the presence offline grace.
// The graphql-ws client answers pings itself; nothing in the frontend sends
// them.
const WebsocketPingPongInterval = 15 * time.Second

// WithLiveness returns ws with server-driven ping/pong turned on: a ping every
// interval, and the socket closed when no pong arrives within twice the
// interval. This is the heartbeat that tells presence a user is still online.
func WithLiveness(ws transport.Websocket, interval time.Duration) transport.Websocket {
	ws.PingPongInterval = interval
	ws.MissingPongOk = false
	return ws
}
