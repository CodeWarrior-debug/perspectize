package realtime

import (
	"context"
	"log/slog"
	"time"

	"github.com/CodeWarrior-debug/perspectize/backend/internal/core/domain"
	"github.com/CodeWarrior-debug/perspectize/backend/internal/core/ports/repositories"
)

// PresenceConfig tunes the lifecycle timers. Zero value is not valid — use
// DefaultPresenceConfig(). Tests pass small durations.
type PresenceConfig struct {
	OfflineGrace time.Duration // wait this long after the last disconnect before publishing OFFLINE
}

// DefaultPresenceConfig returns the default presence tracking configuration.
func DefaultPresenceConfig() PresenceConfig {
	return PresenceConfig{OfflineGrace: 15 * time.Second}
}

// presenceNotifier is the subset of *Hub this needs. *Hub satisfies it via
// PublishEphemeral.
type presenceNotifier interface {
	PublishEphemeral(ctx context.Context, envs ...domain.EventEnvelope) error
}

// RunPresenceSession models one WebSocket connection's contribution to a user's
// presence. Call it in its own goroutine from the InitFunc, passing the
// per-connection context gqlgen cancels on socket close. It returns when ctx is
// done (after arranging the OFFLINE grace check).
//
//   - On entry: cancel pending OFFLINE; if this is the user's first connection,
//     publish PRESENCE_CHANGED / ONLINE to up to 100 of the user's threads.
//   - While connected: nothing. The WebSocket ping/pong is the heartbeat: a
//     client that stops answering has its socket closed, which cancels ctx.
//   - On ctx.Done(): if that was the last connection, schedule OFFLINE after
//     cfg.OfflineGrace. A reconnect cancels that pending transition.
func RunPresenceSession(
	ctx context.Context,
	tracker *PresenceTracker,
	notifier presenceNotifier,
	threadRepo repositories.MessageThreadRepository,
	userID int,
	cfg PresenceConfig,
) {
	if tracker.Connect(userID) {
		publishPresence(ctx, notifier, threadRepo, userID, domain.PresenceOnline)
	}

	<-ctx.Done()
	tracker.disconnectAfterGrace(userID, cfg.OfflineGrace, func(ctx context.Context) {
		publishPresence(ctx, notifier, threadRepo, userID, domain.PresenceOffline)
	})
}

// publishPresence fans a PRESENCE_CHANGED envelope into up to 100 threads in
// which the user is an active participant. Lookup failures are logged.
func publishPresence(
	ctx context.Context,
	notifier presenceNotifier,
	threadRepo repositories.MessageThreadRepository,
	userID int,
	state domain.PresenceState,
) {
	threads, err := threadRepo.ListThreadsForUser(ctx, userID, 100, nil)
	if ctx.Err() != nil {
		return
	}
	if err != nil {
		slog.Warn("presence: could not list user threads", "user_id", userID, "error", err)
		return
	}
	// Batch the per-thread notifications into one SQL round trip.
	envs := make([]domain.EventEnvelope, len(threads))
	for i, t := range threads {
		envs[i] = domain.EventEnvelope{
			Type:     domain.KindPresenceChanged,
			ThreadID: t.ID,
			UserID:   userID,
			State:    state,
		}
	}
	_ = notifier.PublishEphemeral(ctx, envs...)
}
