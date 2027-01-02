# Column-driven field selection: baseline measurements

The "before" figures for the spec's §9 table ([design](../specs/2026-12-05-column-driven-field-selection-design.md#9-measurement-ships-only-if-its-better)), taken before any code change.

- **Date:** 2026-12-05
- **Code measured:** branch `feature/column-driven-field-selection` at `4af1bb8e`. That commit adds only docs on top of `origin/main` `ae8fd0a2`, so the code is identical to `origin/main`.
- **Setup:** verification slot 1 (backend :8080, frontend :5173 dev server), signed in as the agent test user, default column layouts (the script clears the saved layouts for the run and restores them afterwards).
- **Command:** `node .claude/scripts/measure-table-payload.cjs --base http://localhost:5173 --runs 5 --out <file.json>`
- **Method:** 5 cold loads per view (HTTP cache cleared before each), median reported. No run was rate-limited (429) or retried.

## Median of 5 runs

| View | Response bytes | Time to first rows | Requests on load |
| --- | --- | --- | --- |
| Library, YouTube, default columns (`library-youtube`) | before 107,336 | before 421 ms | before 3 |
| Library, Book, default columns (`library-book`) | before 18,539 | before 427 ms | before 3 |
| Library, no filter, default columns (`library-all`) | before 107,336 | before 430 ms | before 3 |
| Plan, default columns (`plan`) | before 2,114 | before 564 ms | before 6 |
| Library, YouTube, phone width (card list) (`library-youtube-phone`) | before 107,336 | before 404 ms | before 3 |
| Plan, phone width (`plan-phone`) | before 2,114 | before 551 ms | before 6 |
| Library, add one column (chooser commit) | n/a before (0 requests) | n/a | 0 |

## Notes on the figures

- **Response bytes** are wire bytes (Chrome's `encodedDataLength`, response headers included) of the `ListContent` (Library) or `UserTodos` (Plan) responses. The backend logs the YouTube `ListContent` body as 106,754 bytes, the figure in the spec; the ~580-byte difference is the headers. Compare "after" figures with this same script, not with the backend log.
- **Time to first rows** is `performance.now()` (ms since navigation start) when the first grid row or card-list item is in the DOM. Run-to-run spread was about ±20 ms for the Library and 525–666 ms for the Plan.
- **Requests on load** counts every `POST /graphql` sent before the first rows showed, not only the table query (Library: typically `ListContent`, `Me` and `ListUsers`; Plan: `Me`, `UserTodoLists`, `ListPerspectivesByUser`, `ListUsers`, `ListMessageThreads`, `UserTodos`). On the phone Library view it was 2 in two of the five runs (median 3).
- **No filter equals YouTube.** `/content-library` and `?f.type=youtube` returned identical `ListContent` bytes, so the default Library view fetches the same rows as the YouTube filter.
- **Rate limit.** The backend allows 100 requests a minute per IP. Back-to-back loads earlier in this session got 429s, which made TanStack retry after 1 s and inflated the Plan to ~1,580 ms, 9–10 requests and 2,480 bytes. The script now spaces runs 6 s apart and redoes any run that sees a 429, so those figures are not in this baseline.
