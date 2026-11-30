# Claim fields and edit lock

Date: 2026-11-29. Status: draft, awaiting owner review.

Scope: what a claim holds, what the Declare form asks for, and when a claim can be edited. It is **not** the ranked Declare view (claims with related claims and questions), which still waits on the relationships work. It amends [the claim content type spec](2026-10-23-claim-content-type-design.md). Related: [issue #912](https://github.com/CodeWarrior-debug/perspectize/issues/912), [editing judge intent](../../../project-management/intents/editing-judge.md).

## Problem

- The effective date applies today's date even when cleared, which forces a time on timeless claims (#912).
- Claims worth making often need clarification or a link, and there is nowhere to put either.
- The owner can rewrite a claim, or make it private, after others have responded to it. Their response then sits on words they never saw, or disappears with the claim.

## What changes against the claim spec

| Earlier rule | New rule |
|---|---|
| Claims have an effective date (defaulting to today) and an evaluate-by date | Neither is entered, defaulted or shown |
| Related claims: an array of claim IDs | Related items: content of any type |
| Claim text has an HTML form that links words to content | For now the text is plain, with no links in it, and is still stored as HTML. Links live in context and related items |
| The owner can switch public/private at any time | Not while the claim is locked |

People type plain text. The server keeps writing `response.html` (the escaped text) on every create and update, so word linking can be added later without converting saved claims.

## Fields

| Field | Required | Rules |
|---|---|---|
| Claim | yes | Existing rules: at least two words, at most 300 characters |
| Context and clarification | no | HTML, cleaned with the existing review sanitiser |
| Related items | no | Up to 50 content IDs, no duplicates, not the claim itself |
| Public or private | yes | Public by default, as today |

`parentContentID` and `@this` are unchanged. Declare still has no parent input; `@this` support is a later enhancement.

### Claim length guidance

Under the field: "One short sentence. State the point itself, not that someone said it. Detail goes in context, sources in related items." Past 80 characters the counter warns without blocking.

Product guidance behind it:

- Claims suit what is unclear or disputed. Well-known facts are allowed but of little interest.
- Reporting that someone said something adds nothing. Claim the point and link the source. The exception is a real dispute about what they meant.

### Related items

- **Search:** `content(first: 5, filter: { search })`, after two characters. It matches titles (a claim's title is its text), returns newest first, and already hides other users' private content. When more match, the UI says to type more.
- **Pasted link:** offers to add it with the existing Add Content flow (`createContent`, same URL detection), then links the result. A URL already in the library links the existing item.
- The added item is a normal library item, normally public, even when the claim is private. The offer says so. It stays in the library if the claim is never saved.
- No relationship type or comment yet. A source looks like any other related item.

## Storage and API

No migration. Two keys in the claim's `custom_fields`: `contextHtml` and `relatedContentIds`.

- `CreateClaimInput` and `UpdateClaimInput` gain `contextHtml` and `relatedContentIDs`. On update, omitted keeps the stored value and empty clears it.
- On save, every newly added related ID must be visible to the owner, as the parent check already requires.
- `Content` gains typed fields for the context and the related items. Related items the viewer cannot see, or that no longer exist, are left out. The raw `relatedContentIds` key must be **stripped from `Content.customFields`**, or it would reveal the IDs of private items.
- Updates **merge** into `custom_fields` and never replace it.
- Related items load in one batch, with a query-count test ([QUERY_BUDGET](../../../.docs/QUERY_BUDGET.md)).

## Removing the dates

- `effectiveDate` and `evaluateBy` stay on both inputs, marked deprecated. A later PR removes them.
- A date that is sent is still saved, because the old form stays live until the frontend ships and must not report success while dropping an edit.
- A missing date is never filled in. Create stores none; update leaves any stored date as it is, including `evaluateBy`, which today is cleared when omitted. What the old form sends for a cleared date is to be checked while planning.
- Saved dates stay in the database and are no longer shown: the form, the Declare list, the two Library columns with their tooltips and print styles.

## Edit lock

A claim is **locked** while any other user depends on it. Locked means nothing changes: text, context, related items, public/private.

A dependency is any of these, owned by someone other than the claim's owner:

1. a perspective on the claim, public or private
2. a plan item for it
3. content filed under it (`parent_content_id`)
4. a claim that lists it as a related item

Import job rows do not count. If every dependency goes away, the claim is editable again.

### Enforcement

The server enforces the lock. Checking and writing in one `UPDATE ... WHERE NOT EXISTS` is not enough: a dependency being inserted at the same moment can be missed. So, in one transaction:

1. Lock the claim row (`SELECT ... FOR UPDATE`). New perspectives, plan items and child rows reference it by foreign key, so they wait.
2. Check the four dependency kinds.
3. Update, or fail with a "claim has others" error that is distinct from "not found".

A related-item link has no foreign key, so the write that adds one must take `FOR KEY SHARE` on the target row. No new index until a measurement calls for one.

The Declare list needs an "is locked" flag per claim, computed in one batched query and covered by a query-count test.

### Consequences accepted

- Anyone can lock a public claim by adding it to their plan or linking it, even if the owner only wants to fix a typo.
- A lock caused only by a private perspective shows that one exists, though not whose. Delete already does this. It is an exception to the existence-leak rule in [ADR 0002](../../adr/0002-sharing-model.md).
- Responses to perspectives (ADR 0002) attach to a perspective, which already locks the claim.

### Not changed

- **Delete:** still blocked by others' perspectives and plan items, with "keep as anonymous" as the alternative. An anonymous claim has no one who can edit it.
- **Category:** anyone who can see a claim can set its category today. This is treated as filing, not editing.

## Screen states

| State | Shows |
|---|---|
| View, editable | Claim, public/private, context or "No context yet.", related items or "None yet.", Edit |
| View, locked | The same, with "Others have built on this claim, so it can't be edited for now." instead of Edit |
| Edit | The form in place of the view, with Save and Cancel (no tabs) |
| New | The empty form, with Declare |

If a save fails because the claim became locked meanwhile, the form keeps the typed values and shows the same sentence.

## Delivery

1. **Backend:** new inputs and fields, no date defaults and stored dates preserved, edit lock. It ships first, because the frontend deploys separately and must not ask for fields the server lacks.
2. **Frontend:** the Declare view and form, related-item picker, removal of date inputs and columns. Closes #912.
3. **Cleanup:** remove the deprecated date inputs.

## Testing

- Backend: each dependency kind locks; the owner's own do not; the lock lifts when the last one goes; a concurrent dependency cannot slip past; a sent date is saved; no date is filled in by default; stored dates survive an update that omits them; related IDs never leak through `customFields`; context is sanitised.
- Frontend, one test per state: view editable, view locked, edit, new, save refused by a lock, length warning, over the limit, search with more than five matches, pasted link.

## Later

- `@this` entry on Declare.
- Defined terms (see the content types glossary), so a word such as "sandwich" can be pinned down.
- Relationship type and comment on a related item, including marking a source.
- The [editing judge](../../../project-management/intents/editing-judge.md), which lets a good change through on a locked claim.

## Open questions

1. Is 80 characters the right warning point?
2. Should context have a length limit?
3. Delete ignores links from other claims and child content today. Should it use the same dependency list as the lock?
