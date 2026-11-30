package services

import (
	"encoding/json"

	"github.com/CodeWarrior-debug/perspectize/backend/internal/core/domain"
	portservices "github.com/CodeWarrior-debug/perspectize/backend/internal/core/ports/services"
)

// claimEditChange builds the change an edit writes, from the claim as the
// repository has locked it. An unsent effective date keeps the stored one, and
// evaluateBy is removed unless the edit sends it.
func claimEditChange(current *domain.Content, text string, input portservices.UpdateClaimInput) (domain.ClaimChange, error) {
	effectiveIn := input.EffectiveDate
	if effectiveIn == nil || *effectiveIn == "" {
		effectiveIn = storedClaimEffectiveDate(current)
	}
	effective, evaluate, err := claimDates(effectiveIn, input.EvaluateBy)
	if err != nil {
		return domain.ClaimChange{}, err
	}
	change := domain.ClaimChange{
		Text:    text,
		HTML:    claimHTML(text),
		Set:     map[string]any{"effectiveDate": effective},
		Privacy: input.Privacy,
	}
	if evaluate != nil {
		change.Set["evaluateBy"] = *evaluate
	} else {
		change.Remove = []string{"evaluateBy"}
	}
	return change, nil
}

// storedClaimEffectiveDate returns the effective date a claim already holds. A
// claim with no stored date returns nil, and claimDates then falls back to today.
func storedClaimEffectiveDate(current *domain.Content) *string {
	var fields map[string]json.RawMessage
	if json.Unmarshal(current.CustomFields, &fields) != nil {
		return nil
	}
	var effective string
	if json.Unmarshal(fields["effectiveDate"], &effective) != nil {
		return nil
	}
	return &effective
}
