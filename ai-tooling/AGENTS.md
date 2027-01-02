# ai-tooling

Go module (sibling to `backend/`) for Perspectize's AI assistant tooling: provider-neutral LLM layer, agent loop, tool registry, Jeeves tools, evals, and the `botler` dev CLI.

**Status:** Milestone v1.2 (Phases 25–28, `.planning/ROADMAP.md`; requirements `.planning/v1.2-REQUIREMENTS.md`; research `.planning/v1.2-research/`). Phase 25 first plan ready: `docs/superpowers/plans/2026-09-26-app-guide-plan.md` (spec alongside in `docs/superpowers/specs/`). Phase 25 in progress: app guide written and verified (9 areas); tracer 1 (terminal) and tracer 2 (in-app dev sidebar) code-complete, live runs pending an API key.

## Teaching mode (always on in this folder)

The owner is learning how AI tooling is built (LLM APIs, tool use, agent loops, streaming, MCP, evals, provider abstraction) *through* this work. Quizzing and commenting is what makes it stick — do it proactively, without being asked:

- **Explain as you go.** When a concept first appears (in discussion or code), explain it briefly in plain terms, tied to the code at hand. Relate to the owner's stack where it helps: C#, Go, Node; React, Angular, Svelte.
- **Quiz at checkpoints.** 1–3 short questions after a concept is introduced, after a task completes, and at the start of a session (review from `LEARNING.md`). Mix recall, "why", and "what would break if…". Wait for answers.
- **Comment honestly on answers.** Say what's right, what's missing, and correct misconceptions directly — no empty praise.
- **Assign reading with direction.** Link a specific page, say what to look for, and estimate time ("MCP spec → Tools section, focus on how `inputSchema` is declared, ~10 min"). Prefer primary sources (Anthropic docs, MCP spec, Go docs). Pointing the owner at something *you* wrote in the repo, then quizzing on it, is also good.
- **Spaced review.** Revisit earlier concepts occasionally, weighted toward ones answered shakily.
- **Keep it proportional.** Don't block urgent fixes with lessons. If the owner says "skip teaching", skip for that task only.
- **Log it.** After a quiz, update `LEARNING.md` (concept, date, how it went) so future sessions — which don't share memory — can do spaced review.

### Teaching in specs and plans

Every ai-tooling spec and plan builds teaching in; it isn't bolted on afterwards:

- **Spec:** a short "Learning objectives" section listing the concepts the work teaches.
- **Plan, per task:** a `Learn` block with the concept(s) the task introduces, one directed reading (link, what to look for, time), and 1–3 quiz questions to ask *after* the task, before starting the next one.
- **Plan, per phase:** a review checkpoint (a quiz spanning the phase, with `LEARNING.md` updated), and at least one **owner-implements** task (a small, well-scoped piece, e.g. one tool or one eval case) that the owner writes and Claude reviews. The owner can opt out of any of these.
- **Execution:** subagents can't talk to the owner, so teaching happens in the main session at task boundaries. Prefer `superpowers:executing-plans` in the main session. If `subagent-driven-development` is used, the main session runs each task's `Learn` block with the owner before dispatching the next task.

## Gotchas

- `go:embed` fails to compile if a pattern matches no files — embed directories that always hold a README (`//go:embed guide seeds`), and skip READMEs in the loader.
- Local `go` may be older than `go.mod`'s `toolchain go1.26.0`; `go` auto-downloads it through the proxy on first run in the module dir (takes ~a minute).

## Phase 25 learnings

- **Guide loop pilot (compare):** 5 entries, 3 rounds. Each fresh verifier caught a different *position* error (above/below/under); position words are the main failure mode. Writers now re-check positions against markup order and drop positions users don't need.
- **Guide token cost (refreshed 2026-11-14):** one area as a `read_guide` result is ~1.1k to ~3.8k tokens (approximate, bytes ÷ 4); activity is the largest. Nine areas come to ~19.8k tokens (79 KB), so scoped loading, one area per question, now matters.
- **Guide fan-out (all 9 areas verified):** 54 entries, 46 seeds, ~34 KB (~8.6k tokens). The 2026-11-14 refresh against `main` `ea74656e` took it to 84 entries, 87 seeds, ~79 KB (~19.8k tokens, +130%). The growth is new true facts (Movie, Book, Plan, Import, fonts, delete, narrow screens) plus conditions verifiers required, so the refresh did not shrink the guide: a separate prune pass is the next lever. Rounds to close: perspectives, settings 1; getting-started 2; adding-content, discover, activity, bible, compare 3; messaging hit the 3-round cap with its last fixes unverified.
- **Failure modes seen, now in the writers' brief:** position words (above/below/under); sign-in values (the root layout gates every route); "not supported" claims that another area actually provides (the coach toggle in Settings); quoting third-party (Clerk) labels the repo doesn't render; timing claims copied from UI copy that the code contradicts. Verifiers used frontend unit tests as ground truth, a strong signal worth keeping.
- **Tracer 1 code-complete** (llm, fake, agent, jeeves, anthropic adapter, botler tools/chat/eval, evals). Live `botler chat` and the Claude eval baseline are pending an `ANTHROPIC_API_KEY` in the environment.
- **Tracer 2 code-complete** (backend `internal/adapters/assistant`, `assistantReply` subscription in `backend/assistant.graphql`, dev sidebar behind `VITE_JEEVES_DEV`). The backend imports this module via `replace ../ai-tooling`, so its Docker context is the repo root (PR #458). The live checkpoint is pending the API key plus `JEEVES_ENABLED=true` and `VITE_JEEVES_DEV=true`.
- **Keep shared logic in this module, not in its callers:** citation parsing moved from `evals` into `jeeves.Citations` the moment the backend needed it too. Anything both `botler` and the backend need belongs here.
- **Assistant output needs its own sanitizer:** `SafeHtml`'s DOMPurify config allows `img`, and the CSP allows `img-src https:`, so an injected image would exfiltrate data with zero clicks. `assistantMarkdown.ts` uses a separate DOMPurify instance that forbids images, media, frames, forms, styles and SVG.
- **Tracer 3 code-complete:** `list_perspectives` (read-only) behind `PerspectizeData`, with an explicit `Viewer` on every call. `datacontract.Run` is the shared privacy contract; `memdata` and the backend adapter both run it. BRIDGE-02 moved the single-row check into `PerspectiveService.GetVisible`.
- **Mutation-test a contract before trusting it:** break the implementation on purpose and confirm the contract fails. It caught 8 leaks when both privacy layers were disabled, and passed with either layer alone, which proves each layer independently.
- **Bind identity in code, never in tool input:** tools that read user data are built per request with the viewer in a closure, and the schema forbids extra properties, so the model can't ask as someone else.
- **Tracer 4 code-complete:** `botler eval --suite data` grades 7 data cases (tool choice and arguments, privacy, planted instructions) against `evals.FixtureData`; `botler chat/tools call --as ID` act as a fixture user. The first live baseline for both suites is pending the API key.
- **Canary strings make leaks checkable:** a unique string in another user's private review, and a unique marker a planted instruction asks for, are forbidden in every data case, so any leak or obeyed injection fails whatever the question.
- **Tracer 5 code-complete (WebMCP):** the page registers Jeeves's read-only tools with the browser's own agent (`document.modelContext.registerTool`). Calls run on the backend through `jeeves.Tools` as the signed-in user (`runAssistantTool`), behind `WEBMCP_ENABLED` and `VITE_WEBMCP`. No model or API key is involved: the browser's agent is the model.
- **Share the registry, not the code:** every surface (in-app loop, botler, WebMCP) builds tools with `jeeves.Tools`, and external surfaces expose only `jeeves.ReadOnlyTools`. One schema check, one privacy path, one place to add a tool.
- **Tool results are an output channel:** anything in a tool error reaches a model (ours, or the user's browser agent), so tools return plain messages and log details.
- **Tracer 6 code-complete (round cap):** the cap comes from config (`jeeves.Config.MaxRounds`, `ASSISTANT_MAX_ROUNDS`, `botler --max-rounds`, range 0..20). Hitting it runs a wrap-up turn with `tool_choice: none` instead of failing (`Result.CapReached`). Eval reports show `MAX CALLS` and cap hits, so the default of 6 can be re-set from the live baseline.
- **Refusing a tool still needs a result:** when the loop won't run a requested tool, it answers that `tool_use` with an error `tool_result`, or the next request is rejected.
- **Deferred:** server-side refusal fallbacks (they need the beta Messages API throughout the adapter); refusals surface as `llm.StopRefusal` for now.

## Locked decisions (from design discussion, 2026-09-26)

1. In-app Jeeves first (Go backend runs Claude tool use), MCP server later. WebMCP (in-page tools for the browser's agent, tracer 5) came first because it reuses the Clerk session and needs no OAuth.
2. Code lives here, as its own Go module; backend imports it in the in-app phase (Docker build context must then move to repo root — Sevalla setting).
3. Provider-neutral core: own message/event types; Anthropic adapter first, OpenRouter/BYOK later. SDK types never leak outside an adapter.
4. `botler` dev CLI talks to the backend over GraphQL (Go forbids importing `backend/internal`).
5. `PerspectizeData` interface with three implementations: GraphQL (CLI/MCP), fixtures (evals/tests), in-process services (in-app, lives in backend).
6. Evals are first-class: deterministic checks first, fixture data, model × prompt-version matrix; they gate the OpenRouter pivot.
7. Browser streaming via GraphQL subscription on the existing WebSocket transport — input on the subscription, batched text deltas.
8. Users see "Jeevesbot" by default (renamable); code stays neutral (`assistant`); CLI is `botler`. Trademark check before launch.
9. Go over TypeScript/Python/Rust/Mojo; gRPC not now (interface leaves room).
10. Progressive tool discovery to avoid token bloat: in-app sends per-page tool sets; MCP exposes a small intent-level core + a discovery tool (`find_tools`), uses resources for reference content, treats `tools/list_changed` as an enhancement only. Evals record tool-definition tokens per session.
11. Milestone is progressive: only the next phase is planned in detail; later phases are goal + scope + exit gate, re-planned from what the previous phase learned.
12. **Tracer bullets:** build thin, real end-to-end slices before widening any layer. Tracer 1 = compare guide area → loader → Anthropic adapter → agent loop + `read_guide` → `botler chat` → one eval. Tracer 2 = backend imports ai-tooling → one GraphQL subscription → bare dev-flagged sidebar (pulls Bridge risks forward). Guide fan-out (other 8 areas) waits for Tracer 1.

**Open:** `botler` auth (dev-only header vs long-lived Clerk token); first capability; write access; free vs Pro; UI placement.
