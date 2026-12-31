# Website section content type

Status: draft <!-- tracked only; no spec, plan or implementation yet -->

## Problem

A website can hold areas that are about very different things. `mysite/blog-posts` and `mysite/games-to-play`, each with its own pages beneath it, need two different descriptions. Today there is only the whole site (`WEBSITE`) or a single page (`WEB_PAGE`), and nothing in between.

## Proposed outcome

A website section is its own content type, with its own description. From largest to smallest: **website > website section > website page**.

## Affected users and systems

- People adding or browsing websites and webpages.
- The content types and the parent link between them, which today only files a webpage under a website.

## Constraints

- **A section is always chosen by hand.** It is never auto-detected from a URL.

## Open questions

Left for the spec, when this is picked up.

## Downstream

- Related: [Website and webpage classification with IAB Content Taxonomy 3.2](web-iab-content-taxonomy.md), which covers websites and webpages only
- Spec: _not yet written_
- Plan(s): _not yet written_
- PRs (one line each, add as they open; tick on merge):
  - [ ] _none yet_
