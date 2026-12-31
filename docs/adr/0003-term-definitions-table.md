# 0003: Definitions live in their own table, not as content

**Status:** Accepted · **Date:** 2026-11-30

## Context

The Defined term type ([spec](../superpowers/specs/2026-11-29-defined-term-content-type-design.md)) needs many definitions per term: every Wiktionary sense plus the ones people write. The first design (wayfinder map, 2026-11-14) made each definition a content row of its own type, `TERM_DEFINITION`, created lazily when someone used it. Under that design, a dictionary sense lived in the term's JSON until it was used and then moved to a content row, so one meaning had two shapes, and the code had to judge when to switch.

The owner does not want enrichment tables for most content types: type-specific data normally lives in `content.response`.

## Decision

- The term is content (`DEFINED_TERM`).
- Every definition, dictionary or custom, is a row in `term_definitions`. Its `parent_content_id` points at the term, and that is how a term's definitions are loaded.
- A perspective on a definition keeps the term as its `content_id` and adds `term_definition_id`. References from perspective text point at the `term_definitions` row.
- There is no `TERM_DEFINITION` content type.

This is a deliberate exception to "no enrichment tables". A term's definitions are many, are each the target of perspectives, are paged on demand, and will each be judged. JSON inside the term row can't hold that cheaply, and content rows add a second identity path and grid rows nobody asked for.

## Consequences

- One shape per definition from the start; nothing is created lazily.
- Definitions are not grid rows. They appear in the term's details view and on perspectives.
- The perspective uniqueness index widens from `(user_id, content_id, privacy)` to include `term_definition_id`, so a person can hold a perspective on each definition of a term.
- Future judging adds a status column to this table, not a new content state.
- Other types should not copy this table pattern without the same reasons: many children per item, each one a target of perspectives.
