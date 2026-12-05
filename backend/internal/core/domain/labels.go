package domain

import (
	"fmt"
	"strings"
	"unicode/utf8"
)

// Limits on the labels one item or page carries.
const (
	MaxLabelsPerItem = 10
	MaxLabelChars    = 60
)

// ItemLabels sets the labels of the staged row with this external id. An empty
// list removes them.
type ItemLabels struct {
	ExternalID string
	Labels     []string
}

// SetLabelsResult reports what setting labels changed.
type SetLabelsResult struct {
	ItemsUpdated       int
	PagesUpdated       int
	UnknownExternalIDs []string
}

// NormaliseLabels trims each label and drops repeats, keeping the order given.
// No labels is nil, so an empty list is never stored. A blank or over-long
// label, or too many of them, is ErrInvalidInput.
func NormaliseLabels(in []string) ([]string, error) {
	var out []string
	seen := make(map[string]bool, len(in))
	for _, raw := range in {
		label := strings.TrimSpace(raw)
		if label == "" || utf8.RuneCountInString(label) > MaxLabelChars {
			return nil, fmt.Errorf("%w: a label must be 1-%d characters", ErrInvalidInput, MaxLabelChars)
		}
		if !seen[label] {
			seen[label] = true
			out = append(out, label)
		}
	}
	if len(out) > MaxLabelsPerItem {
		return nil, fmt.Errorf("%w: at most %d labels", ErrInvalidInput, MaxLabelsPerItem)
	}
	return out, nil
}
