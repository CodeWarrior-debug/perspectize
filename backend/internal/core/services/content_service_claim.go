package services

import (
	"context"
	"encoding/json"
	"fmt"
	"html"
	"regexp"
	"strings"
	"time"
	"unicode"
	"unicode/utf8"

	"github.com/CodeWarrior-debug/perspectize/backend/internal/core/domain"
	portservices "github.com/CodeWarrior-debug/perspectize/backend/internal/core/ports/services"
)

// claimDateLayout is the only accepted format for a claim's dates.
const claimDateLayout = "2006-01-02"

// claimPrivacy resolves a claim's privacy: nil is PUBLIC, and only the two
// real values are accepted.
func claimPrivacy(p *domain.Privacy) (domain.Privacy, error) {
	if p == nil {
		return domain.PrivacyPublic, nil
	}
	if *p != domain.PrivacyPublic && *p != domain.PrivacyPrivate {
		return "", fmt.Errorf("%w: privacy must be PUBLIC or PRIVATE", domain.ErrInvalidInput)
	}
	return *p, nil
}

// normalizeClaimText trims the text, collapses whitespace runs to one space,
// and enforces the claim rules: at least two words (a word is a whitespace
// separated token holding a letter or digit) and at most ClaimMaxLength runes.
func normalizeClaimText(raw string) (string, error) {
	text := strings.Join(strings.Fields(raw), " ")
	words := 0
	for _, tok := range strings.Fields(text) {
		if strings.IndexFunc(tok, func(r rune) bool { return unicode.IsLetter(r) || unicode.IsDigit(r) }) >= 0 {
			words++
		}
	}
	if words < 2 {
		return "", fmt.Errorf("%w: claim must contain at least two words", domain.ErrInvalidInput)
	}
	if utf8.RuneCountInString(text) > domain.ClaimMaxLength {
		return "", fmt.Errorf("%w: claim must be at most %d characters", domain.ErrInvalidInput, domain.ClaimMaxLength)
	}
	return text, nil
}

// claimHTML renders claim text as safe HTML: the text is escaped first, so
// typed markup stays inert, then passed through the review sanitiser.
func claimHTML(text string) string {
	return sanitizeReview(html.EscapeString(text))
}

// claimImageTag finds an image in sanitised context. An image has no text, but
// it is content a reader sees.
var claimImageTag = regexp.MustCompile(`(?i)<img[\s/>]`)

// cleanClaimContext returns the stored form of a context block. The HTML goes
// through the review sanitiser. Output with neither visible text nor an image
// (an empty editor's <p><br></p>, or a link with no text) returns "", which
// tells the caller to clear the block. Any other result over
// MaxClaimContextChars runes is invalid input.
func cleanClaimContext(raw string) (string, error) {
	cleaned := sanitizeReview(raw)
	if visibleText(cleaned) == "" && !claimImageTag.MatchString(cleaned) {
		return "", nil
	}
	if utf8.RuneCountInString(cleaned) > domain.MaxClaimContextChars {
		return "", fmt.Errorf("%w: claim context must be at most %d characters", domain.ErrInvalidInput, domain.MaxClaimContextChars)
	}
	return cleaned, nil
}

// validateClaimRelated checks the related items a claim links to: each is a
// positive ID, none repeats, there are at most MaxClaimRelatedItems, and none is
// the claim itself. claimID is 0 on create, where no ID can match.
func validateClaimRelated(ids []int, claimID int) error {
	if len(ids) > domain.MaxClaimRelatedItems {
		return fmt.Errorf("%w: a claim can link at most %d items", domain.ErrInvalidInput, domain.MaxClaimRelatedItems)
	}
	seen := make(map[int]bool, len(ids))
	for _, id := range ids {
		switch {
		case id <= 0:
			return fmt.Errorf("%w: related content id must be a positive integer", domain.ErrInvalidInput)
		case id == claimID:
			return fmt.Errorf("%w: a claim cannot link to itself", domain.ErrInvalidInput)
		case seen[id]:
			return fmt.Errorf("%w: related content id %d is listed twice", domain.ErrInvalidInput, id)
		}
		seen[id] = true
	}
	return nil
}

// sentClaimDate returns a date the client sent. Nil or empty means unset.
func sentClaimDate(raw *string) *string {
	if raw == nil || *raw == "" {
		return nil
	}
	return raw
}

// validateClaimDates checks the dates a claim will hold: each present date is
// YYYY-MM-DD, and evaluate-by is not before effective. An absent date is not
// checked, so a claim with no effective date can carry an evaluate-by alone.
func validateClaimDates(effective, evaluate *string) error {
	var effectiveDate time.Time
	if effective != nil {
		parsed, err := time.Parse(claimDateLayout, *effective)
		if err != nil {
			return fmt.Errorf("%w: effective date must be YYYY-MM-DD", domain.ErrInvalidInput)
		}
		effectiveDate = parsed
	}
	if evaluate == nil {
		return nil
	}
	evaluateDate, err := time.Parse(claimDateLayout, *evaluate)
	if err != nil {
		return fmt.Errorf("%w: evaluate-by date must be YYYY-MM-DD", domain.ErrInvalidInput)
	}
	if effective != nil && evaluateDate.Before(effectiveDate) {
		return fmt.Errorf("%w: evaluate-by date cannot be before the effective date", domain.ErrInvalidInput)
	}
	return nil
}

// claimCustomFields encodes a new claim's custom fields. Only what was sent is
// written. With nothing to write it returns nil, which stores SQL NULL.
func claimCustomFields(effective, evaluate *string, contextHTML string) (json.RawMessage, error) {
	fields := map[string]string{}
	if effective != nil {
		fields["effectiveDate"] = *effective
	}
	if evaluate != nil {
		fields["evaluateBy"] = *evaluate
	}
	if contextHTML != "" {
		fields[domain.ClaimContextKey] = contextHTML
	}
	if len(fields) == 0 {
		return nil, nil
	}
	raw, err := json.Marshal(fields)
	if err != nil {
		return nil, fmt.Errorf("failed to marshal claim fields: %w", err)
	}
	return raw, nil
}

// storedClaimDates reads the dates a claim already holds. A missing or malformed
// value reads as unset.
func storedClaimDates(current *domain.Content) (string, *string) {
	var fields map[string]json.RawMessage
	if json.Unmarshal(current.CustomFields, &fields) != nil {
		return "", nil
	}
	var effective, evaluate string
	_ = json.Unmarshal(fields["effectiveDate"], &effective)
	if json.Unmarshal(fields["evaluateBy"], &evaluate) != nil || evaluate == "" {
		return effective, nil
	}
	return effective, &evaluate
}

// LockedClaimIDs reports which of the given claims another user depends on. The
// caller reads it for isLocked. A locked claim's text, context, related items and
// privacy cannot change. IDs must be positive.
func (s *ContentService) LockedClaimIDs(ctx context.Context, ids []int) (map[int]bool, error) {
	for _, id := range ids {
		if id <= 0 {
			return nil, fmt.Errorf("%w: content id must be a positive integer", domain.ErrInvalidInput)
		}
	}
	locked, err := s.repo.LockedClaimIDs(ctx, ids)
	if err != nil {
		return nil, fmt.Errorf("failed to check claim locks: %w", err)
	}
	return locked, nil
}

// claimEditChange builds the change an edit writes, from the claim as the
// repository has locked it. The dates are checked as the claim will hold them:
// a sent value, else the stored one. An omitted date is left out of the change,
// so the stored value survives. The caller has already cleaned the context
// (nil keeps the stored block, "" clears it) and checked the related items.
func claimEditChange(current *domain.Content, text string, input portservices.UpdateClaimInput, contextHTML *string) (domain.ClaimChange, error) {
	storedEffective, storedEvaluate := storedClaimDates(current)
	change := domain.ClaimChange{
		Text:    text,
		HTML:    claimHTML(text),
		Set:     map[string]any{},
		Privacy: input.Privacy,
	}

	clearEvaluate := input.ClearEvaluateBy || (input.EvaluateBy != nil && *input.EvaluateBy == "")
	evaluateSent := input.EvaluateBy != nil || input.ClearEvaluateBy
	effective := sentClaimDate(input.EffectiveDate)
	resultEvaluate := storedEvaluate
	switch {
	case clearEvaluate:
		resultEvaluate = nil
		change.Remove = append(change.Remove, "evaluateBy")
	case input.EvaluateBy != nil:
		resultEvaluate = input.EvaluateBy
		change.Set["evaluateBy"] = *input.EvaluateBy
	}

	if effective != nil || evaluateSent {
		resultEffective := storedEffective
		if effective != nil {
			resultEffective = *effective
		}
		if err := validateClaimDates(sentClaimDate(&resultEffective), resultEvaluate); err != nil {
			return domain.ClaimChange{}, err
		}
	}
	if effective != nil {
		change.Set["effectiveDate"] = *effective
	}

	if contextHTML != nil {
		if *contextHTML == "" {
			change.Remove = append(change.Remove, domain.ClaimContextKey)
		} else {
			change.Set[domain.ClaimContextKey] = *contextHTML
		}
	}
	// A non-nil empty slice clears the links; the repository keeps any the owner cannot read.
	if input.RelatedContentIDs != nil {
		related := append([]int{}, *input.RelatedContentIDs...)
		change.Related = &related
	}
	return change, nil
}
