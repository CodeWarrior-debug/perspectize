# Imported post labels — Design

Status: approach and design approved in conversation (2026-11-29).

Extends: [webpage roles, websites and blog import from a file](2026-11-12-web-page-website-and-blog-import-design.md).

## Intent

Some blogs classify their posts with their own list of labels that is not WordPress categories or tags. The blog being imported keeps such a list in an index post. Those labels should show on the import sheet and in the Library, as full names (never the author's letter codes), and be filterable. The posts are already staged, and some are already imported, so the existing data has to receive them too.

## Goals

- A webpage can carry a list of **labels**: free text, set by whoever supplies the import.
- Labels can be set on rows already staged and pages already imported, from a file, repeatably.
- Rows imported later keep their labels.
- Labels are visible and filterable on the import sheet and in the Library, and visible in a page's details.

## Non-goals

- Parsing any blog's index inside Perspectize. The label list is produced outside the app and is not committed to this repository.
- WordPress tags (#918) and renewing an import (#919).
- Editing labels on a single page, sorting by label, a fixed label vocabulary.

## Anti-goals

- Labels mixed into WordPress tags, perspective labels or Perspectize categories.
- Anything that changes a row's title, other facts, excluded mark or import outcome.

## Approaches

| Approach | Trade-off |
|---|---|
| **Admin mutation (chosen)** | Validated like an import and safe to rerun after corrections; a little more code. |
| Data migration | No new API, but puts one blog's data in the repository and needs another migration per correction. |
| Stage the file again | No new update code, but makes a second import and leaves imported pages unchanged. |

## Design

**Storage, no migration.** `ImportFacts.labels` on a staged row (JSONB). `response.labels` on a webpage (JSONB). Absent means none; an empty list is never stored.

**Limits.** At most 10 labels per item, each 1–60 characters after trimming; duplicates dropped; stored in the order given.

**Staging.** `facts.labels` is accepted by `stageImportFromFile` under the same limits. Importing a row copies its labels to the page.

**Setting labels on existing data.**

```graphql
input SetImportItemLabelsInput {
  sourceId: IntID!
  items: [ImportItemLabelsInput!]!   # 1 to 5,000
}
input ImportItemLabelsInput {
  externalId: String!
  labels: [String!]!                 # [] clears
}
type SetImportItemLabelsResult {
  itemsUpdated: Int!
  pagesUpdated: Int!
  unknownExternalIds: [String!]!
}
setImportItemLabels(input: SetImportItemLabelsInput!): SetImportItemLabelsResult! @auth   # admin only
```

- Keyed by source, because `externalId` is unique per source.
- The whole request is validated first; one bad entry refuses it all.
- It sets labels on the matching staged rows, and on webpage content whose URL is one of those rows' URLs. Nothing else is written.
- Unknown IDs are reported, not an error. An unknown source is.
- A closed import is read-only: the request is refused. The check is part of the write, with the import's row share-locked.
- Rows that stage the same page must ask for the same labels, or the request is refused, naming them. Only rows in the request are compared.
- A constant number of statements, whatever the item count.
- Not covered: a row already queued for import is read before its page is created, so labels set in between reach the staged row but not that page. Run it with nothing queued; running it again afterwards corrects the page.

**Running it.** An admin button on the import page, "Set labels from file", takes a JSON file `[{"externalId": "…", "labels": ["…"]}]`, sends it for the import's file source, and reports the three counts. It appears only for admins on an import with a file source. The button is for a one-time backfill and will be removed once that has run; the mutation stays.

**Showing and filtering.**

- Import sheet: a "Labels" column, with a text filter.
- Library: a "Labels" column in the column picker for webpages, with a text filter applied by the server (`ContentFilter.webPageLabel`, case-insensitive, matches any one label). Not sortable.
- Content details: a "Labels" tile for a webpage that has any.

## Constraints

- No migration. Nothing in development writes to the shared database; the admin runs the file after deployment.
- New code goes in new files where the target file has a size ceiling.
- Backend ships before any file carrying `facts.labels` is staged: unknown keys are refused.

## Left to the builder

Component and file names, the exact SQL, where the Library column sits in the picker.

## Added by the builder, for review

The "Set labels from file" button was not requested. Without it the admin would have to send about a thousand entries in a hand-built, authenticated GraphQL call.
