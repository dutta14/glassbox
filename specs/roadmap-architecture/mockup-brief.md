# Synthetic UI proposal brief (Editor and Creative lanes)

Goal: one hi-fi static mockup PNG per milestone, in the same style as the existing AI and Notes proposals.

## Reference (read these first)

- Finished examples: `/Users/anindya/GitHub/glassbox/specs/roadmap/images/ai-01.png` ... `notes-10.png` (view at least 4 of them, including a gate/report milestone such as `ai-10.png` and `notes-10.png`).
- Existing board source: `/Users/anindya/GitHub/glassbox-roadmap-specs/glassbox-visuals/boards.html`, `boards.css`, `boards.js` (screens as JS template functions, one per step) and `capture-boards.cjs` (Playwright capture). Reuse `boards.css` classes and the Glassbox tokens at `/Users/anindya/GitHub/glassbox/src/styles/tokens.css`. Fonts: EB Garamond for reading text, Inter for UI.
- Real app styles for fidelity: `/Users/anindya/GitHub/glassbox/src/styles/*.css` and `src/components/*`.
- Spec format example with the image line: `/Users/anindya/GitHub/glassbox/specs/roadmap/ai-01-*.md` lines 1-7.

## Output per milestone NN of lane L (L = `editor` or `creative`)

1. Source: `/Users/anindya/GitHub/glassbox-roadmap-specs/lane-mockups/L/L-NN.html` (self-contained: link or inline the shared CSS by relative copy; no network; no external requests). Add a shared `lane-mockups/L/mockups.css` only if you are the first author for that lane; otherwise reuse it. Name any new CSS classes with a lane prefix (`ed-` or `cr-`) so authors do not collide. If another author already created the shared file, append only; never rewrite theirs.
2. Image: `/Users/anindya/GitHub/glassbox/specs/roadmap/images/L-NN.png`, viewport 1440x1150, deviceScaleFactor 1, captured with Playwright from `/Users/anindya/GitHub/glassbox/node_modules/playwright` (chromium headless; abort non-file requests; wait for `document.fonts.ready`). Use the same top proposal bar as the existing boards: "GLASSBOX / VISUAL PROPOSAL", then "NN / Milestone title", then "Synthetic content · illustrative states, never measured results".
3. Spec edit: in `/Users/anindya/GitHub/glassbox/specs/roadmap/L-NN-*.md`, insert directly after the bold lane line (`**Creative practice lane · ...**`/`**Editor and linking lane · ...**`; keep that line as is) and before the next section:
   - a blank line, the image line `![ALT](images/L-NN.png)`, a blank line, then the caption `*Static UI proposal, synthetic content. <one sentence on what to inspect.>*`
   - ALT: 1-2 sentences, 120-300 characters, describes what the screen shows (state, key labels, relationships), not "screenshot of".
     Do not change any other line of the spec. The italic caption is the only allowed italic.

## What each screen must show

- The milestone's primary screen in its most informative state, built from the spec's "Content and interaction contract" and acceptance criteria. Use the spec's EXACT strings (button labels, headings, messages, field labels, error text). Quote them from the spec; do not paraphrase.
- Show the design stance: quiet, no streaks, counts used as pressure, badges, emoji, exclamation marks, or celebratory copy (Creative lane). No telemetry or generated text.
- Writing content is synthetic and plausible (an essay, a verse, a novel in chapters, a journal). No real people, no personal archive. Use consistent invented book names across the lane: the novel "The Salt Road" (12 chapters), the essay collection "Small Hours", the verse book "Weather Map". Dates in 2026.
- For gate or report milestones (Editor 01 and 10, Creative 10), show a results/report screen with clearly synthetic, illustrative numbers and the "Synthetic content" notice, like `ai-10.png`; never present them as measured.
- Include at least one focus state or keyboard cue where the spec describes one. WCAG AA contrast (4.5:1 text, 3:1 UI).
- Layout must fit 1440x1150 with no clipped text and no horizontal overflow; verify with a DOM check (scrollWidth <= 1440, no element text clipped in key containers) and view the PNG yourself. Fix and recapture until it is clean.

## Rules

- Do not commit, do not push, do not touch other milestones' files, do not edit `sync-github.py` or the roadmap builder.
- Write files only with the create/edit tools; use bash only to run Playwright/node/python.
- Do not use the characters em dash or exclamation marks in on-screen copy unless they appear in the spec's exact strings.
- When done, reply in at most 6 lines: files created, any spec/UI contradictions you found (quote the spec line), and anything you could not verify.
