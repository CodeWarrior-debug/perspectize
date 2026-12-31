package repositories

import "context"

// MessageRetentionPruner is the port the retention sweep uses to prune old
// messages. It is kept apart from MessageRepository so that the sweep's single
// operation does not widen the interface every messaging test double implements.
type MessageRetentionPruner interface {
	// PruneToNewest deletes every message except the newest maxPerThread in each
	// thread and returns the number of rows deleted. Surviving rows keep their seq
	// values. maxPerThread <= 0 deletes nothing and returns (0, nil).
	PruneToNewest(ctx context.Context, maxPerThread int) (int64, error)
}
