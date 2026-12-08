# Realtime: WebSocket streams, presence and the Postgres listener

How live updates reach the browser today: the WebSocket connection, the four GraphQL subscriptions on it, the idle pause that lets the database sleep, the server-side fan-out, and presence. The 2026-09-06 messaging spec (`docs/superpowers/specs/2026-09-06-messaging-architecture-design.md`) was the starting design; where it and this page disagree, this page describes the code.

Names below are symbols and files, not line numbers. When you change a timer or a stream, update this page and the [Capacity Register](CAPACITY_REGISTER.md) row.

## The connection

- **One WebSocket per browser tab**, shared by every subscription: the `graphql-ws` client in `frontend/src/lib/messaging/ws-client.svelte.ts`. It speaks the `graphql-transport-ws` protocol to the same `/graphql` endpoint as HTTP (`VITE_GRAPHQL_URL`, with `ws://`/`wss://`).
- **Lazy:** the socket opens with the first subscription and closes as soon as the last one stops (`lazy: true`, and `graphql-ws`'s default `lazyCloseTimeout` of 0). It retries forever with `graphql-ws`'s backoff.
- **`connection_init`** carries `authToken`, `clientVersion` and `clientPlatform`. The server's `InitFunc` (`NewGraphQLServer` in `backend/internal/server/api.go`) normalizes the client info, authenticates with `AuthenticateWebSocket` (any failure rejects the socket), and starts a presence session for the user.
- **Timeouts:** WebSocket upgrades are exempt from the HTTP server's 15 s read/write timeouts (`cmd/server/main.go`), so a subscription is not cut off.

## The four subscriptions

| Subscription | Opened by | Open while | Server source | Reaches other instances |
| --- | --- | --- | --- | --- |
| `inboxEvents` | `InboxStreamMount` in `routes/+layout.svelte` → `useInboxRealtime` | Signed in and not idle, **on every page** | Hub inbox fan-out | Yes |
| `threadEvents(threadId, sinceSeq)` | `ThreadView.svelte` → `useThreadRealtime` | A thread is on screen and not idle | Hub thread fan-out, after replaying messages since `sinceSeq` | Yes |
| `importProgress(jobId)` | `ImportSheet` → `ImportProgressBar` → `useImportProgress` | An import sheet is on screen (ignores idle) | In-memory tracker in the import service, at most 2 pushes a second | No: per process |
| `importListingProgress(jobId)` | `ImportListingProgress.svelte` on `/import` and `/import/[id]`, admins only → `useImportListingProgress` | Listing progress is on screen (ignores idle) | In-memory tracker in the import service | No: per process |

Because the inbox stream is mounted in the root layout, **a signed-in, active user always has the socket open**, whatever page they are on. An import sheet polls every `IMPORT_JOB_POLL_MS` (3 s) while its sources are listing. While rows import it follows `importProgress` instead, and polls only when the socket is not connected (`useImportJob`).

## Idle: pausing streams so the database can sleep

`frontend/src/lib/messaging/streamIdle.svelte.ts` (timer in `utils/idleDetector.ts`):

- **Idle after 5 minutes** (`IDLE_TIMEOUT_MS`) with no input: mouse, key, touch, wheel or scroll. Window focus and a tab becoming visible count as activity.
- **A hidden tab is not paused on hide.** It produces no input, so it goes idle 5 minutes after the last input.
- On idle, the inbox and thread streams stop. The import streams do not check the idle flag. If nothing else is subscribed, the lazy client closes the socket, the hub loses its subscribers, and the listener drops its database connection (below).
- On the next activity the streams reopen, and the thread lists are refetched to pick up anything missed.

## Server fan-out

**Hub** (`backend/internal/adapters/realtime/hub.go`): an in-memory registry, per process, of thread subscribers and inbox subscribers.

- Each subscriber has a 64-event buffer (`subBufferSize`). A subscriber whose buffer is full is dropped rather than blocking the hub. A dropped thread stream receives `StreamReset` and ends. The client then refetches the messages and resubscribes with `sinceSeq`.
- A thread subscriber is also dropped when its user leaves or is removed from the thread.

**How events arrive**, all over the Postgres channel `thread_events`:

- `MESSAGE_POSTED` comes from the `AFTER INSERT` trigger on `messages` (`publish_and_prune_message`, migrations 000020 and 000021). The hub loads the message row only if this process has a subscriber for that thread or any inbox subscriber.
- Every other kind (edit, delete, read receipt, typing, participant change, presence) is published by code: `Hub.PublishEphemeral` → `PgNotifier` (`notifier.go`) → `pg_notify`. `MessagingService` and the presence session call it.
- Every instance's listener receives every notification, so these events reach every instance. Without a notifier (unit tests) the hub delivers in process.

**Listener** (`backend/internal/adapters/realtime/listener.go`): a dedicated Postgres connection that `LISTEN`s on `thread_events` and feeds the hub.

- **IDLE**, no connection, while the hub has no subscribers (thread plus inbox; import streams are not hub subscribers). It dials on the first subscriber.
- **GRACE**: once the last subscriber leaves, the connection stays open for 30 s (`DefaultGracePeriod`), so a quick resubscribe doesn't re-dial. Then it closes and the listener is IDLE again.
- **Reconnect** on errors with backoff from 250 ms to 10 s. After every connect, `Hub.ResetAll` sends `StreamReset` to every **thread** subscriber so it re-syncs. Inbox subscribers get no reset; they catch up when the client next refetches the thread lists.
- Needs a direct (non-pooler) `DATABASE_URL`: Neon's pooler does not support `LISTEN`.

## Presence

**Online means at least one open WebSocket on this instance.** With the inbox stream on every page, that is "signed in, with the app open and in use".

<!-- coderabbit-ai-generated:v1 -->

<!-- coderabbit-ai-generated-section:v1:05ca29a752a83e5f94d46a0a2fa1d79d7a73e7abc1504a3efe71000990b39fcc -->

- **Tracker** (`realtime/presence.go`): per-process connection counts and pending offline timers per user. The count entry is removed on the last disconnect.
- **Session** (`realtime/presence_session.go`, `RunPresenceSession`): started by `InitFunc` for every authenticated socket, including a socket that only carries an import stream.
  - First connection → `PRESENCE_CHANGED` / `ONLINE`. For each presence change, `publishPresence` requests at most 100 threads and sends one event per returned thread.
  - Last connection closes → schedule `OFFLINE` after a 15 s grace (`DefaultPresenceConfig().OfflineGrace`). A reconnect cancels the pending timer; the next last disconnect starts a full grace period. The grace absorbs reloads, reconnects and redeploys.

<!-- /coderabbit-ai-generated:v1 -->
- **Heartbeat: WebSocket ping/pong** (`server/websocket_liveness.go`). The server pings every 10 s (`WebsocketPingPongInterval`). In gqlgen a pong clears the socket's read deadline, and the next ping sets it again to twice the interval. So a client that stops answering is closed 20 to 30 s after it went silent, at most three intervals after its last pong. Closing the socket ends the session as above. The `graphql-ws` client answers pings itself. This is what catches a browser that vanished without closing its socket (laptop asleep, lost network).
- `KeepAlivePingInterval` (also 10 s, in `api.go`) is a different setting: a keep-alive message for the legacy `graphql-ws` protocol. Our client speaks `graphql-transport-ws`, so it never sees it, and it plays no part in presence.

**When a user goes offline:**

| What happened | Socket closes | OFFLINE published |
| --- | --- | --- |
| Tab closed, signed out, or reload | At once | 15 s later, unless they reconnect first |
| Idle for 5 minutes (no import screen open) | At once (streams stop, lazy close) | 15 s later |
| Browser vanished (sleep, network lost) | 20 to 30 s later (no pong) | 15 s after that |

**On screen:** `PresenceDot` in `ThreadView.svelte`. Presence reaches the browser only as `PresenceChanged` events on an open thread stream, and **there is no query for current presence**. A participant who was already online when you opened the thread shows grey (offline) until their next change.

**Limitations:**

- **More than one backend instance:** connection counts are per instance, but the events reach every instance. A user with sockets on two instances who closes one is published as `OFFLINE` by that instance while still connected to the other.
- **No initial state:** see "On screen" above ([#982](https://github.com/CodeWarrior-debug/perspectize/issues/982)).

<!-- coderabbit-ai-generated:v1 -->

<!-- coderabbit-ai-generated-section:v1:6572e17fe3ab9aa990e46e79989b093a5e70ee0d14d4d64707e137f72cac8545 -->

**Cost:** pings and pongs produce no logs, spans, metrics or database calls. Each online or offline change does one thread lookup, and logs only if that lookup fails. The notifier batches the per-thread `pg_notify` calls into one SQL round trip: a user in 100 threads can generate 100 `pg_notify` calls in that round trip.

<!-- /coderabbit-ai-generated:v1 -->

## Database connections

What the realtime path holds open against Postgres:

- **Listener:** its own connection, only while the hub has subscribers, plus the 30 s grace.
- **Notifier:** its own `pgxpool` (pgx defaults), used for each ephemeral publish.
- **Application pool (GORM):** used for message loads, the participant lookups in the inbox fan-out and presence, and replay. Idle settings: `DB_MAX_IDLE_CONNS`, `DB_CONN_MAX_IDLE_TIME` ([Capacity Register](CAPACITY_REGISTER.md)).

Not verified: whether idle connections left in the notifier and GORM pools stop Neon from scaling to zero. The listener is the only one that closes on purpose.

## Timers

| Timer | Value | Where |
| --- | --- | --- |
| Client idle pause | 5 min | `IDLE_TIMEOUT_MS`, `frontend/src/lib/utils/idleDetector.ts` |
| Server ping / silent socket closed | 10 s / 20 to 30 s | `WebsocketPingPongInterval`, `backend/internal/server/websocket_liveness.go` |
| Presence offline grace | 15 s | `DefaultPresenceConfig`, `backend/internal/adapters/realtime/presence_session.go` |
| Listener grace before closing its connection | 30 s | `DefaultGracePeriod`, `backend/internal/adapters/realtime/listener.go` |
| Listener reconnect backoff | 250 ms to 10 s | `initialBackoff`, `maxBackoff`, same file |
| Per-subscriber buffer | 64 events | `subBufferSize`, `backend/internal/adapters/realtime/hub.go` |
| Import progress pushes | at most 2 a second | `defaultProgressInterval`, `backend/internal/core/services/import_progress.go` |
| Legacy-protocol keep-alive | 10 s | `KeepAlivePingInterval`, `backend/internal/server/api.go` |

## Tests

- Presence lifecycle (virtual time): `backend/test/realtime/presence_session_test.go`, `presence_boundary_test.go`.
- Ping/pong: `backend/test/server/websocket_liveness_test.go` (a silent client is disconnected, an answering one is not, a client that goes silent after a pong is disconnected within three intervals, and three intervals fit in 30 s).
- Every event kind has a hub route: `backend/test/realtime/hub_routes_test.go`.
- End to end, DB-gated: `backend/test/messaging/`. Its harness builds its own WebSocket transport, so it does not exercise the settings in `api.go`.

<!-- coderabbit-ai-generated:v1 -->

<!-- coderabbit-ai-generated-section:v1:09251c29381be399f5e25a096f913851affafc64a5159db58b66c8fc6612946b -->

**Seeing presence by hand** (demo stack, two personas, no Clerk): `make demo-up`, then open the seeded thread as `?demo_as=ben` first and as `?demo_as=alice` in a separate Chrome instance (`open -na "Google Chrome" --args --user-data-dir=/tmp/alice-chrome …`). Ben sees Alice's dot turn green. Freeze Alice's browser with `pkill -STOP -f "user-data-dir=/tmp/alice-chrome"` and it turns grey within about a minute; `pkill -CONT -f "user-data-dir=/tmp/alice-chrome"` brings it back.

<!-- /coderabbit-ai-generated:v1 -->
