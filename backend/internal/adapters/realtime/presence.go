package realtime

import (
	"context"
	"sync"
	"time"
)

// PresenceTracker is an in-memory, concurrency-safe count of each user's live
// realtime connections and their pending offline timers. It holds no
// database state: liveness comes from the WebSocket
// ping/pong, which closes a connection whose client stops answering, and
// closing ends that connection's presence session (see RunPresenceSession).
type PresenceTracker struct {
	mu      sync.Mutex
	refs    map[int]int
	pending map[int]*pendingOffline
}

type pendingOffline struct {
	timer  *time.Timer
	cancel context.CancelFunc
}

// NewPresenceTracker returns an empty tracker.
func NewPresenceTracker() *PresenceTracker {
	return &PresenceTracker{refs: make(map[int]int), pending: make(map[int]*pendingOffline)}
}

// Connect records a new live connection for userID. It returns true when this
// is the user's first live connection.
func (p *PresenceTracker) Connect(userID int) (firstConnection bool) {
	p.mu.Lock()
	defer p.mu.Unlock()

	if pending := p.pending[userID]; pending != nil {
		pending.cancel()
		pending.timer.Stop()
		delete(p.pending, userID)
	}
	p.refs[userID]++
	return p.refs[userID] == 1
}

// Disconnect records that one live connection for userID has closed. It
// returns true when the user has no live connections left; the user's entry is
// then dropped, so the map holds only online users.
func (p *PresenceTracker) Disconnect(userID int) (lastConnection bool) {
	p.mu.Lock()
	defer p.mu.Unlock()

	return p.disconnectLocked(userID)
}

func (p *PresenceTracker) disconnectLocked(userID int) bool {
	if p.refs[userID] > 1 {
		p.refs[userID]--
		return false
	}
	delete(p.refs, userID)
	return true
}

// disconnectAfterGrace registers the timer under the same lock as the last
// disconnect, so a reconnect cannot miss it.
func (p *PresenceTracker) disconnectAfterGrace(userID int, grace time.Duration, offline func(context.Context)) {
	p.mu.Lock()
	defer p.mu.Unlock()

	if !p.disconnectLocked(userID) {
		return
	}
	ctx, cancel := context.WithCancel(context.Background())
	pending := &pendingOffline{cancel: cancel}
	pending.timer = time.AfterFunc(grace, func() {
		defer cancel()
		if ctx.Err() == nil {
			offline(ctx)
		}
		p.mu.Lock()
		defer p.mu.Unlock()
		if p.pending[userID] == pending {
			delete(p.pending, userID)
		}
	})
	p.pending[userID] = pending
}

// RefCount reports the number of live connections currently held for userID
// (0 if unknown).
func (p *PresenceTracker) RefCount(userID int) int {
	p.mu.Lock()
	defer p.mu.Unlock()
	return p.refs[userID]
}
