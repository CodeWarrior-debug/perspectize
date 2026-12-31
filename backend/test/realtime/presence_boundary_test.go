package realtime_test

import (
	"context"
	"testing"
	"testing/synctest"
	"time"

	"github.com/CodeWarrior-debug/perspectize/backend/internal/adapters/realtime"
	"github.com/CodeWarrior-debug/perspectize/backend/internal/core/domain"
	"github.com/stretchr/testify/assert"
)

// Once a user's last connection has closed and OFFLINE has gone out, the
// tracker holds nothing for them, so their next connection is a first
// connection again and publishes ONLINE.
func TestPresenceSession_ConnectAfterOfflineIsFirstAgain(t *testing.T) {
	synctest.Test(t, func(t *testing.T) {
		tracker := realtime.NewPresenceTracker()
		notifier := &stubNotifier{}
		repo := presenceStubThreadRepo{ids: []int{7}}

		ctx, cancel := context.WithCancel(context.Background())
		go realtime.RunPresenceSession(ctx, tracker, notifier, repo, 42, testCfg)
		synctest.Wait()
		cancel()
		time.Sleep(3 * testCfg.OfflineGrace)
		assert.Equal(t, 1, notifier.count(domain.PresenceOffline), "OFFLINE after the last connection closed")

		ctx2, cancel2 := context.WithCancel(context.Background())
		defer cancel2()
		go realtime.RunPresenceSession(ctx2, tracker, notifier, repo, 42, testCfg)
		synctest.Wait()
		assert.Equal(t, 2, notifier.count(domain.PresenceOnline), "the next connection publishes ONLINE again")
	})
}
