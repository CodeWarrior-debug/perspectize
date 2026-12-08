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
	gates   map[int]*presenceGate
}

type pendingOffline struct {
	timer *time.Timer
}

// A gate exists only while a connection or timer callback is using or waiting
// for it. Different users never wait on each other's notification.
type presenceGate struct {
	mu    sync.Mutex
	users int
}

// NewPresenceTracker returns an empty tracker.
func NewPresenceTracker() *PresenceTracker {
	return &PresenceTracker{refs: make(map[int]int), pending: make(map[int]*pendingOffline), gates: make(map[int]*presenceGate)}
}

func (p *PresenceTracker) lockUser(userID int) func() {
	p.mu.Lock()
	gate := p.gates[userID]
	if gate == nil {
		gate = &presenceGate{}
		p.gates[userID] = gate
	}
	gate.users++
	p.mu.Unlock()

	gate.mu.Lock()
	return func() {
		gate.mu.Unlock()
		p.mu.Lock()
		gate.users--
		if gate.users == 0 {
			delete(p.gates, userID)
		}
		p.mu.Unlock()
	}
}

// Connect records a new live connection for userID. It returns true when this
// is the user's first live connection.
func (p *PresenceTracker) Connect(userID int) (firstConnection bool) {
	unlock := p.lockUser(userID)
	defer unlock()
	p.mu.Lock()
	defer p.mu.Unlock()

	if pending := p.pending[userID]; pending != nil {
		pending.timer.Stop()
		delete(p.pending, userID)
	}
	p.refs[userID]++
	return p.refs[userID] == 1
}

// disconnectAfterGrace records that one live connection for userID has closed.
// When it was the last, the user's count entry is dropped, so refs holds only
// online users, and offline runs after grace unless the user reconnects first.
// The timer is registered under the same lock as the last disconnect, so a
// reconnect cannot miss it.
func (p *PresenceTracker) disconnectAfterGrace(userID int, grace time.Duration, offline func(context.Context)) {
	p.mu.Lock()
	defer p.mu.Unlock()

	if p.refs[userID] > 1 {
		p.refs[userID]--
		return
	}
	delete(p.refs, userID)
	pending := &pendingOffline{}
	pending.timer = time.AfterFunc(grace, func() {
		// Serialize the final check and publication with Connect. Cancellation
		// alone cannot retract a notification already in flight.
		unlock := p.lockUser(userID)
		defer unlock()
		p.mu.Lock()
		if p.pending[userID] != pending || p.refs[userID] != 0 {
			p.mu.Unlock()
			return
		}
		delete(p.pending, userID)
		p.mu.Unlock()
		offline(context.Background())
	})
	p.pending[userID] = pending
}
