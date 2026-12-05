package realtime_test

import (
	"context"
	"sync"
	"testing"
	"testing/synctest"
	"time"

	"github.com/CodeWarrior-debug/perspectize/backend/internal/adapters/realtime"
	"github.com/CodeWarrior-debug/perspectize/backend/internal/core/domain"
	"github.com/CodeWarrior-debug/perspectize/backend/internal/core/ports/repositories"
	"github.com/stretchr/testify/assert"
)

// presenceEvent is one recorded PRESENCE_CHANGED fan-out.
type presenceEvent struct {
	userID   int
	state    domain.PresenceState
	threadID int
}

// stubNotifier records every PublishEphemeral call under a mutex. It
// structurally satisfies realtime's unexported presenceNotifier interface.
type stubNotifier struct {
	mu     sync.Mutex
	events []presenceEvent
}

func (s *stubNotifier) PublishEphemeral(_ context.Context, envs ...domain.EventEnvelope) error {
	s.mu.Lock()
	defer s.mu.Unlock()
	for _, env := range envs {
		s.events = append(s.events, presenceEvent{userID: env.UserID, state: env.State, threadID: env.ThreadID})
	}
	return nil
}

func (s *stubNotifier) count(state domain.PresenceState) int {
	s.mu.Lock()
	defer s.mu.Unlock()
	n := 0
	for _, e := range s.events {
		if e.state == state {
			n++
		}
	}
	return n
}

func (s *stubNotifier) withState(state domain.PresenceState) []presenceEvent {
	s.mu.Lock()
	defer s.mu.Unlock()
	var out []presenceEvent
	for _, e := range s.events {
		if e.state == state {
			out = append(out, e)
		}
	}
	return out
}

type blockingOfflineNotifier struct {
	stubNotifier
	started chan struct{}
	release chan struct{}
}

func (s *blockingOfflineNotifier) PublishEphemeral(ctx context.Context, envs ...domain.EventEnvelope) error {
	if len(envs) > 0 && envs[0].State == domain.PresenceOffline {
		close(s.started)
		<-s.release
	}
	return s.stubNotifier.PublishEphemeral(ctx, envs...)
}

// presenceStubThreadRepo returns a fixed set of thread IDs from
// ListThreadsForUser; every other method is a no-op.
type presenceStubThreadRepo struct{ ids []int }

func (presenceStubThreadRepo) CreateThread(_ context.Context, _ int, _ *string, _ []int) (*domain.MessageThread, error) {
	return nil, nil
}
func (presenceStubThreadRepo) GetThread(_ context.Context, _ int) (*domain.MessageThread, error) {
	return nil, nil
}
func (presenceStubThreadRepo) FindDirectThread(_ context.Context, _, _ int) (*domain.MessageThread, error) {
	return nil, nil
}
func (s presenceStubThreadRepo) ListThreadsForUser(_ context.Context, _ int, _ int, _ *time.Time) ([]domain.MessageThread, error) {
	out := make([]domain.MessageThread, 0, len(s.ids))
	for _, id := range s.ids {
		out = append(out, domain.MessageThread{ID: id})
	}
	return out, nil
}
func (presenceStubThreadRepo) AddParticipants(_ context.Context, _ int, _ []int) ([]domain.ThreadParticipant, error) {
	return nil, nil
}
func (presenceStubThreadRepo) SetLeft(_ context.Context, _, _ int, _ time.Time) error { return nil }
func (presenceStubThreadRepo) SetLastRead(_ context.Context, _, _ int, _ int64) (int64, error) {
	return 0, nil
}
func (presenceStubThreadRepo) SetMuted(_ context.Context, _, _ int, _ bool) error { return nil }

var _ repositories.MessageThreadRepository = presenceStubThreadRepo{}

// The session tests run in a synctest bubble: time is virtual, so each Sleep
// returns only once every earlier timer has fired and its work has finished,
// however busy the machine is.
var testCfg = realtime.PresenceConfig{
	OfflineGrace: 40 * time.Millisecond,
}

func TestPresenceTracker_RefCount(t *testing.T) {
	tr := realtime.NewPresenceTracker()

	assert.Equal(t, 0, tr.RefCount(99), "unknown user has zero refs")

	tr.Connect(99)
	assert.Equal(t, 1, tr.RefCount(99))
	tr.Connect(99)
	assert.Equal(t, 2, tr.RefCount(99))
	tr.Disconnect(99)
	assert.Equal(t, 1, tr.RefCount(99))
	tr.Disconnect(99)
	assert.Equal(t, 0, tr.RefCount(99), "all connections closed")
}

func TestPresenceSession_OnlineThenOfflineAfterGrace(t *testing.T) {
	synctest.Test(t, func(t *testing.T) {
		tracker := realtime.NewPresenceTracker()
		notifier := &stubNotifier{}
		repo := presenceStubThreadRepo{ids: []int{7}}

		ctx, cancel := context.WithCancel(context.Background())
		go realtime.RunPresenceSession(ctx, tracker, notifier, repo, 42, testCfg)

		time.Sleep(30 * time.Millisecond)
		online := notifier.withState(domain.PresenceOnline)
		assert.Len(t, online, 1, "exactly one ONLINE published")
		if len(online) == 1 {
			assert.Equal(t, presenceEvent{userID: 42, state: "ONLINE", threadID: 7}, online[0])
		}

		cancel()
		time.Sleep(120 * time.Millisecond) // ~3x the grace window

		offline := notifier.withState(domain.PresenceOffline)
		assert.Len(t, offline, 1, "exactly one OFFLINE after the grace window")
		if len(offline) == 1 {
			assert.Equal(t, presenceEvent{userID: 42, state: "OFFLINE", threadID: 7}, offline[0])
		}
	})
}

func TestPresenceSession_ReconnectWithinGraceSuppressesOffline(t *testing.T) {
	synctest.Test(t, func(t *testing.T) {
		tracker := realtime.NewPresenceTracker()
		notifier := &stubNotifier{}
		repo := presenceStubThreadRepo{ids: []int{7}}

		ctx, cancel := context.WithCancel(context.Background())
		go realtime.RunPresenceSession(ctx, tracker, notifier, repo, 42, testCfg)

		time.Sleep(30 * time.Millisecond)
		assert.Equal(t, 1, notifier.count(domain.PresenceOnline))

		cancel()
		time.Sleep(15 * time.Millisecond)
		// A second connection arrives inside the grace window: RefCount back to 1.
		tracker.Connect(42)
		time.Sleep(120 * time.Millisecond)

		assert.Equal(t, 0, notifier.count(domain.PresenceOffline), "reconnect within grace suppresses OFFLINE")
	})
}

func TestPresenceSession_ReconnectThenDisconnectRestartsGrace(t *testing.T) {
	synctest.Test(t, func(t *testing.T) {
		tracker := realtime.NewPresenceTracker()
		notifier := &stubNotifier{}
		repo := presenceStubThreadRepo{ids: []int{7}}

		startSession := func() context.CancelFunc {
			ctx, cancel := context.WithCancel(context.Background())
			go realtime.RunPresenceSession(ctx, tracker, notifier, repo, 42, testCfg)
			synctest.Wait()
			return cancel
		}
		startSession()()
		synctest.Wait()

		time.Sleep(testCfg.OfflineGrace / 2)
		startSession()()
		synctest.Wait()

		time.Sleep(testCfg.OfflineGrace - time.Millisecond)
		synctest.Wait()
		assert.Equal(t, 0, notifier.count(domain.PresenceOffline), "the first timer must not shorten the new grace period")

		time.Sleep(2 * time.Millisecond)
		synctest.Wait()
		assert.Equal(t, 1, notifier.count(domain.PresenceOffline), "only the most recent timer publishes OFFLINE")
	})
}

func TestPresenceSession_ReconnectWaitsForInFlightOffline(t *testing.T) {
	tracker := realtime.NewPresenceTracker()
	notifier := &blockingOfflineNotifier{started: make(chan struct{}), release: make(chan struct{})}
	repo := presenceStubThreadRepo{ids: []int{7}}
	ctx, cancel := context.WithCancel(context.Background())
	go realtime.RunPresenceSession(ctx, tracker, notifier, repo, 42, testCfg)
	assert.Eventually(t, func() bool { return tracker.RefCount(42) == 1 }, time.Second, time.Millisecond)
	cancel()
	select {
	case <-notifier.started:
	case <-time.After(time.Second):
		t.Fatal("OFFLINE publication did not start")
	}

	connected := make(chan struct{})
	go func() {
		tracker.Connect(42)
		close(connected)
	}()
	select {
	case <-connected:
		t.Error("reconnect completed while its previous OFFLINE was still being published")
	case <-time.After(testCfg.OfflineGrace):
	}
	otherConnected := make(chan struct{})
	go func() {
		tracker.Connect(99)
		close(otherConnected)
	}()
	select {
	case <-otherConnected:
	case <-time.After(time.Second):
		t.Error("another user's connection was blocked")
	}

	close(notifier.release)
	select {
	case <-connected:
		assert.Equal(t, 1, notifier.count(domain.PresenceOffline), "OFFLINE completes before reconnect")
	case <-time.After(time.Second):
		t.Error("reconnect did not complete after OFFLINE publication")
	}
}

func TestPresenceSession_SecondConnectionKeepsUserOnline(t *testing.T) {
	synctest.Test(t, func(t *testing.T) {
		tracker := realtime.NewPresenceTracker()
		notifier := &stubNotifier{}
		repo := presenceStubThreadRepo{ids: []int{7}}

		ctxA, cancelA := context.WithCancel(context.Background())
		ctxB, cancelB := context.WithCancel(context.Background())
		go realtime.RunPresenceSession(ctxA, tracker, notifier, repo, 42, testCfg)
		time.Sleep(15 * time.Millisecond)
		go realtime.RunPresenceSession(ctxB, tracker, notifier, repo, 42, testCfg)

		time.Sleep(40 * time.Millisecond)
		assert.Equal(t, 1, notifier.count(domain.PresenceOnline), "only the first Connect publishes ONLINE")

		// Close connection A: not the last connection, so no OFFLINE is scheduled.
		cancelA()
		time.Sleep(120 * time.Millisecond)
		assert.Equal(t, 0, notifier.count(domain.PresenceOffline), "B still holds a connection")

		// Close connection B: the last one. OFFLINE fires after the grace window.
		cancelB()
		time.Sleep(120 * time.Millisecond)
		assert.Equal(t, 1, notifier.count(domain.PresenceOffline), "exactly one OFFLINE after the last connection closes")
	})
}

func TestPresenceSession_HeartbeatKeepsLastSeenFresh(t *testing.T) {
	synctest.Test(t, func(t *testing.T) {
		tracker := realtime.NewPresenceTracker()
		notifier := &stubNotifier{}
		repo := presenceStubThreadRepo{ids: []int{7}}

		ctx, cancel := context.WithCancel(context.Background())
		defer cancel()
		go realtime.RunPresenceSession(ctx, tracker, notifier, repo, 42, testCfg)

		// ~4 heartbeat intervals while the session is still open.
		time.Sleep(45 * time.Millisecond)
		assert.Equal(t, 0, notifier.count(domain.PresenceOffline), "no spurious OFFLINE while the session is alive")
		assert.Equal(t, 1, notifier.count(domain.PresenceOnline))
	})
}
