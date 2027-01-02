# UX audit: the perspective editor (add / edit perspective)

**Scope:** `frontend/src/lib/components/PerspectivePopover.svelte`, `RatingInput.svelte`, `FeelWheel.svelte`, `AddFieldSearch.svelte`, `CommentsEditor.svelte`, `PerspectiveActions.svelte`, `lib/queries/perspectives/usePerspectiveSave.ts`, `shadcn/dialog/dialog-content.svelte` · desktop 1440×900 and phone 390×844 · static code plus the running page (every size below was measured in the live dialog, not estimated)
**User goal assumed:** record or change a take on one item — a few ratings, maybe feelings and a written review — and save it.
**Verdict:** Needs work · **Score:** 24/36 (67%) · **Findings:** 0 P0, 2 P1, 5 P2, 2 P3

## Findings

| # | Sev | Law | Evidence | Why it hurts the user | Fix |
|---|-----|-----|----------|------------------------|-----|
| 1 | P1 | Fitts' Law (+ Signifiers, Constraints) | Measured in the open dialog at 1440×900: `Increase <field>` / `Decrease <field>` chevrons are **14×14 px** (8 of them, `RatingInput.svelte:178-184,214-220`); `Remove <field>` is **16×16 px** (4, `RatingInput.svelte:236-247`); the value box is **60×20 px** (`:186-204`); the dialog's own close control is **16×16 px** (`shadcn/dialog/dialog-content.svelte:38-45`); `Expand comment` is 22×22 and the 18 comment-toolbar buttons are 26×22 (`CommentsEditor.svelte:555-596`). WCAG 2.2 AA 2.5.8 asks for 24×24 CSS px; 2.5.5 (AAA) and Apple's HIG ask for 44 on touch. | The stepper that sets every rating is the smallest thing on screen, and on a phone the tap that misses it lands in the 60 px number box beside it. The field-removal X overlaps the field's own corner, so a slip deletes a field instead of adjusting it. | Give each one a hit area of at least 24×24 (5 px of padding around a 14 px chevron; 4 px around the 16 px X; 4 px vertical padding inside the value box) and 44×44 on touch widths. Move `Remove` clear of the value box rather than pinning it at `-6px`. |
| 2 | P1 | Fitts' Law (+ Signifiers, Constraints) | The four rating bars are the only pointer-set control: measured **110×4 px**, `cursor: pointer`, `tabIndex: -1`, `role="presentation"`, no `aria-valuenow` (`RatingInput.svelte:250-265`). A click maps x across 110 px onto 0–10 (`RatingInput.svelte:131-137`). | A 4 px-tall target cannot be hit on purpose, and there is no keyboard or screen-reader path to the same value. | Either make the bar a real slider — ≥24 px hit area (keep the 4 px visual track), `role="slider"`, `aria-valuenow/min/max`, arrow keys — or drop it and let the value box and chevrons be the only way to set a precise number. |
| 3 | P2 | Constraints | Save is enabled in a form where nothing has been filled: measured **65 interactive elements, 0 disabled** in the create dialog; `PerspectiveActions.svelte:75-84` disables it only while a request is in flight. The emptiness is caught after the click — `usePerspectiveSave.ts:120-128` shows `toast.error('Please fill in at least one field')`. | The system knows the form is empty and still lets the person press the primary button; the failure arrives in a corner toast that does not say what to fill in. | Keep Save disabled until the first rating, thumb, feeling or comment arrives, with a one-line hint next to it (`Add a rating, a feeling or a comment to save`). |
| 4 | P2 | Hick's Law (+ Cognitive Load, Von Restorff Effect) | The create dialog holds 58 buttons, 6 inputs and 1 switch (65 interactive targets) at equal visual weight: 4 rating fields × 5 targets, 20 wheel emoji plus a wheel search box, an "Add a field" search, two thumbs, the private switch, 18 comment-toolbar buttons, Cancel and Save. The feel wheel is always open on desktop — measured 346×396 px — and its 20 emoji are the loudest element in the dialog (`PerspectivePopover.svelte:395-398`). On the phone sheet the same form measures 46 targets instead of 65, because the wheel starts collapsed there and its emoji reach the dialog only after the button is pressed. | A person who came to give one rating has to find the four ratings inside a wall of equal-weight controls, and the loudest thing on screen is the feature they were least likely to want. | Lead with the four ratings. Keep the wheel collapsed behind the "Add a feeling" button that already exists (`:376-383`, currently `sm:hidden`) at every width, pre-opened only when the perspective already holds feelings; keep "Add a field" collapsed until something is rated. |
| 5 | P2 | Signifiers (+ Discoverability) | `PerspectivePopover.svelte:305-317`: the trigger is a `group` with `group-hover:opacity-100` and `pointer-events-none`; measured in the open dialog, the tip's computed `opacity: 0` and `pointer-events: none`, its text "Add as much or as little as you like". No focus or click handler on the trigger (`:306-312`). | It is the only sentence in the dialog that explains what the form is for, and it cannot be reached on a phone or by keyboard at all, nor read twice on desktop. | Make the trigger a click/tap toggle with state (`aria-expanded`), or put the sentence on the screen as one line under the title. |
| 6 | P2 | Signifiers | `AddFieldSearch.svelte:113-119`: Enter calls `addExisting(filtered()[0])`, and invents a custom field when there is no match. The dropdown renders `{#each filtered()}` with no active or highlighted row (`:171-181`). | Typing `cl` and pressing Enter quietly adds Clarity; typing a word with no match and pressing Enter invents a field. Nothing on screen says which of the two will happen. | Track and highlight an active row, bind Enter to it, and let arrow keys move it; or require an explicit click on the row you want. |
| 7 | P2 | Conceptual Model (+ Signifiers) | `PerspectivePopover.svelte:400-414`: the row shows `Private` with "Only you can see private perspectives" and a switch that starts off for a new perspective (`:93`). Nothing states who can see a perspective that is left public. | Someone deciding whether to share has to guess the audience, on the control where the guess matters. | Name both states where the switch is: "Public — anyone on Perspectize can read this" / "Private — only you". |
| 8 | P3 | Law of Closure | `PerspectivePopover.svelte:321`: the item's name is rendered with `line-clamp-1` and no `title` attribute or expander; measured, it is the second line of the dialog header. | A long title is cut off with no way to read it inside the dialog, so the person cannot confirm which item they are rating. | Add `title={contentName}` and allow two lines from 640 px up. |
| 9 | P3 | Aesthetic-Usability Effect | Measured in the open dialog: **9 distinct font sizes** — 9, 11, 12, 13, 13.5, 14, 16, 18, 24 px. The 9 px ones are the 20 wheel labels (`FeelWheel.svelte:108`), the only text naming each emoji. (WCAG sets no minimum size; this is a legibility judgement, not a published floor.) | The wheel's labels are unreadable at phone width without zooming, and nine sizes with no system behind them make the dialog look improvised next to the rest of the app. | One scale (11 / 13 / 14 / 18) across the dialog, with the wheel labels at 11 px. |

## Scorecard

| Lens | Score | Decided by |
|------|-------|------------|
| 1 Focus | 4 | No findings. One primary action, filled, at the end of the form; the loudest element problem is scored under #4. |
| 2 Choice and load | 2 | #4 P2 |
| 3 Visual structure | 3 | #8 and #9, both P3 |
| 4 Targets and movement | 1 | #1 and #2, both P1 |
| 5 Signals and feedback | 2 | #5, #6 P2 |
| 6 Expectations | 2 | #7 P2 |
| 7 Input and recovery | 2 | #3 P2 |
| 8 Progress and endings | 4 | No findings. A single-step form with no progress to show; a save closes the dialog, confirms with a toast (`useCreatePerspective.ts:64`, `useUpdatePerspective.ts:52`) and the row updates behind it; deletion is confirm-gated. |
| 9 Honesty | 4 | No findings. No pre-checked extras, no scarcity or urgency copy, nothing that steers against the person's own goal. |

## What works

- Every rating field is a real `<label for>` bound to its control — measured: all four linked — so the whole label is part of the target (Signifiers, Fitts' Law).
- An unset rating reads `—` (`RatingInput.svelte:197`) and never invents a number, and the first step in either direction lands on the same neutral 5.000 (`:59-61`), so nobody records a rating by mis-tapping (Constraints).
- Unsaved work survives a reload or a closed tab: the draft is flushed on `pagehide` and when the page hides (`PerspectivePopover.svelte:534-539`) and restored with a visible "Restored unsaved draft / Discard draft" bar (`:524`) (Zeigarnik Effect, Peak-End Rule).
- Deleting your own perspective asks first, in a `role="alertdialog"`, names the consequence and puts the destructive action in red (`PerspectiveActions.svelte:39-56`) (Constraints, Stroop Effect).

## Not checked

- **The filled-in edit state and another user's read-only view were not captured.** Both come from the same component, and the code paths behind the `readOnly` and `existingPerspective` branches were read, but no screenshot or measurement of them exists in this report.
- **Whether people reach for the wheel or the four ratings**, and whether four fixed dimensions cover what they want to record: a usability test of the form with about five people (`ux-methods`).
- **Real save latency** (Doherty Threshold): the dialog closes optimistically, so the screen cannot show it.
- **Screen-reader behaviour of the rating bar and the tooltip**: no assistive technology was driven here.
- **Light theme and long content**: captures were taken in the default theme with an empty review; a 500-word review, five feelings and six custom fields change the dialog's height (measured body scroller 490 px content in a 431 px box at 1440×900).

## Next step

Nothing has been changed. Reply `fix all`, `fix 1, 3` or `fix P0 and P1` and I will apply those findings with the `ux-fix` skill, smallest change first.
