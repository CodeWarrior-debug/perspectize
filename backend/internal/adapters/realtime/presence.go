package realtime

import "sync"

// PresenceTracker is an in-memory, concurrency-safe count of each user's live
// realtime connections. A user with at least one is online. It holds no
// database state and no timestamps: liveness comes from the WebSocket
// ping/pong, which closes a connection whose client stops answering, and
// closing ends that connection's presence session (see RunPresenceSession).
type PresenceTracker struct {
	mu   sync.Mutex
	refs map[int]int
}

// NewPresenceTracker returns an empty tracker.
func NewPresenceTracker() *PresenceTracker {
	return &PresenceTracker{refs: make(map[int]int)}
}

// Connect records a new live connection for userID. It returns true when this
// is the user's first live connection.
func (p *PresenceTracker) Connect(userID int) (firstConnection bool) {
	p.mu.Lock()
	defer p.mu.Unlock()

	p.refs[userID]++
	return p.refs[userID] == 1
}

// Disconnect records that one live connection for userID has closed. It
// returns true when the user has no live connections left; the user's entry is
// then dropped, so the map holds only online users.
func (p *PresenceTracker) Disconnect(userID int) (lastConnection bool) {
	p.mu.Lock()
	defer p.mu.Unlock()

	if p.refs[userID] > 1 {
		p.refs[userID]--
		return false
	}
	delete(p.refs, userID)
	return true
}

// RefCount reports the number of live connections currently held for userID
// (0 if unknown). Used by the presence session to decide, after the offline
// grace period, whether the user has genuinely gone away.
func (p *PresenceTracker) RefCount(userID int) int {
	p.mu.Lock()
	defer p.mu.Unlock()
	return p.refs[userID]
}
