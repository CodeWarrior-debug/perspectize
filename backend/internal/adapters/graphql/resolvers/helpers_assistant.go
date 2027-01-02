package resolvers

import (
	"github.com/CodeWarrior-debug/perspectize/backend/internal/adapters/graphql/model"
	"github.com/CodeWarrior-debug/perspectize/backend/internal/core/domain"
)

// assistantEventToModel maps a domain assistant event onto the GraphQL
// AssistantEvent union.
func assistantEventToModel(e domain.AssistantEvent) model.AssistantEvent {
	switch e.Kind {
	case domain.AssistantEventText:
		return &model.AssistantTextDelta{Text: e.Text}
	case domain.AssistantEventTool:
		return &model.AssistantToolActivity{Name: e.ToolName}
	case domain.AssistantEventDone:
		citations := e.Citations
		if citations == nil {
			citations = []string{} // non-null list in the schema
		}
		return &model.AssistantDone{Stop: e.Stop, Citations: citations, InputTokens: e.InputTokens, OutputTokens: e.OutputTokens}
	default:
		return &model.AssistantError{Message: e.Message}
	}
}
