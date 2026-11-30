package domain

// Keys in a claim's custom_fields that the claim edit writes.
const (
	// ClaimContextKey holds the sanitised HTML of the optional context block.
	ClaimContextKey = "contextHtml"
	// ClaimRelatedKey holds the IDs of the content items a claim links to, as JSON numbers.
	ClaimRelatedKey = "relatedContentIds"
)

// Limits on the optional claim fields.
const (
	MaxClaimContextChars = 20000
	MaxClaimRelatedItems = 50
)

// ClaimChange is one edit to a claim, built from the row as it is locked.
type ClaimChange struct {
	Text, HTML string
	// Set holds custom_fields keys to write. It never holds ClaimRelatedKey:
	// the repository owns that key and writes it from Related.
	Set map[string]any
	// Remove lists custom_fields keys to delete.
	Remove []string
	// Related nil keeps the stored links. An empty list clears all of them.
	// A non-empty list replaces them, keeping stored links the owner cannot read.
	Related *[]int
	// Privacy nil keeps the stored privacy.
	Privacy *Privacy
}
