package realtime_test

import (
	"testing"
	"time"

	"github.com/CodeWarrior-debug/perspectize/backend/internal/adapters/realtime"
	"github.com/stretchr/testify/assert"
)

func newClockedTracker(start time.Time) (*realtime.PresenceTracker, *time.Time) {
	now := start
	p := realtime.NewPresenceTracker()
	p.NowFn = func() time.Time { return now }
	return p, &now
}

// A Disconnect with no matching live connection must not drive the ref count
// negative.
func TestPresenceTracker_DisconnectWithoutConnectionDoesNotGoNegative(t *testing.T) {
	p, _ := newClockedTracker(time.Unix(8000, 0))

	assert.True(t, p.Connect(1))
	assert.True(t, p.Disconnect(1), "last connection closed")
	assert.True(t, p.Disconnect(1), "extra disconnect still reports no connections")
	assert.Equal(t, 0, p.RefCount(1), "ref count floors at zero")

	assert.True(t, p.Connect(1), "next connect is a first connection again")
}
