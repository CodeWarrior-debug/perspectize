package main

import (
	"fmt"
	"log/slog"

	"github.com/CodeWarrior-debug/perspectize/backend/internal/adapters/assistant"
	"github.com/CodeWarrior-debug/perspectize/backend/internal/core/ports/services"
	"github.com/CodeWarrior-debug/perspectize/backend/internal/server"
)

// wireWebMCP sets the read-only assistant tools for the browser's own agent
// (WebMCP) when enabled. Those tools need no model and no API key. Off leaves
// apiDeps.ToolRunner nil, so the runAssistantTool and assistantTools queries
// report the feature as disabled.
func wireWebMCP(apiDeps *server.Deps, enabled bool, perspectives services.PerspectiveService, content services.ContentService) error {
	if !enabled {
		return nil
	}
	toolRunner, err := assistant.NewToolRunner(assistant.NewPerspectiveData(perspectives, content))
	if err != nil {
		return fmt.Errorf("assistant tools: %w", err)
	}
	apiDeps.ToolRunner = toolRunner
	slog.Info("assistant WebMCP tools enabled")
	return nil
}
