package main

import (
	"fmt"
	"log/slog"
	"os"

	"github.com/CodeWarrior-debug/perspectize/backend/internal/adapters/assistant"
	"github.com/CodeWarrior-debug/perspectize/backend/internal/config"
	portservices "github.com/CodeWarrior-debug/perspectize/backend/internal/core/ports/services"
	"github.com/CodeWarrior-debug/perspectize/backend/internal/core/services"
	"github.com/CodeWarrior-debug/perspectize/backend/internal/server"
)

// wireAssistant builds the in-app assistant (Jeeves) when JEEVES_ENABLED is on
// and sets it on apiDeps. Off leaves apiDeps.Assistant nil.
func wireAssistant(apiDeps *server.Deps, cfg config.AssistantConfig, perspectives portservices.PerspectiveService, content portservices.ContentService) error {
	if !cfg.Enabled {
		return nil
	}
	if os.Getenv("ANTHROPIC_API_KEY") == "" {
		slog.Warn("JEEVES_ENABLED is true but ANTHROPIC_API_KEY is empty; assistant replies will fail")
	}
	svc, err := assistant.NewJeeves(assistant.JeevesConfig{
		Model:     cfg.Model,
		MaxRounds: cfg.MaxRounds,
		Limiter:   services.NewSlidingWindowLimiter(assistant.DefaultRateLimit, assistant.DefaultRateWindow),
		Data:      assistant.NewPerspectiveData(perspectives, content),
	})
	if err != nil {
		return fmt.Errorf("assistant: %w", err)
	}
	apiDeps.Assistant = svc
	slog.Info("assistant enabled", "model", cfg.Model)
	return nil
}
