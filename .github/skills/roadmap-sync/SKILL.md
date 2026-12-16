---
name: roadmap-sync
description: Keep the Glassbox roadmap in sync across the combined HTML, the 40 milestone specs in specs/roadmap/ (Notes, AI, Editor, Creative), the GitHub issues, and the Projects board. Use when the roadmap content, a milestone spec, or an issue changes, or when asked to "sync the roadmap", "update the roadmap everywhere", or "regenerate the roadmap issues".
---

# Roadmap sync

The Notes (01-10) and AI (01-10) milestones exist in four places and are generated from one source; never hand-edit the later ones, because the next sync overwrites them.

The **Editor and linking** (`editor-01..10`) and **Creative practice** (`creative-01..10`) lanes are different: their Markdown specs, and their UI proposal PNGs in `specs/roadmap/images/`, are authored directly in this repo through normal PRs and are the source of truth. `build` and `pr` never touch `editor-*` or `creative-*` files; they only regenerate the README index around them. The combined HTML reads them from this repo (`GLASSBOX_REPO`, default `~/GitHub/glassbox`), so rebuild the HTML after editing them. `milestone-specs/` in the package stays at 20.

```
roadmap package (source of truth)          ~/GitHub/glassbox-roadmap-specs
  brainstorming/*.html  ->  combined-roadmap/glassbox-combined-roadmap.html
                        ->  milestone-specs/*.md + images/
specs/roadmap/ in this repo                (copy of milestone-specs/, via PR)
GitHub issues #29-#48 + Editor and Creative issues     (bodies rendered from specs/roadmap/)
Project board users/dutta14/projects/2     (Phase field: Crawl 1-3, Walk 4-7, Run 8-10 per lane)
```

Script: `.github/skills/roadmap-sync/sync-github.py` (Python 3, needs `gh` with the `project` scope). Issue numbers are in `github-issues.json` beside it, keyed `notes-NN` / `ai-NN` / `editor-NN` / `creative-NN`. Set `GLASSBOX_ROADMAP_PKG` if the package is not at `~/GitHub/glassbox-roadmap-specs`.

## Workflow

Run from the repo root. Start with `python3 .github/skills/roadmap-sync/sync-github.py status`.

1. **Edit the source** in the package (`brainstorming/*.html`, or `combined-roadmap/combined.css` / build scripts for styling). Only for content or style changes; skip if only syncing.
2. **Build**: `sync-github.py build` regenerates the combined HTML and `milestone-specs/`. For HTML changes also run `node combined-roadmap/check-combined-roadmap.cjs` in the package (axe, links, print) and test the dark-mode toggle without `bypassCSP`.
3. **Confirm with the user**, then **PR**: `sync-github.py pr` copies the specs to a `docs/roadmap-specs-<date>` branch and opens a PR. This publishes to a public repo.
4. **Merge** once checks pass (`check`, `unit`, `storybook`, `e2e`, `build`) using a merge commit (`gh pr merge --merge --delete-branch`). Then `git checkout main && git pull`.
   - If `check` fails on `npm audit`, merge the open Dependabot PR first.
   - A `storybook` failure from an apt/Playwright 403 is a runner flake; rerun it.
   - A one-off `unit` failure in `src/App.books.test.tsx` (`aria-current` on a new collection row) passed on rerun; it is flaky. Rerun with `gh run rerun <id> --failed`.
5. **Issues**: `sync-github.py issues --dry-run` shows what would change; then `sync-github.py issues`. It refuses to run until the working tree matches `origin/main`, because issue bodies link to files and images on `main`. It edits changed issues in place, and creates any missing ones (labels `<lane>,<phase>,enhancement`, GitHub Milestone, board item with Phase; for a new lane it also creates the label and Milestone) and records their numbers.
6. **Verify**: `status` should report everything in sync and "30 already current". Spot-check one issue image loads.

## Pitfalls

- Issues are matched by `github-issues.json`, not title. If an issue is deleted, remove its key so it is recreated.
- Cross-links in issue bodies use issue URLs; in the Markdown specs they are relative `.md` links. Both are produced by the script.
- Don't use `str.replace` with a loose marker when patching `build-combined-roadmap.py` (`def main` also matches `def main_inner`).
- The page's CSP pins a hash of the inline theme script; it is recomputed at build time, so never edit the generated HTML by hand.
- macOS bash is 3.2 (no associative arrays); script in Python.
- The image viewer caches by filename; copy screenshots to a fresh path to see changes.
- The roadmap is proposals for review, not commitments (see CONTRIBUTING). Issue bodies start with a "Proposed, not implemented" banner; keep it.
