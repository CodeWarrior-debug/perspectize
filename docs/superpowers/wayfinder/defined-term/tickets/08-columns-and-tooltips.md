# Columns and tooltips for both types

Type: `wayfinder:grilling` (HITL) · Status: closed · Blocked by: [Definition identity, editing and lazy creation](05-definition-identity-and-editing.md) · Claimed by: none

## Question

Which columns does each type show by default, and what do the header, cell and details tooltips say? Answer the five "informed decision" questions from Decision 8 for both types: what is it (term, first definition line), how big (number of definitions, length of the text), how current (the dictionary "as of" date; custom definitions have the date added), how well received (perspective count and agreement, since dictionaries carry no popularity), and what is in it (full definitions on demand). Settle the Term column on Definition rows, the source column (dictionary or person), which fields are sortable (each needs a SQL path in `helpers.go`), and the solo-view and mixed-view column sets.

## Decision

Decided by the owner 2026-12-01. Definitions are not grid rows ([ADR 0003](../../../../adr/0003-term-definitions-table.md)), so only the Term type has columns. The default set is the six in the [spec §7](../../../specs/2026-11-29-defined-term-content-type-design.md#7-grid-details-view-and-tooltips-ticket-08-columns-decided-decisions-6-and-8): Perspectize, Term (with its first dictionary sense), Definitions, Category, Dictionary as of, Added. A term's perspective count is **term-only**: perspectives on a definition are counted on that definition in the details view, not rolled into the term's row (spec §5). The tooltip wording in §7 is still a draft, settled in the designer preview (ticket 11).
