package realtime_test

import (
	"testing"

	"github.com/CodeWarrior-debug/perspectize/backend/internal/adapters/realtime"
	"github.com/stretchr/testify/assert"
)

// A Disconnect with no matching live connection must not drive the ref count
// negative.
func TestPresenceTracker_DisconnectWithoutConnectionDoesNotGoNegative(t *testing.T) {
	p := realtime.NewPresenceTracker()

	assert.True(t, p.Connect(1))
	assert.True(t, p.Disconnect(1), "last connection closed")
	assert.True(t, p.Disconnect(1), "extra disconnect still reports no connections")
	assert.Equal(t, 0, p.RefCount(1), "ref count floors at zero")

	assert.True(t, p.Connect(1), "next connect is a first connection again")
}
