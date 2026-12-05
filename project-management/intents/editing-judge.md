# Editing judge

Status: draft

## Problem

Data integrity and improvement pull against each other. Once someone depends on a piece of content, changing it can change what they responded to, so claims are locked ([claim fields and edit lock](../../docs/superpowers/specs/2026-11-29-claim-fields-and-edit-lock-design.md)). The lock also blocks real enhancements: a typo, a clarification, a useful source.

Asking the original author to approve or reject each change is not the answer. They may be slow, absent or gone.

Separately, nothing checks that new content and perspectives are well formed and not redundant, whether a person or an assistant writes them.

## Proposed outcome

- **Anyone can propose a change**, the author included. **Jeeves** can too, but only when a user prompts it, never on its own initiative.
- A proposed change to locked content is accepted or rejected by a **judge**, without waiting on the author.
- It is accepted only if it is **consistent with the original meaning** and **adds value or clarity**.
- The judge knows **every data shape** Perspectize handles (each content type, perspectives, and their fields) and what good looks like for each.
- It looks for **prior art** before something new is added, to avoid duplicates, using vector search where text matching is not enough.
- It avoids **redundancy and excess**. For example, zero to five feelings suits most things; 37 contradictory or repetitive ones do not.
- **One set of definitions and instructions** serves both the judge and [Jeeves](../../FEATURE_BACKLOG.md#jeeves-ai-assistant). The rules for judging content and perspective shape are the rules for proposing new content, new perspectives and edits.

A likely form, for the spec to test: a versioned **shape guide** in the repo, one entry per data shape, loaded by both, with shared example cases (good, bad, borderline) that both are evaluated against.

## Affected users and systems

- **Authors:** their content can change without their approval.
- **Dependents:** people whose perspectives, plan items or links rest on it.
- **Proposers:** anyone, and Jeeves on a user's behalf.
- **Data shapes:** claims first, then other content types and perspectives.
- **New records:** there is no proposal record and no edit history today. Both are needed.
- **Search:** the pending semantic-search spec named in the [claim spec](../../docs/superpowers/specs/2026-10-23-claim-content-type-design.md#amendments). pgvector is available on Neon.
- **External services:** a model provider, which would receive proposed and existing text.

## Constraints

- **Integrity first.** A change that alters meaning is rejected, however much better it reads. When unsure, reject.
- **One source of truth** for the definitions. The judge and Jeeves must not each keep a copy.
- **Hard limits stay in code**, enforced whatever a model says. Soft guidance lives in the shape guide. Example: a perspective's cap of ten feelings is enforced; "zero to five is typical" is guidance.
- **Proposed text is untrusted.** It is passed as data and never as instructions.
- **Every verdict is recorded** with its reason and the version of the guide that produced it.
- **Privacy:** private content and private perspectives must not appear in a verdict, a prior-art result or anything shown to another user.
- **Cost and abuse:** judging costs money per proposal, so it needs limits (see [per-user rate limiting](per-user-rate-limiting.md)).
- **No live use before evaluation** against the shared example cases.

## Open questions

- Does the judge decide alone? Is there an appeal, a human fallback or a way to undo?
- Are the author and dependents told? Can a dependent re-confirm or withdraw their perspective?
- Can an author opt a claim out of outside changes?
- Which parts may change: text, context, related items, public/private? Public/private may need to stay outside the judge.
- How do dependents see what the content said when they responded?
- Should the judge also screen **new** content, and does it advise or block?
- Where the shared guide lives and how both consumers load it. The [model router intent](jev-model-router.md) has the same open question about a shared contract.
- Which model or tier judges, and what a verdict costs.
- Which data shapes need vector search, and what counts as a duplicate.
- What pass rate on the example cases is enough to switch it on.

## Downstream

- Spec: none yet; it follows sign-off on this intent.
- Plan(s): none yet.
- PRs (one line each, add as they open; tick on merge):
  - [ ] docs: claim fields and edit lock spec, editing judge intent — [#914](https://github.com/CodeWarrior-debug/perspectize/pull/914) — open
