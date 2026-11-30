package repositories

import "context"

// MessageRetentionRepository is the port the message retention sweep uses to
// prune old messages.
type MessageRetentionRepository interface {
	// PruneToNewest deletes every message except the newest keep in each thread
	// and returns the number of rows deleted. Surviving rows keep their seq values.
	PruneToNewest(ctx context.Context, keep int) (int64, error)
}
