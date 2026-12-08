package services

import (
	"context"
	"fmt"
	"strings"
	"unicode/utf8"

	"github.com/CodeWarrior-debug/perspectize/backend/internal/core/domain"
)

// SetImportItemLabels replaces the labels of staged rows and of the pages
// already imported from them. The whole request is checked before anything is
// written.
func (s *ImportService) SetImportItemLabels(ctx context.Context, actor *domain.AuthenticatedUser, sourceID int, items []domain.ItemLabels) (domain.SetLabelsResult, error) {
	var none domain.SetLabelsResult
	if !isImportAdmin(actor) {
		return none, fmt.Errorf("%w: only an admin may set labels on an import", domain.ErrForbidden)
	}
	if len(items) == 0 || len(items) > domain.MaxStagedFileItems {
		return none, fmt.Errorf("%w: send 1 to %s entries", domain.ErrInvalidInput, formatThousands(domain.MaxStagedFileItems))
	}

	clean := make([]domain.ItemLabels, len(items))
	seen := make(map[string]bool, len(items))
	for i, it := range items {
		id := strings.TrimSpace(it.ExternalID)
		if id == "" || utf8.RuneCountInString(id) > maxFileExternalIDChars {
			return none, fmt.Errorf("%w: entry %d: externalId must be 1-%d characters", domain.ErrInvalidInput, i+1, maxFileExternalIDChars)
		}
		if seen[id] {
			return none, fmt.Errorf("%w: entry %d: externalId %q appears twice", domain.ErrInvalidInput, i+1, id)
		}
		seen[id] = true
		labels, err := domain.NormaliseLabels(it.Labels)
		if err != nil {
			return none, fmt.Errorf("entry %d: %w", i+1, err)
		}
		if labels == nil {
			labels = []string{}
		}
		clean[i] = domain.ItemLabels{ExternalID: id, Labels: labels}
	}

	result, err := s.repo.SetItemLabels(ctx, sourceID, clean)
	if err != nil {
		return none, fmt.Errorf("setting labels: %w", err)
	}
	return result, nil
}
