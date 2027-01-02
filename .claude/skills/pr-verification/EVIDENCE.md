# Evidence: capture, upload, embed

**Whether** a PR needs screenshots or video is decided by [PR_WORKFLOW.md → Demo requirement](../../../.docs/PR_WORKFLOW.md#demo-requirement-ready-for-review), not here: a local end-to-end run is enough unless the UI is new and the owner will want to see it, or evidence is asked for. This file decides **what format** once capture is called for: video for behaviour (after only), before/after screenshots for pure appearance.

## What to capture

**Video, for behaviour:** anything a user does or sees happen (clicks, typing, navigation, scrolling, hover, toggles, loading more, popovers opening and closing, a button changing with the input, a new tab opening, animations). A still can't show that a hover draws a connector, a popover closes on success, or a form syncs as you type. If you're unsure whether something counts as behaviour, record a video.

- **Record the after only.** No "before" clip: show the change working on the branch.

**Screenshots, for pure appearance:** the change doesn't affect behaviour, or the behaviour isn't relevant to the change (spacing, colour, typography, alignment, a layout fix on a fixed screen). Take a **before/after pair** at the same width, so the reviewer can see the difference.

- Use the `filePath` parameter on `take_screenshot` to save directly. Prefer viewport-sized shots: a full-page shot of a long feed comes out too tall to read.

A PR with both kinds of change gets both.

## Widths

For each flow, ask whether the change looks or behaves differently on a phone (375px) than on desktop (1280px; 768px if tablet matters). If it does, capture each width that differs: a layout that stacks on phones, a control that moves or hides, a mobile-only gesture. If it doesn't, one width is enough; say which one you used and why one is enough.

## Naming and checking

Save everything to `~/Downloads/screenshots/` with the `sv-` (Self-Verify) prefix. These files aren't committed to the repo.

- Video: `sv-{plan}-video-{NN}-{what}-{width}px.mp4`, e.g. `sv-bible-video-01-add-psalm-139-1-10-1280px.mp4`.
- Screenshot: `sv-{plan}-{description}-{width}.png`, e.g. `sv-01-02-mobile-375px.png`.

**Check a video before calling it evidence:** pull a few frames (an ffmpeg contact sheet works) and confirm the clip shows the steps, not a loading screen.

## Before creating the PR

- Console output showing no errors
- Verification commands output
- If the demo requirement calls for capture:
  - A video of every behaviour the PR changes (after only), at each width where it differs
  - Before/after screenshots for appearance-only changes, at each width where they differ
  - The `sv-*` videos (with GIF previews) and screenshots uploaded and linked in the PR, as below

To link these files in a PR, upload them as assets on a dedicated GitHub Release that acts as a permanent asset bucket, then put the resulting URLs in the PR body.

## One-time setup

Check whether the bucket release already exists before creating it:

```bash
gh release view screenshots
```

If it doesn't exist yet, create it once:

```bash
gh release create screenshots \
  --title "Verification Screenshots" \
  --notes "Asset bucket for PR self-verification screenshots. Not a versioned release — do not use for changelog/version tracking." \
  --prerelease
```

## Per-PR workflow

1. **Upload this PR's screenshots** (`--clobber` overwrites same-named assets safely on re-runs):
   ```bash
   gh release upload screenshots ~/Downloads/screenshots/sv-<plan>-*.png --clobber
   ```

2. **Get shareable URLs** for just the files you uploaded:
   ```bash
   gh release view screenshots --json assets --jq '.assets[] | select(.name | startswith("sv-<plan>-")) | .browser_download_url'
   ```

3. **Paste them into the PR body's Demo section** as markdown images:
   ```markdown
   ### Screenshots
   | Viewport | Screenshot |
   |---|---|
   | Mobile (375px) | ![mobile](https://github.com/CodeWarrior-debug/perspectize/releases/download/screenshots/sv-01-02-mobile-375px.png) |
   | Tablet (768px) | ![tablet](https://github.com/CodeWarrior-debug/perspectize/releases/download/screenshots/sv-01-03-tablet-768px.png) |
   | Desktop (1280px) | ![desktop](https://github.com/CodeWarrior-debug/perspectize/releases/download/screenshots/sv-01-04-desktop-1280px.png) |
   ```

## Why a release instead of committing the images

- Keeps screenshot binaries out of git history entirely (no repo bloat, no LFS needed)
- GitHub renders release-asset image URLs inline in PR markdown same as any other image
- One persistent `screenshots` release accumulates assets across every PR — no per-PR release/tag needed
- `--clobber` makes re-uploading after a fix idempotent — same filename just replaces the old asset and the PR's existing markdown link keeps working

## Videos

Record the running app with the shared recorder (`~/.claude/tools/video-capture/record-clip.mjs`) or a copy adapted under its `demos/<name>/` folder, with [`tools/video-capture`](../../../tools/video-capture/README.md) (CDP screencast + a venv-bundled ffmpeg; the DevTools MCP itself can't record), or with Vitest Browser Mode's opt-in `recordVideo` (see [VITEST_BROWSER_CAPTURE.md](../../../.docs/VITEST_BROWSER_CAPTURE.md)). The same bucket release hosts videos, and upload and URL lookup are identical to screenshots with a different glob:

```bash
gh release upload screenshots ~/Downloads/screenshots/sv-<plan>-*.mp4 --clobber
gh release view screenshots --json assets --jq '.assets[] | select(.name | startswith("sv-<plan>-")) | .browser_download_url'
```

### Embedding — GIF preview linked to the mp4

**A `<video>` tag does not work for release assets.** Tested with `gh api markdown` (mode `gfm`): the sanitizer strips `<video src="…releases/download/…mp4" controls>` down to an empty paragraph, and a bare `.mp4` URL renders as a plain link with no player. GitHub only produces an inline player for files dragged into the PR description box in the web UI, which can't be scripted.

What renders inline from a release asset is an **animated GIF**. Make a small preview GIF from the mp4 and embed it as an image that links to the full-quality mp4:

```bash
ffmpeg -i sv-<plan>-video-01-<what>-1280px.mp4 \
  -vf "fps=8,scale=880:-1:flags=lanczos,split[a][b];[a]palettegen=max_colors=96[p];[b][p]paletteuse=dither=bayer:bayer_scale=4" \
  sv-<plan>-video-01-<what>-preview.gif
gh release upload screenshots sv-<plan>-video-01-<what>-preview.gif sv-<plan>-video-01-<what>-1280px.mp4 --clobber
```

```markdown
[![What the clip shows](https://github.com/CodeWarrior-debug/perspectize/releases/download/screenshots/sv-<plan>-video-01-<what>-preview.gif)](https://github.com/CodeWarrior-debug/perspectize/releases/download/screenshots/sv-<plan>-video-01-<what>-1280px.mp4)
```

(`ffmpeg` is the binary bundled with the `imageio-ffmpeg` venv described in the video-capture README; screencast clips of mostly-static UI stay under ~1 MB as GIFs.) A short sentence above the embed saying what to look at helps, since a GIF has no controls and loops.

## Required permission

`gh release create`/`gh release upload`/`gh release view` need the `Bash(gh release:*)` allow rule in `.claude/settings.json`.
