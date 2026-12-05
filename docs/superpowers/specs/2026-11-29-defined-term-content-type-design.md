# Defined term content type (`DEFINED_TERM`) and its definitions: Design

Status: **proposal, partly reviewed.** Request (2026-11-29): a complete content-type proposal for "term", built on good dictionary API(s). The design starts from the [defined-term wayfinder map](../wayfinder/defined-term/map.md) (charted 2026-11-14, merged in PR 735). Owner decisions from the 2026-11-30 review are marked **Decided**. Anything else is a **Proposed default** and stays open until the owner confirms it.

Research: [03 source reliability](../wayfinder/defined-term/research/03-dictionary-source-reliability.md) · [02 licence](../wayfinder/defined-term/research/02-wiktionary-licence-obligations.md) · [01 Datamuse](../wayfinder/defined-term/research/01-datamuse-suggestions.md) · [04 sources refresh](../wayfinder/defined-term/research/04-dictionary-sources-refresh.md) (Wiktionary re-probe, WordNet, Wikidata Lexemes, Easton's).
ADR: [0003: definitions live in their own table, not as content](../../adr/0003-term-definitions-table.md).
Preview: none yet (ticket 11; build it with the `content-type-preview` skill once the columns are confirmed).
Plan: none yet (`superpowers:writing-plans` after review).

## Scope

A **Defined term** is a word or phrase ("worship", "born again", "sola scriptura"), stored as content. A **Definition** is one meaning of it, either taken from the dictionary or written by a person, stored as a row in `term_definitions` under its term. People write perspectives on a term or on one of its definitions, and later reference a definition from a perspective (§9) so it is clear which meaning they mean.

**In v1:** add a term by typing it; every Wiktionary sense written to `term_definitions` at add time, with an "as of" date and credit; custom definitions; perspectives on a term or on one definition; the term details view, which pages through its definitions; the Discover search tab; as-you-type suggestions.

**Not in v1:** the `@` reference picker (**Decided:** a second PR); judging whether a new custom definition is warranted (it uses the upcoming judge feature, §3); refreshing a stored dictionary entry; pronunciation, etymology and audio; any source except Wiktionary; languages other than English; definitions as grid rows; fill-in-the-blank definitions.

## 0. Where it stands (2026-11-30)

| Area | State |
|---|---|
| Application code | **none.** No enum value, adapter, migration or UI. |
| Glossary | Defined term, Definition, Dictionary/Custom definition are in `docs/glossary/content-types/GLOSSARY.md` (Definition updated for this model). |
| Wayfinder tickets | 01, 02, 03 (research), 04, 05, 06 (decided 2026-11-30) and 08, 12 (decided 2026-12-01) are closed. 07 has its timing decided and its details proposed. 09, 10, 11, 13 are open. |
| Source | Wiktionary `page/definition` returned 200 for `worship`, `born again`, `Holy Spirit` and `sola_scriptura` from a local machine on 2026-11-29 (research 04). The deploy-host probe (ticket 13) is still open. |

## 1. Dictionary source (Decisions 1 and 9)

**Settled on the map:** Wiktionary only, called from the Go backend once per term, when the term is first added.

| Role | Source | Endpoint | Why |
|---|---|---|---|
| Definitions | Wiktionary REST | `GET https://en.wiktionary.org/api/rest_v1/page/definition/{title}` | the origin of the data; senses grouped by part of speech; phrases work. 200 requests per minute for an identified client. |
| Suggestions (**Decided**, ticket 12) | Wiktionary Action API | `GET https://en.wiktionary.org/w/api.php?action=opensearch&search={prefix}&limit=8&namespace=0` | same vendor, same User-Agent, no key, not part of RESTBase. Datamuse needs a key from 2027-02-01. |
| Fallback (built only if needed) | Kaikki / Wiktextract bulk JSONL | raw file filtered to `lang_code = "en"` | removes the runtime dependency if `rest_v1` is removed |
| Later sources (not v1) | Open English WordNet (CC BY 4.0), Easton's Bible Dictionary (public domain) | bulk loads | research 04; each is a new `source` value, with no migration |

**Rejected:** Free Dictionary API (one maintainer, outages, 404s on common phrases), Merriam-Webster (non-commercial only), Wordnik (no caching allowed), Wikidata Lexemes as a definition source (2 senses for "worship" against Wiktionary's 14).

**Client rules (adapter `backend/internal/adapters/wiktionary`):**

- User-Agent `PerspectizeBot/1.0 (+<contact>)`. The contact is the owner's choice (ticket 13). Never user data.
- A 5-second timeout and one retry on 429/5xx with `Retry-After`. A process-wide token bucket of 100 requests per minute (half the published limit, per `.docs/CAPACITY_TESTING.md`), recorded in `.docs/CAPACITY_REGISTER.md`.
- Sanitise the definition HTML to text, keeping only the link text (`<a>` becomes its text; drop `<span class="usage-label-sense">` wrappers but keep their text in parentheses).
- Keep `en` only and ignore `other` (Jamaican Creole and so on).
- **Do not store `examples`** (licence research: they are often quotations with their own copyright).
- A failure never blocks the add. The term is saved with `dictionary.status` set to `NOT_FOUND`, `ERROR` or `RATE_LIMITED`, and with no dictionary definitions.

**Licence (settled by research 02):** every dictionary definition shows "From Wiktionary · CC BY-SA 4.0" with links to the page and the licence. Dictionary text is read-only. "Write my own" starts blank. The lawyer review of the nine listed items happens before launch, not before build.

## 2. Storage model (**Decided**, ticket 04)

**`content` holds the term. `term_definitions` holds every one of its senses. Each sense points at its term through `parent_content_id`.** A definition is never a content row, so there is no `TERM_DEFINITION` content type. The owner does not want enrichment tables for most content types; ADR 0003 records why this one is the exception.

### The term (`content`, `content_type = 'DEFINED_TERM'`, label "Term")

| Field | Value |
|---|---|
| Identity | `lower(trim(collapse_spaces(term)))` + `en` |
| `content.url` (unique, the dedupe key) | `https://en.wiktionary.org/wiki/{Title}`, the Wiktionary page, kept even when the page does not exist |
| `content.name` | the term as first typed, trimmed ("Holy Spirit") |
| Privacy | public |

`content.response` keeps only the fetch metadata. The senses are in the table.

```jsonc
{
  "schemaVersion": 1,
  "term": "worship",                 // identity form, lowercased
  "display": "worship",              // as first typed
  "lang": "en",
  "wiktionaryTitle": "worship",      // the page that answered; null when none did
  "dictionary": {
    "status": "OK",                  // OK | NOT_FOUND | ERROR | RATE_LIMITED
    "fetchedAt": "2026-11-29T02:00:00Z",
    "source": "WIKTIONARY",
    "credit": "From Wiktionary · CC BY-SA 4.0",
    "senseCount": 14                 // dictionary senses written to term_definitions
  }
}
```

**Wiktionary title.** The first letter is case-sensitive on Wiktionary ("Holy Spirit" and "holy spirit" can be different pages). Try the term as typed, then all lowercase, and store whichever page returned English definitions as `wiktionaryTitle`. The identity key stays lowercased, so "Worship" and "worship" are one term.

### The definitions (`term_definitions`)

Migration `0000NN_add_term_definitions` (the number is provisional; take the next free one on `main` before merge):

```sql
CREATE TABLE IF NOT EXISTS term_definitions (
  id                SERIAL      PRIMARY KEY,
  parent_content_id INTEGER     NOT NULL REFERENCES content(id) ON DELETE RESTRICT,  -- the DEFINED_TERM row
  source            TEXT        NOT NULL CHECK (source IN ('WIKTIONARY', 'CUSTOM')),
  sense_key         TEXT        NULL,      -- dictionary only: "{posIndex}.{senseIndex}" in Wiktionary order
  part_of_speech    TEXT        NULL,      -- Noun, Verb, Adjective, Adverb, Phrase, Proper noun, Other
  text              TEXT        NOT NULL CHECK (char_length(text) BETWEEN 1 AND 1000),
  usage_note        TEXT        NULL CHECK (usage_note IS NULL OR char_length(usage_note) <= 300),  -- custom only
  normalized_hash   TEXT        NOT NULL,  -- sha256 of the normalised text (§3)
  position          INTEGER     NOT NULL,  -- dictionary order; custom rows after all dictionary rows
  added_by_user_id  INTEGER     NULL REFERENCES users(id) ON DELETE RESTRICT,  -- null for dictionary rows
  created_at        TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at        TIMESTAMPTZ NOT NULL DEFAULT now(),
  CONSTRAINT term_definitions_unique_text UNIQUE (parent_content_id, normalized_hash),
  CONSTRAINT term_definitions_dictionary_key CHECK ((source = 'CUSTOM') = (sense_key IS NULL))
);
-- down: DROP TABLE IF EXISTS term_definitions;
```

- **Loading a term's definitions** is `WHERE parent_content_id = $1 ORDER BY source = 'CUSTOM', position`, paged. The unique constraint's index leads with `parent_content_id`, so no separate index is needed.
- **`source` is TEXT with a CHECK, not a Postgres enum,** so adding `WORDNET` or `EASTON` later only changes the CHECK.
- **User deletion:** `added_by_user_id` must go into `UserService.Delete`'s reassignment list, like every other owner column (`backend/CLAUDE.md`).
- **Dictionary rows are written at fetch,** all senses in one batch insert inside the add transaction. A typical term has 1 to 30 senses. A very long entry ("set", about 400 senses) is capped at 200 rows; `dictionary.senseCount` stores the true total and the details view says "Showing the first 200 of 430 senses from Wiktionary".

### Perspectives on a definition

A perspective on a definition keeps `perspectives.content_id` = the term and adds the definition:

```sql
ALTER TABLE perspectives ADD COLUMN IF NOT EXISTS term_definition_id INTEGER NULL
  REFERENCES term_definitions(id) ON DELETE RESTRICT;
-- The existing rule is one perspective per (user, content, privacy). Widen it so a
-- person can hold a perspective on each definition of a term, plus one on the term itself.
DROP INDEX IF EXISTS uq_perspectives_user_content_privacy;
CREATE UNIQUE INDEX IF NOT EXISTS uq_perspectives_user_content_definition_privacy
  ON perspectives (user_id, content_id, COALESCE(term_definition_id, 0), privacy)
  WHERE content_id IS NOT NULL;
-- down: restore the old index (fails if a user now holds two perspectives on one term; the down file says so).
```

- **Why the term stays in `content_id`:** every existing perspective query, privacy check, count and grid column keys on `content_id`. A perspective on "worship, definition 3" then shows under "worship" everywhere with no change, and its definition is an extra fact on it.
- **Validation (service, `ErrInvalidInput`):** when `term_definition_id` is set, that row's `parent_content_id` must equal the perspective's `content_id`.
- **Counts:** a definition's perspective count is `COUNT(*) WHERE term_definition_id = $1`, batched by a dataloader keyed by definition id. Add an index on `perspectives(term_definition_id)` only with measured `EXPLAIN` evidence (db-migration agent rule).

## 3. Definition identity, editing and judging (**Decided**, ticket 05)

**Normalisation for identity (Decided: light):** Unicode NFC, trim, collapse internal whitespace, lowercase, strip one trailing `.`, `;` or `:`. Other punctuation stays. So "devotion to a deity" and "Devotion to a deity." are the same definition; "devotion to a deity!" is different.

**Typing a dictionary sense word for word** produces the same hash. The insert hits `term_definitions_unique_text`, the service returns the existing dictionary row with `alreadyExisted: true`, and the form says "This matches dictionary definition 3. We used that one."

**Custom definition fields (Decided):** text (1 to 1,000 characters), an optional part of speech, and an optional usage note (up to 300 characters). There is no example field, which keeps quoted text out.

**Editing (Decided):** the adder may edit a custom definition's text until anyone else has a perspective on it or a reference to it. After that it is locked, the same rule as for claims, which lock once others depend on them. An edit that collides with another definition under the same term is refused with "That definition already exists" and a link to it. Dictionary definitions are never editable.

**Judging a new sense (later).** The upcoming judge feature will decide whether a proposed change is acceptable. The same check fits a new custom definition: is it a real new sense of the term, or a duplicate, a joke or a perspective in disguise? v1 accepts custom definitions as they are, and the table has no status column yet. When judging ships, it adds one (for example `PROPOSED | ACCEPTED | REJECTED`) and hides unaccepted rows from other people. Nothing in v1 blocks that.

## 4. Who sees a custom definition (**Decided**, ticket 06)

- **Always public.** A private take on a word belongs in a perspective, which has its own privacy (ADR 0002).
- **No type-specific abuse controls.** Custom definitions get the same treatment as every other content type: no extra rate limit, no extra moderation. Judging (§3) is where quality control arrives.
- Owner: `added_by_user_id`. They may edit it until it is locked (§3) and delete it while nothing depends on it.

## 5. Parent/child rules

| Rule | Behaviour |
|---|---|
| Adding a definition | needs its term. "Write my own" on a term not yet in the library adds the term first, in one transaction (the glossary's force-add). |
| No rollup (**Decided**, T8) | a term's perspective figures on its grid row count **only perspectives on the term itself** (`term_definition_id IS NULL`). Perspectives on a definition are counted on that definition, in the details view. Every per-content perspective aggregate gets that clause: the count and averages behind `perspectiveCount` / `averageRating` / `qualityRatingCount` (the `PerspectiveAggregateByContentID` loader), `visiblePerspectiveCount`, the `minPerspectiveCount` filter and the perspective-count sort. Only terms ever set the column, so the clause changes nothing for other types; one test per path pins it. |
| Delete | `ON DELETE RESTRICT`: a term with definitions cannot be deleted, and a definition with perspectives cannot be deleted. |
| Reparent | never. A definition belongs to its term for life. |

## 6. Add flows (Decision 5, the checklist's "Add form")

**A bare word is never auto-detected** (**Decided**, T10). `detectContentCandidates` recognises links and reference syntax and never guesses, and a plain word could be a title, a search or a term.

1. In the Add Content window, a typed value with no URL shows "No link detected" and the **Change type** select. Choosing **Term** turns the input into the term field.
2. The backend runs `previewDefinedTerm(term)` (read-only, Decision 8). It returns the fetched senses, `senseCount`, "as of", and `alreadyInLibrary` (with its id). Nothing is written.
3. The preview shows the term, the Wiktionary credit, the senses grouped by part of speech (the first 3 per group, then "show all 14"), and **Add term**. An existing term shows "Already in your Library" with Go to item, as for every type.
4. **NOT_FOUND:** "Wiktionary has no English entry for *sola scriptura*. You can still add it as a term and write your own definition." Then **Add term**.
5. After the add, the window closes and the term's details view opens, with **Write my own definition**.

API:

```graphql
createContentFromDefinedTerm(input: { term: String! }): CreateContentResult! @auth
createTermDefinition(input: CreateTermDefinitionInput!): CreateTermDefinitionResult! @auth
updateTermDefinition(id: IntID!, input: UpdateTermDefinitionInput!): TermDefinition! @auth   # refused once locked
deleteTermDefinition(id: IntID!): Boolean! @auth                                              # refused once anything depends on it

input CreateTermDefinitionInput { termID: IntID, term: String, text: String!, partOfSpeech: String, usageNote: String }
# exactly one of termID / term; term adds the term first

type TermDefinition {
  id: IntID!  term: Content!  source: DefinitionSource!  partOfSpeech: String
  text: String!  usageNote: String  credit: String  addedBy: User  createdAt: Time!
  perspectiveCount: Int!   # dataloaded
  editable: Boolean!       # false for dictionary rows and locked custom rows
}
enum DefinitionSource { WIKTIONARY CUSTOM }

extend type Content { termDefinitions(first: Int = 50, after: String): TermDefinitionConnection }  # DEFINED_TERM only
extend input CreatePerspectiveInput { termDefinitionID: IntID }
extend type Perspective { termDefinition: TermDefinition }   # dataloaded
```

Limits: term 1 to 80 characters, at most 6 words, letters, spaces, `-` and `'` only.

**Content policy:** no adult gate. Wiktionary labels vulgar terms "(vulgar)". They are stored as fetched, with the label in the text.

## 7. Grid, details view and tooltips (ticket 08, columns **Decided**; Decisions 6 and 8)

Definitions are not content, so **only terms are grid rows.** Definitions appear in the term's details view, and on perspectives as "on definition 3: *The devotion accorded to…*".

### Decision 8: the five questions

| Question | Term | Definition (in the details view and the Add preview) |
|---|---|---|
| What is it? | the term + its first dictionary sense | the text + part of speech |
| How big? | number of definitions (dictionary + custom) | n/a: a single line of text |
| How current? | dictionary "as of" date | the term's "as of" date (dictionary) or date added (custom) |
| How well received? | perspective count (on the term itself, not its definitions) | perspective count. Dictionaries carry no popularity, and the view says so once. |
| What's in it? | all definitions, on click | full text, usage note, credit or author |

### Default columns (`DEFINED_TERM`, header "Item" → "Term")

| # | Column | Source | Sort | Filter | Empty means |
|---|---|---|---|---|---|
| 1 | ◎ Perspectize | derived | shipped | shipped | — |
| 2 | Term | `name` + first dictionary sense as a subtitle (one lookup batched per page) | name (shipped) | search covers the term | — |
| 3 | Definitions | `COUNT(*)` from `term_definitions` (a correlated subquery in the sort expression, like the other computed sort keys) | server | number | "No definitions yet" |
| 4 | Category | shipped for all types | shipped | shipped | "No category set yet." |
| 5 | Dictionary as of | `response.dictionary.fetchedAt` | date | date | "Not in Wiktionary" |
| 6 | Added | `created_at` | shipped | shipped | — |

**Mixed view (All types):** the shared Item column shows "worship · Term".

**Header tooltips** (draft; the owner settles the wording in the designer preview, ticket 11): Definitions: "Dictionary senses plus definitions people wrote." Dictionary as of: "When Wiktionary's entry was copied. Perspectize does not refresh it." Perspectize, on a term: "Perspectives on the term itself. Perspectives on each definition are counted in the term's details."

### Details view (ticket 10)

The term, "From Wiktionary · CC BY-SA 4.0 · as of 2026-11-29", **Write my own definition**, then the definitions, paged at 50 through `termDefinitions`: dictionary senses first, in Wiktionary order, grouped by part of speech; then custom definitions, newest first (or by agreement once a definition-level agreement figure exists). Each definition row has its perspective count and **Add perspective**, which opens the editor with that definition set. Then perspectives on the term itself.

**Query budget:** one paged query on `term_definitions` plus one batched perspective-count query per page. That's two queries for a page of 50 definitions. A query-count test pins that, and a cache-contract test pins the TanStack key `['term-definitions', termID]` and its eviction after a create, edit or delete.

**Mobile card list:** term, first sense, "14 definitions".

**Previews (2026-12-01, for owner review):** [grid and details view](../../../tools/content-type-designer/previews/defined-term-activity.html) (built from [`defined-term.spec.json`](../../../.claude/skills/content-type-preview/examples/defined-term.spec.json)) and [add flows](../../../tools/content-type-designer/previews/defined-term-add.html). Dictionary senses in both are real Wiktionary text fetched that day.

**Pointer senses (found in the preview data).** Wiktionary's only English sense for "born again" is "Alternative spelling of born-again". Proposed: store it like any sense, render it as a link to the `born-again` term with an offer to add that term, and never follow it silently. "Holy Spirit" returns two Proper noun groups (two etymology sections); they stay as two groups in Wiktionary order.

## 8. Discover (Decision 7, ticket 09; settled on the map: search only)

- **Placement:** search only, no feed. Terms are typed, not browsed, and Wiktionary has no popularity data, so "trending" would be invented.
- **Search:** `suggestTerms(prefix)` through the backend (**Decided**, T9: Wiktionary opensearch, English titles only, a 24-hour cache by normalised prefix, debounced 250 ms, at least 2 characters). Picking a suggestion runs `previewDefinedTerm` and shows the preview card from §6.
- **Already in library:** the standard `LibraryStatus` badge through the `libraryItem` prop.
- **No match:** an "Add *x* as your own term" card.
- **Empty state:** the search box and the hint "Look up a word or phrase to see its dictionary definitions."
- **Fetched from:** the backend (keeps the User-Agent rule, the cache and the rate limit in one place; no CSP change).

## 9. The `@` reference picker (ticket 07; **Decided:** second PR)

Proposed shape, so the first PR leaves room for it:

- Tokens stored in text: `@[term:1234]` for a term (a content id) and `@[definition:5678]` for a definition (a `term_definitions` id). The renderer shows "worship" or "worship (definition 3)", with the text on hover.
- Supported in perspective description and review. Claim text keeps `@this`/`@here`, and the new tokens are allowed there too.
- A deleted or unreadable target renders "a removed definition" with no link.
- References are also written to a join table (`perspective_definition_refs(perspective_id, term_definition_id)`), so "referenced by" lookups and the edit lock in §3 use an index, not a text search.

## 10. Per-type surface checklist

| Surface | Answer |
|---|---|
| Grid columns | §7; header "Term"; nulls sort last; the first-sense subtitle truncates with a tooltip |
| Sort | name, Definitions count, Dictionary as of, Added (all server) |
| Filters | Definitions (number), Dictionary as of (date); both have server paths; no Loaded-only filter |
| Data modes | the Type filter reaches the server in Loaded mode, as for every type; test the footer total |
| Search | the term name, plus definition text through an `EXISTS` on `term_definitions` (**proposed**; a plain `ILIKE`, no new index until measured) |
| Details modal | §7; no YouTube controls |
| Mobile card list | §7 |
| Add form | §6; manual type choice, never autodetect; a duplicate shows `alreadyExisted`; the window closes on success |
| Content policy | none; vulgar terms stored as labelled by Wiktionary (§6) |
| Licensing / attribution | "From Wiktionary · CC BY-SA 4.0" on every dictionary definition and on the term view; tested |
| Formatting edge values | 0 definitions shows "No definitions yet", not 0; a capped entry shows "200 of 430"; a null part of speech shows "—" |
| Rollout | no API key; the User-Agent contact as backend env var `WIKTIONARY_CONTACT`; two migrations (the table, and the perspective column plus index swap) take the next free numbers at merge; deploy backend before frontend; evidence on a throwaway Neon branch |

## 11. Decisions

| # | Question | Answer | Ticket |
|---|---|---|---|
| T1 | Where do definitions live? | **Decided:** a `term_definitions` table with `parent_content_id` → the term; never content rows; perspectives and references point at the table row (ADR 0003) | 04 |
| T2 | Normalisation for identity | **Decided:** light (NFC, trim, collapse spaces, lowercase, one trailing `.;:`) | 05 |
| T3 | Edit a custom definition | **Decided:** until someone else depends on it, then locked | 05 |
| T4 | Custom definition fields | **Decided:** text, optional part of speech, optional usage note; no example | 05 |
| T5 | Private custom definitions? | **Decided:** no, always public | 06 |
| T6 | Abuse controls | **Decided:** none specific to this type, same as other types; judging later | 06 |
| T7 | `@` picker in v1? | **Decided:** no, a second PR | 07 |
| T8 | Default columns, and whether a term's perspective count includes its definitions' | **Decided:** the six columns in §7; the count is **term-only**, definitions' perspectives are counted per definition (§5) | 08 |
| T9 | Suggestion source | **Decided:** Wiktionary opensearch; Datamuse dropped, so no key request | 12 |
| T10 | Add a bare word by autodetect? | **Decided:** no; manual "Change type → Term" | map: not yet specified |
| T11 | Second dictionary sources | **Decided:** none in v1; WordNet and Easton's later as new `source` values (each widens the `source` CHECK, a one-line migration) | research 04 |
| T12 | User-Agent contact and deploy-host probe | **Decided:** contact is the public GitHub repository URL (no email); deploy-host probe pending | 13 |

## Not yet specified (carried from the map)

- Refreshing a stored dictionary entry. Proposed direction: never rewrite an existing dictionary row; a refresh only adds senses that are new, with new `sense_key`s.
- The judge feature's status column and what others see before a custom definition is accepted (§3).
- Lawyer review of the licence items before launch.
- Pronunciation audio (per-file credit).
