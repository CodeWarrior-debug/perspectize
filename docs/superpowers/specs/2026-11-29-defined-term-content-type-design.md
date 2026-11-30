# Defined term and Definition content types (`DEFINED_TERM`, `TERM_DEFINITION`): Design

Status: **proposal, not reviewed.** Request (2026-11-29): a complete content-type proposal for "term", built on good dictionary API(s). The design starts from the [defined-term wayfinder map](../wayfinder/defined-term/map.md) (charted 2026-11-14, merged in PR 735). Its settled decisions are kept as they are and marked **Settled**. Every open ticket gets a **Proposed default** here. The tickets stay open until the owner confirms each one.

Research: [03 source reliability](../wayfinder/defined-term/research/03-dictionary-source-reliability.md) · [02 licence](../wayfinder/defined-term/research/02-wiktionary-licence-obligations.md) · [01 Datamuse](../wayfinder/defined-term/research/01-datamuse-suggestions.md) · [04 sources refresh](../wayfinder/defined-term/research/04-dictionary-sources-refresh.md) (new: Wiktionary re-probe, WordNet, Wikidata Lexemes, Easton's).
Preview: none yet (ticket 11; build it with the `content-type-preview` skill once columns are confirmed).
Plan: none yet (`superpowers:writing-plans` after review).

## Scope

A **Defined term** is a word or phrase ("worship", "born again", "sola scriptura"). A **Definition** is one meaning of it, either taken from the dictionary or written by a person. People write perspectives on definitions (agreeing with or disputing a meaning) and on terms, and they reference a definition from a perspective, so it is clear which meaning of "worship" they mean.

**In v1:** add a term by typing it; dictionary definitions fetched once from Wiktionary and stored with an "as of" date and credit; custom definitions; definitions as grid rows with a Term column; the term details view listing its definitions; perspectives on both types; the Discover search tab; as-you-type suggestions.

**Not in v1:** the `@` reference picker (it ships second, ticket 07); refreshing a stored dictionary entry; pronunciation, etymology and audio; any source except Wiktionary; languages other than English; nested grid rows; fill-in-the-blank definitions.

## 0. Where it stands (2026-11-29)

| Area | State |
|---|---|
| Application code | **none.** No enum value, adapter, migration or UI. |
| Glossary | Defined term, Definition, Dictionary/Custom definition are in `docs/glossary/content-types/GLOSSARY.md`. |
| Wayfinder tickets | **3 of 13 closed** (01, 02, 03, all research). Open: 04 → 05 → {06, 07, 08, 10} → 11; 09, 12, 13 are unblocked. |
| Parent/child (ticket 04) | **Mostly answered by code that already shipped.** Migration `000039` added `content.parent_content_id BIGINT NULL REFERENCES content(id) ON DELETE RESTRICT`, with `Content.ParentContentID` and a batched `parentContent` field (Webpage → Website, PR 825). The map's note that "only claims have a parent, inside the JSON" is out of date. |
| Source | Wiktionary `page/definition` returned 200 for `worship`, `born again`, `Holy Spirit` and `sola_scriptura` from a local machine on 2026-11-29 (research 04). The deploy-host probe (ticket 13) is still open. |

## 1. Dictionary source (Decisions 1 and 9)

**Settled:** Wiktionary only, called from the Go backend, once per term, when the term is first added.

| Role | Source | Endpoint | Why |
|---|---|---|---|
| Definitions | Wiktionary REST | `GET https://en.wiktionary.org/api/rest_v1/page/definition/{title}` | the origin of the data; senses grouped by part of speech; phrases work. 200 requests per minute for an identified client. |
| Suggestions (**proposed**, ticket 12) | Wiktionary Action API | `GET https://en.wiktionary.org/w/api.php?action=opensearch&search={prefix}&limit=8&namespace=0` | same vendor, same User-Agent, no key, not part of RESTBase. Datamuse needs a key from 2027-02-01. |
| Fallback (built only if needed) | Kaikki / Wiktextract bulk JSONL | raw file filtered to `lang_code = "en"` | removes the runtime dependency if `rest_v1` is removed |
| Later sources (not v1) | Open English WordNet (CC BY 4.0), Easton's Bible Dictionary (public domain) | bulk loads | see research 04; each is a new `DefinitionSource` value, with no migration |

**Rejected:** Free Dictionary API (one maintainer, outages, 404s on common phrases), Merriam-Webster (non-commercial only), Wordnik (no caching allowed), Wikidata Lexemes as a definition source (2 senses for "worship" against Wiktionary's 14).

**Client rules (adapter `backend/internal/adapters/wiktionary`):**

- User-Agent `PerspectizeBot/1.0 (+<contact>)`. The contact is the owner's choice (ticket 13). Never user data.
- A 5-second timeout and one retry on 429/5xx with `Retry-After`. A process-wide token bucket of 100 requests per minute (half the published limit, per `.docs/CAPACITY_TESTING.md`), recorded in `.docs/CAPACITY_REGISTER.md`.
- Sanitise the definition HTML to text, keeping only the link text (`<a>` becomes its text; drop `<span class="usage-label-sense">` wrappers but keep their text in parentheses).
- Keep `en` only and ignore `other` (Jamaican Creole and so on).
- **Do not store `examples`** (licence research: they are often quotations with their own copyright).
- A failure never blocks the add. The term is saved with `dictionary.status` set to `NOT_FOUND`, `ERROR` or `RATE_LIMITED`, and no dictionary definitions.

**Licence (settled by research 02):** every dictionary definition shows "From Wiktionary · CC BY-SA 4.0" with links to the page and the licence. Dictionary text is read-only. "Write my own" starts blank. The lawyer review of the nine listed items happens before launch, not before build.

## 2. Content types and identity

| | `DEFINED_TERM` (label "Term") | `TERM_DEFINITION` (label "Definition") |
|---|---|---|
| Parent | none | its term, through `content.parent_content_id` |
| Identity | `lower(trim(collapse_spaces(term)))` + `en` | its term + normalised text (§3) |
| `content.url` (unique) | `https://en.wiktionary.org/wiki/{Title}`, the Wiktionary page, kept even when the page does not exist | `https://en.wiktionary.org/wiki/{Title}#def-{sha1(normalised text)[:12]}`, a synthetic unique key |
| `content.name` | the term as first typed, trimmed ("Holy Spirit") | the first 120 characters of the text |
| Privacy | public | public (proposed, ticket 06) |

**Why the URL carries identity.** The global `UNIQUE(url)` is the existing dedupe key for every type, and each `Create*` already returns `alreadyExisted` from it. Building the identity into the URL reuses that path with no new unique index. The `#def-` fragment never resolves to a real anchor. The details view links to the term's page, not to this URL.

**Wiktionary title.** The first letter is case-sensitive on Wiktionary ("Holy Spirit" and "holy spirit" can be different pages). Try the term as typed, then all lowercase, and store whichever page returned English definitions as `wiktionaryTitle`. The identity key stays lowercased, so "Worship" and "worship" are one term.

## 3. Definitions: identity, editing, lazy creation (ticket 05, proposed)

**Normalisation for identity:** Unicode NFC, trim, collapse internal whitespace, lowercase, strip one trailing `.`, `;` or `:`. Do not strip other punctuation. So "devotion to a deity" and "Devotion to a deity." are the same definition; "devotion to a deity!" is different.

**A dictionary definition becomes a row lazily.** The term stores the whole fetched entry in its `response`, so nothing is created for the senses nobody uses. A sense becomes a `TERM_DEFINITION` row when someone writes a perspective on it or references it. The call is `materializeDictionaryDefinition(termID, senseKey)`, and it is idempotent through the URL key. `senseKey` is `{posIndex}.{senseIndex}` from the stored entry, never a re-fetch, so the row always matches the text the person saw.

**A custom definition** carries its text (1 to 1,000 characters), an optional part of speech (the same list Wiktionary uses: Noun, Verb, Adjective, Adverb, Phrase, Proper noun, Other), and an optional usage note of up to 300 characters. It has no example field, which keeps quoted text out.

**Typing a dictionary sense word for word** produces the same normalised text and therefore the same identity. The service returns the dictionary definition row (materialising it if needed) and `alreadyExisted: true`, and the Add form says "This matches dictionary definition 3. We used that one."

**Editing:** the adder may edit a custom definition's text until anyone else has a perspective on it or a reference to it. After that it is locked, the same rule as for claims, which lock once others depend on them. An edit that collides with another definition under the same term is refused with "That definition already exists", and a link to it. Dictionary definitions are never editable.

## 4. Stored shape

`DEFINED_TERM` `content.response`:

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
    "entries": [                     // in Wiktionary order
      { "partOfSpeech": "Noun",
        "senses": [ { "key": "0.0", "text": "The devotion accorded to a deity or to a sacred object." } ] },
      { "partOfSpeech": "Verb", "senses": [ /* … */ ] }
    ],
    "senseCount": 14
  }
}
```

`TERM_DEFINITION` `content.response`:

```jsonc
{
  "schemaVersion": 1,
  "source": "WIKTIONARY",            // WIKTIONARY | CUSTOM (enum; later WORDNET, EASTON)
  "senseKey": "0.0",                 // dictionary only
  "partOfSpeech": "Noun",            // null when a custom definition leaves it blank
  "text": "The devotion accorded to a deity or to a sacred object.",
  "usageNote": null,                 // custom only
  "normalizedHash": "3f1c…",
  "credit": "From Wiktionary · CC BY-SA 4.0"   // dictionary only
}
```

**No migration for the types.** `content_type` has no CHECK constraint, and the parent column already exists. **One migration is likely:** an index on `content(parent_content_id)`, which the "definitions of this term" list and the definition count need. Per `backend/CLAUDE.md` and the db-migration agent, add it only with a measured `EXPLAIN` on a Neon branch showing a sequential scan. Webpage → Website rows already query this column, so measure there first.

## 5. Parent/child rules (ticket 04, proposed)

**Proposed default: reuse `parent_content_id`, and write no ADR for the pointer itself.** The hard-to-reverse choice was made in migration 39. What remains is the behaviour, which the glossary already states:

| Rule | Behaviour for this pair |
|---|---|
| Force-add | Creating a definition for a term not yet in the library creates the term first, in one transaction, marked "added via parent". (Materialising a dictionary sense needs the term to exist already.) |
| No rollup | A term's perspective count is only perspectives on the term. The details view shows definitions' perspective counts separately. |
| Delete | `ON DELETE RESTRICT`: a term with definitions cannot be deleted. Same as Website. |
| Reparent | Never. A definition belongs to its term for life. |
| Visibility | A definition is readable when its term is. Both are public (§6). |

**Options considered:**

| Option | Cost | Verdict |
|---|---|---|
| `parent_content_id` FK column (shipped) | none; batched loader exists | **chosen** |
| JSONB `response.parentContentId` (what claims use) | no FK, no index, dangling ids | no: claims point at *any* content as their subject, which is a different relation |
| A separate `term_definitions` table | a second identity path beside `content` | no: definitions must be content rows to carry perspectives |

The TV season → episode and book → part designs get the same column, so nothing is built twice.

## 6. Who sees a custom definition (ticket 06, proposed)

**Proposed default:** a custom definition is **public** the moment it is added, like all non-claim content. A private take on a word belongs in a perspective (which has its own privacy), not in a private definition. This follows ADR 0002: content is shared, perspectives carry privacy.

- Owner: `addedByUserID`. They may edit it until it is locked (§3) and delete it while nothing references it.
- Abuse: reuse the existing report and moderation path if there is one. Otherwise, v1 limits custom definitions to 20 per user per day and runs the same profanity and URL checks used on claims (**to verify** in the plan which checks exist). Moderation beyond this is in "Not yet specified".
- A definition nobody agrees with stays, and perspectives with low agreement sort it last in the term view (§8).

## 7. Add flows (Decision 5, the per-type checklist's "Add form")

**A bare word is never auto-detected.** `detectContentCandidates` recognises links and reference syntax and never guesses, and a plain word could be a title, a search or a term. Proposed:

1. In the Add Content window, a typed value with no URL shows "No link detected" and the **Change type** select. Choosing **Term** turns the input into the term field.
2. The backend runs `previewDefinedTerm(term)` (read-only, Decision 8). It returns the fetched entry, `senseCount`, "as of", and `alreadyInLibrary` (with its id).
3. The preview shows the term, the Wiktionary credit, the senses grouped by part of speech (the first 3 per group, then "show all 14"), and **Add term**. If the term is already in the library, it shows "Already in your Library" with Go to item, as for every type.
4. **NOT_FOUND:** "Wiktionary has no English entry for *sola scriptura*. You can still add it as a term and write your own definition." Then **Add term**.
5. After the add, the window closes and the term's details view opens, with **Write my own definition**.

`createContentFromDefinedTerm(input: { term: String! }): CreateContentResult! @auth`, and `createTermDefinition(input: { termID: IntID, term: String, text: String!, partOfSpeech: String, usageNote: String }): CreateContentResult! @auth`. Exactly one of `termID` or `term` is given, and `term` force-adds. Both return `alreadyExisted`. Limits: term 1 to 80 characters, at most 6 words, letters, spaces, `-` and `'` only.

**Content policy:** no adult gate. Wiktionary carries vulgar terms labelled "(vulgar)". They are stored as fetched, since a dictionary is the place they belong; the label stays in the text.

## 8. Grid, details view and tooltips (ticket 08, proposed; Decisions 6 and 8)

### Decision 8: the five questions

| Question | Term | Definition |
|---|---|---|
| What is it? | the term + its first dictionary sense | the text + "of *term*" |
| How big? | number of definitions (dictionary senses + custom rows) | text length isn't useful; show part of speech instead |
| How current? | dictionary "as of" date | dictionary "as of" (its term's) or date added (custom) |
| How well received? | perspective count on the term | perspective count + agreement. Dictionaries carry no popularity, and the view says so once. |
| What's in it? | all senses, grouped, on click | full text, usage note, credit |

### Default columns

`DEFINED_TERM` solo view (header "Item" → "Term"):

| # | Column | Source | Sort | Filter | Empty means |
|---|---|---|---|---|---|
| 1 | ◎ Perspectize | derived | shipped | shipped | — |
| 2 | Term | `name` + first sense as a subtitle | name (shipped) | search covers term | — |
| 3 | Definitions | `senseCount` + count of custom children | server: JSONB `senseCount` + child count. **Proposed:** sort by `senseCount` only in v1, client-only for the custom part. | number | "No dictionary entry" |
| 4 | Category | shipped for all types | shipped | shipped | "No category set yet." |
| 5 | Dictionary as of | `dictionary.fetchedAt` | date | date | "Not in Wiktionary" |
| 6 | Added | `created_at` | shipped | shipped | — |

`TERM_DEFINITION` solo view (header "Item" → "Definition"):

| # | Column | Source | Sort | Filter |
|---|---|---|---|---|
| 1 | ◎ Perspectize | derived | shipped | shipped |
| 2 | Definition | `text`, truncated to 2 lines, full text in a tooltip | name | search covers text |
| 3 | Term | `parentContent.name` (batched) | **no server sort in v1** (needs a join); say so with a disabled sort | set filter by term id |
| 4 | Part of speech | `partOfSpeech` | text | set |
| 5 | Source | `source`: "Wiktionary" or the adder's name | text | set (Wiktionary / Custom) |
| 6 | Agreement | perspective agreement (shipped column) | shipped | shipped |

**Mixed view (All types):** both types use the shared Item column. The Item renderer shows "worship · Term" and "The devotion accorded… · Definition of *worship*".

**Header tooltips** (proposed text): Definitions: "Dictionary senses plus definitions people wrote." Dictionary as of: "When Wiktionary's entry was copied. Perspectize does not refresh it." Source: "Where the definition came from: Wiktionary, or the person who wrote it."

### Details view (ticket 10)

Term view: the term, "From Wiktionary · CC BY-SA 4.0 · as of 2026-11-29", **Write my own definition**, then the definitions, loaded lazily in one query: dictionary senses first, in Wiktionary order, grouped by part of speech; then custom definitions, by agreement, highest first, with low-sample ones muted. Each row has **Add perspective**, which materialises a dictionary sense first if needed. Then perspectives on the term itself.

Definition view: the text, part of speech, usage note, "of *worship*" (a link to the term), the credit or "Written by *name*", then perspectives.

**Query budget:** the definitions list is one query, `WHERE parent_content_id = $1`, plus the batched perspective-count loader. The term row's `response` already holds the dictionary senses, so no N+1. A cache-contract test pins the TanStack key `['term-definitions', termID]` and its eviction after create.

**Mobile card list:** Term card shows term, first sense, "14 definitions". Definition card shows text, "of *term*", source.

## 9. Discover (Decision 7, ticket 09; settled: search only)

- **Placement:** search only, no feed. Terms are typed, not browsed, and Wiktionary has no popularity data, so "trending" would be invented.
- **Search:** `suggestTerms(prefix)` through the backend (proposed: Wiktionary opensearch, a 24-hour cache by normalised prefix, debounced 250 ms, at least 2 characters). Picking a suggestion runs `previewDefinedTerm` and shows the preview card from §7.
- **Already in library:** the standard `LibraryStatus` badge through the `libraryItem` prop.
- **No match:** an "Add *x* as your own term" card.
- **Empty state:** the search box and the hint "Look up a word or phrase to see its dictionary definitions."
- **Fetched from:** the backend (keeps the User-Agent rule, the cache and the rate limit in one place; no CSP change).

## 10. The `@` reference picker (ticket 07, proposed; v1.1)

Ship it as a separate PR after the two types. Proposed shape, so the types don't block on it:

- Token stored in text: `@[content:1234]`. The renderer resolves the id to "worship (definition 3)" with the text on hover.
- Supported in perspective description and review. Claim text keeps `@this`/`@here`, and `@[content:…]` is allowed there too.
- Picking a dictionary sense calls `materializeDictionaryDefinition` before insert.
- A deleted or unreadable target renders "a removed definition" with no link.
- References use the `perspective_related_content` join table pattern from the Webpage spec, so "referenced by" lookups are indexed later.

## 11. Per-type surface checklist

| Surface | Answer |
|---|---|
| Grid columns | §8; headers "Term" and "Definition"; long definition text truncates to 2 lines with a tooltip; nulls sort last |
| Sort | Term: name, senseCount, fetchedAt, added (server). Definition: name, part of speech, source (server); Term column not sortable in v1 |
| Filters | Term: Definitions (number), Dictionary as of (date). Definition: Term (set, by `parent_content_id`), Part of speech (set), Source (set). All have server paths; no Loaded-only filter |
| Data modes | the Type filter reaches the server in Loaded mode, as for every type; test the footer total |
| Search | Term: name + senses text (JSONB). Definition: text. No new scope option |
| Details modal | §8; no YouTube controls |
| Mobile card list | §8 |
| Add form | §7; manual type choice, never autodetect; duplicate shows `alreadyExisted`; window closes on success |
| Content policy | none; vulgar terms stored as labelled by Wiktionary (§7) |
| Licensing / attribution | "From Wiktionary · CC BY-SA 4.0" on every dictionary definition and on the term view; test it |
| Formatting edge values | 0 definitions shows "No dictionary entry", not 0; `senseCount` over 99 shows the number; null part of speech shows "—" |
| Rollout | no API key; the User-Agent contact as a backend env var `WIKTIONARY_CONTACT`; deploy backend before frontend; the possible index migration takes the next free number at merge; evidence on a throwaway Neon branch |

## 12. Decisions to confirm

| # | Question | Proposed default | Ticket |
|---|---|---|---|
| T1 | Reuse `parent_content_id` for definition → term? | **Yes**, no new ADR | 04 |
| T2 | Normalisation for definition identity | NFC, trim, collapse spaces, lowercase, strip one trailing `.;:` | 05 |
| T3 | Edit a custom definition | until someone else depends on it, then locked | 05 |
| T4 | Custom definition fields | text, optional part of speech, optional usage note; no example | 05 |
| T5 | Private custom definitions? | **No**; privacy lives on perspectives | 06 |
| T6 | Abuse controls in v1 | 20 per user per day + existing text checks | 06 |
| T7 | `@` picker in v1? | **No**, v1.1; token `@[content:id]` | 07 |
| T8 | Default columns | §8 tables | 08 |
| T9 | Suggestion source | **Wiktionary opensearch**, single vendor; drop Datamuse unless typo tolerance proves needed | 12 |
| T10 | Add a bare word by autodetect? | **No**; manual "Change type → Term" | map: not yet specified |
| T11 | Second dictionary sources | none in v1; WordNet and Easton's later behind `source` | research 04 |
| T12 | User-Agent contact and deploy-host probe | owner action | 13 |

## Not yet specified (carried from the map)

- Refreshing a stored dictionary entry, and what happens to definitions created from old text. (Proposed direction: never rewrite a materialised definition; a refresh adds new senses only.)
- Moderation of abusive public definitions beyond the v1 limits.
- Lawyer review of the licence items before launch.
- Pronunciation audio (per-file credit).
