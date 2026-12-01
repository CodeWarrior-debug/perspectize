package services

import "github.com/CodeWarrior-debug/perspectize/backend/internal/core/domain"

// MessageHub delivers messaging events to live subscribers. The GraphQL
// subscription resolvers depend on this port; the realtime adapter implements it.
type MessageHub interface {
	// Subscribe streams the events of one thread to userID. The returned func
	// ends the subscription and must be called once the stream is no longer read.
	Subscribe(threadID, userID int) (<-chan domain.ThreadEvent, func())

	// SubscribeInbox streams userID's inbox events across all of their threads.
	// The returned func ends the subscription.
	SubscribeInbox(userID int) (<-chan domain.InboxEvent, func())
}
