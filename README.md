# Glassbox

A place to write, and an archive that answers in your own words. Write in a fast Markdown editor with live preview and wikilinks, then ask your notebook a question: it quotes the passage you wrote, names the note it came from, and shows exactly how it got there.

Licensed under the [MIT License](LICENSE). See [Contributing](CONTRIBUTING.md)
to get involved and [Security](SECURITY.md) to report a vulnerability privately.

The value is in the depth of the archive, not the cleverness of the answer. The library this was built against runs to 566 notes going back to 2010, and the questions worth asking it are the ones you cannot answer from memory: what you thought about something years ago, and how often you have come back to it since.

Your notes are ordinary Markdown files in a folder you choose. Nothing is uploaded, nothing needs an account, and no model is involved unless you turn one on. There are no API keys and no remote inference.

## What you get

- **Independent notebooks.** Every folder you open is its own glassbox, with its own name, tagline, notes, collections, search and conversations. Switching never mixes results or misplaces a write.
- **A real writing environment.** A production editor engine, Live Preview, `[[wikilinks]]` with completion, backlinks and unlinked mentions, a document outline, a command palette with remappable shortcuts, and templates with daily notes.
- **Ordinary Markdown.** Any `.md` file opens as a document, with or without frontmatter. Opening a file never rewrites it, and edits made in other editors are noticed and reconciled without silent overwrites.
- **Ask, with receipts.** Retrieval that tells a relevant passage from an uncertain match from missing evidence, measured by a published evaluation, with every answer explained.
- **Explore across time.** Compare what you wrote about a topic over the years, follow a thread with the carried context always visible, and revisit saved questions on your own schedule.
- **Optional, local, consented AI.** On-device semantic retrieval and cited synthesis, each off by default, each behind its own consent, each running on your machine.
- **Proof, not promises.** Performance budgets, portability and recovery drills, and a writing-quality gate run as part of delivery.

## Why retrieval first

For a personal note library, the answer to "what did I decide about the Postgres index?" already exists in something you wrote. It does not need to be generated. It needs to be found.

That reframes the problem from generation to retrieval, which buys three things:

- **It cannot hallucinate.** By default every answer is a verbatim passage from a note, with attribution. There is no step where text is invented.
- **It is explainable.** Each answer carries its own reasoning: the terms it searched, how the query was classified, which passages ranked where, and why the top one won.
- **It runs entirely offline.** Your notes never leave the machine.

The tradeoff is real and worth stating plainly: the default Ask cannot summarise across notes, rephrase an answer, or reason about anything you never wrote down. When retrieval is not confident, it refuses and tells you why rather than guessing.

### Optional local models

Two features go beyond lexical retrieval, and both are opt-in:

- **Semantic retrieval** finds ideas you expressed in different words ("car" finding "automobile"). It is evaluated against the lexical baseline on your own archive, shown with explicit coverage and capability states, and never replaces lexical search.
- **Cited synthesis** assembles a concise multi-note answer in which every claim links to the passage that supports it. Generated text is always labelled as generated, conflicting sources are shown rather than reconciled, and it abstains when evidence is thin.

Each model runs locally after a separate, explicit consent. There is no cloud inference, no automatic download, no web lookup, no training on your writing, and no generated text is ever written into your notes.

## How retrieval works

Notes are split into overlapping chunks, tokenised (stopwords removed, stemmed), and scored with TF-IDF cosine similarity against the query. Indexing and search run off the main thread, update incrementally and rebuild from the files, so typing and reading stay responsive as the archive grows.

Retrieval quality is measured, not asserted. A reproducible evaluation reports useful matches, wrong answers and missed answers, and every change to retrieval is judged against it.

The interesting part is the gate. Cosine similarity alone is not sufficient to decide whether an answer is trustworthy. Measured on a real three-note corpus:

| Query                      | Score | Coverage | Correct action |
| -------------------------- | ----- | -------- | -------------- |
| why is my bread flat       | 0.306 | 0.50     | answer         |
| quarterly revenue forecast | 0.339 | 0.33     | refuse         |

The _wrong_ result scores _higher_ than the right one. No single cosine threshold separates them. The second query matched only one of three terms ("quarterly" stemming to "quarter", hitting an unrelated "next quarter") and that one strong match dragged the score up.

So the gate is two-factor, and coverage is a hard requirement:

```
GATE = { minScore: 0.15, minCoverage: 0.5 }
```

Coverage is the fraction of distinct query terms that matched. A passage must clear both bars. This is what turns "here is the closest thing I found" into "I do not have an answer for this."

Note that TF-IDF cosine on short queries clusters in the 0.1–0.5 range and never approaches 1.0. Confidence tiers are calibrated to that real distribution, not to a theoretical 0–1 scale.

## Writing and linking

The editor is built to be a place you want to write in, not a form field.

- **Live Preview.** Source, Live and Read modes over the same buffer. Markup renders as you type and reveals the source under your cursor. Switching modes never changes the bytes, selection, undo history or save state.
- **Wikilinks.** Type `[[` to link notes by title, alias or heading, with completion. Links to headings use the heading text and stay readable in any other editor.
- **Backlinks and unlinked mentions.** Every note shows what links to it and where its title appears unlinked, one click from becoming a link.
- **Outline.** Navigate long documents by heading from the outline, jump to any section, and fold what you are not working on.
- **Command palette.** `Ctrl/Cmd+P` opens documents, `Ctrl/Cmd+Shift+P` runs commands. Shortcuts are remappable, with conflict detection and a cheat sheet.
- **Templates and daily notes.** Templates are ordinary Markdown files with `{{title}}`, `{{date}}` and `{{time}}`. "Open today's note" creates or opens the day's file.
- **Keyboard and assistive technology.** Every action is reachable from the keyboard, IME composition is safe in every mode, and screen readers get real roles and announcements.

Links, headings and tags are indexed into a derived index kept in the browser, scoped to the workspace. It is rebuildable from your files at any time and never an authority over them.

Performance is a stated budget, verified against a fixture library by the writing-quality gate:

| Budget                                         | Target                                             |
| ---------------------------------------------- | -------------------------------------------------- |
| Keystroke to paint in a 20,000-word note (p95) | 50 ms                                              |
| Open a 5,000-word note                         | 300 ms                                             |
| Usable 5,000-note workspace                    | 3 s (index complete in the background within 15 s) |
| Incremental reindex after a save               | 200 ms                                             |
| Palette keystroke to results                   | 100 ms                                             |
| Backlinks panel                                | 150 ms                                             |
| Editor bundle (gzip)                           | 300 KB                                             |

Deliberately out of scope: a plugin API, sync, mobile apps, a graph view, transclusion, block references and vim mode. Glassbox is for writing and finding, and leaves the rest to other tools.

## How notes are stored

One Markdown file per note, in a folder you pick on disk. Each folder is an independent workspace. Glassbox reads any ordinary UTF-8 Markdown file, with or without frontmatter, and opening a file never changes a byte of it. Notes Glassbox creates look like this:

```
---
id: 8f3a2b1c
title: "Postgres index tuning"
tags: ["database","performance"]
createdAt: 2026-09-13T10:04:00.000Z
updatedAt: 2026-09-13T11:20:00.000Z
---

The composite index on (tenant_id, created_at) fixed the sequential scan...
```

Design decisions behind this:

- **One file per note, not one JSON blob.** If you sync the folder with Drive or Dropbox, per-file granularity means editing note A on one machine and note B on another merges cleanly. A single blob would produce a conflicted copy of the entire library and lose one machine's work.
- **Plain Markdown, optional YAML frontmatter.** The frontmatter is verified to parse with a real YAML parser, so the folder opens directly in Obsidian or any editor. Your notes are not trapped in this app, and a file without frontmatter is a first-class document: its title comes from the first heading, then the filename.
- **Identity is never the filename.** For notes with frontmatter it is the `id`; for plain files it is kept in separate workspace state, so your source stays untouched. Rename a file in Finder and the note keeps its identity instead of duplicating.
- **External edits are safe.** Changes, renames and moves made by other editors are detected and reconciled without silent overwrites. Local images resolve only inside the workspace, and remote images stay blocked until you allow each one.
- **Each workspace has its own name.** The name and an optional tagline live in `.glassbox/workspace.json`, travel with the folder, and head the sidebar. Rename a workspace from Settings without touching the folder name or any note; the Browser-only workspace keeps its fixed name.
- **Portable and recoverable.** The workspace is the folder. Indexes are derived and rebuild from the files, and move, restore and interruption drills verify that a workspace can be copied, reopened and recovered without any browser's hidden state.
- **Verse is a tag, not a file type.** The reserved `verse` tag applies line-preserving presentation to any note and can be removed without changing the text.
- **Writes are per note and debounced.** A whole-library save on every keystroke would rewrite every file and thrash folder sync.

Notes are last-write-wins on `updatedAt`, so a newer copy synced from another machine is preserved rather than clobbered.

### Browser support

Folder storage uses the [File System Access API](https://developer.mozilla.org/en-US/docs/Web/API/File_System_Access_API), which is **Chromium only**. Chrome and Edge are the verified targets; other Chromium browsers (Arc, Brave) are expected to work but are not part of the release gate. Firefox and Safari implement only OPFS, with no directory picker.

In those browsers Glassbox opens the **Browser-only workspace**, which stays fully functional but keeps notes in the browser profile rather than on disk. If a Chromium browser cannot open your folder (permission denied, or the folder was moved or deleted), Glassbox says so and offers to reconnect, choose another folder, or open the Browser-only workspace. It never switches to the Browser-only workspace on its own.

Two things to know about the API even in Chrome:

- Folder permission is **not** automatically restored on reload. The app detects this and shows a "Reconnect folder" button, because the browser requires a user gesture to re-grant.
- Notes saved in the browser are **never merged into a folder automatically**. When you open a folder, Glassbox shows what the folder and the browser each hold, and nothing moves until you decide per source. Before it writes anything into a folder, it asks you to choose a backup location outside that folder and verifies the copy. Sources you leave untouched stay as they are, and the choice is remembered until that data changes.
- Adoption is resumable. If it is interrupted, the folder offers "Resume adoption" the next time you open it. If it cannot resume, for example because your browser notes changed, you can discard the unfinished adoption: Glassbox saves a copy of its record in `.glassbox/` and reviews the folder again. Nothing is deleted.
- A folder whose `.glassbox/workspace.json` is malformed, from a newer version, or unreadable is not opened and not modified. Glassbox names the file and what to do next.

## Running it

```bash
npm install
npm run dev
```

| Command                                   | What it does                                                                                                                                  |
| ----------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------- |
| `npm run dev`                             | Dev server                                                                                                                                    |
| `npm run build`                           | `tsc -b` then Vite production build                                                                                                           |
| `npm run build:pages`                     | The same build with the `/glassbox/` base path used on GitHub Pages                                                                           |
| `npm run test`                            | Vitest in watch mode                                                                                                                          |
| `npm run test:run`                        | Single unit test run                                                                                                                          |
| `npm run test:coverage`                   | Unit tests with the coverage thresholds enforced                                                                                              |
| `npm run test:storybook`                  | Every story and its play function, in real Chromium, with accessibility checks                                                                |
| `npm run test:e2e`                        | Playwright end to end and screenshot tests                                                                                                    |
| `npm run storybook`                       | Storybook dev server on port 6006                                                                                                             |
| `npm run bench:editor`                    | Editor benchmark, absolute tier: 5,000-note corpus, budgets P1 to P7, IME and accessibility matrices (needs `npm run build` first)            |
| `npm run bench:editor:smoke`              | Editor benchmark, smoke tier: small corpus, regression check only                                                                             |
| `npm run bench:editor:validate`           | Proves the P1 harness fails a deliberately slow stub editor and passes a fast one                                                             |
| `npm run eval:retrieval`                  | Retrieval evaluation on the development partition, compared with the newest baseline: recall, MRR, false answers and refusals, failure labels |
| `npm run eval:retrieval:release`          | The same on the held-out partition; logs the exposure, local only                                                                             |
| `npm run bench:bundle`                    | Initial-route gzip size against `bench/editor/baselines/bundle.json`                                                                          |
| `npm run lint`                            | Oxlint                                                                                                                                        |
| `npm run format` / `npm run format:check` | Prettier, write or verify                                                                                                                     |
| `npm run typecheck`                       | `tsc -b`                                                                                                                                      |
| `npm run check`                           | Lint, format, typecheck and coverage together: what CI's fast gates run                                                                       |

`npm run build` is the real gate, not `tsc --noEmit`. The build runs `tsc -b` with `erasableSyntaxOnly`, which is stricter and rejects things like TypeScript constructor parameter properties.

## Layout

```
src/
  engine/      retrieval: tokenize, tfidf, router, copy
  storage/     NotesStore interface + localStorage and folder adapters
  hooks/       useNotes, useChat, useStorageBackend
  components/  UI
  styles/      one CSS file per component, tokens in tokens.css
```

`src/engine/` is deliberately free of React and of storage concerns. It is pure functions over plain data, which is why it is the most heavily tested part of the codebase.

`src/engine/copy.ts` holds every fixed string the assistant can say. Because nothing is generated, the assistant's entire vocabulary is enumerable and reviewable in one file.

## Tests

```bash
npm run test:run
```

Retrieval is judged by a reproducible evaluation, and the writing experience by a quality gate covering performance budgets, accessibility, IME input and byte-fidelity round trips. Coverage concentrates on the engine (tokenisation, stemming, scoring, routing) and the storage layer, including an in-memory fake of `FileSystemDirectoryHandle` that exercises the folder adapter without a browser: one file per note, updates in place, retitling without duplicating, external renames, and corrupt files being skipped rather than crashing a load.

The data-loss regression the code review caught (deleting a note while its write is still in flight) has a test that was confirmed to fail when the fix is reverted.

## Quality gates and delivery

Every pull request runs five gating jobs in `.github/workflows/ci.yml`, and a push to `main` only publishes if all five pass. A sixth, `bench`, runs the editor benchmark's bundle check and smoke tier, and a seventh, `eval`, runs the retrieval evaluation's development partition against its committed baseline. Both are informational, not required checks.

| Job         | Gate                                                                                          |
| ----------- | --------------------------------------------------------------------------------------------- |
| `check`     | `npm audit` (high severity), Prettier, Oxlint, `tsc -b`                                       |
| `unit`      | Vitest with coverage thresholds (statements 85, branches 78, functions 85, lines 87)          |
| `storybook` | Story play functions and axe accessibility checks in Chromium, then a Storybook build         |
| `e2e`       | Playwright specs and screenshot comparisons                                                   |
| `build`     | A `/glassbox/` Pages build, booted in a browser to prove every asset resolves under that path |

Lint is a ratchet. Oxlint is allowed 30 existing warnings (`--max-warnings 30` in `package.json`) and no new ones, so lower the number as they are fixed. It went from 26 to 30 only because oxlint 1.91 started flagging four more places in code that was already there; raise it for a linter upgrade like that and never for new code.

Husky runs lint and the format check before each commit, and the type check and unit tests before each push.

### Shipping

Merging to `main` deploys automatically. There is no manual publish step.

- App: https://anindya.dev/glassbox/
- Storybook: https://anindya.dev/glassbox/storybook/

Pages must be set to deploy from **GitHub Actions** (Settings, Pages, Source). The `anindya.dev` domain is owned by the `dutta14.github.io` repository, which is why this project serves under the `/glassbox/` path.

### Screenshot baselines

Screenshot tests compare against per-platform baselines. CI runs on Linux, so it uses the `*-linux.png` files, which cannot be produced on a Mac. After an intentional visual change, regenerate them on the CI image and commit the result to your branch:

```bash
gh workflow run visual-baselines.yml --ref <your-branch>
```

For quick local iteration, `npm run test:e2e:update` rewrites the `*-darwin.png` files.

### Stories

Stories sit beside their component as `*.stories.tsx`. A story's `play` function runs as a test, and an accessibility violation fails it. A rule is only waived per story, with a comment saying why.

### Editor benchmark

`bench/editor/` measures the writing experience against the editor lane's budgets (P1 to P7), scripts seven IME scenarios and checks editor accessibility, all against the production build in a real browser. Read [bench/editor/README.md](bench/editor/README.md) for how to run it and read a report. Baselines in `bench/editor/baselines/` are append-only.

Public claims about editor quality follow the honest-claims rule: "Obsidian-grade for writing" may appear only after Editor 10 passes, with corpus, machine and budgets attached. Until then quote a measured number with its tier and machine, for example "p95 keystroke latency of N ms on the reference machine". Anything a report marks Not measured is not a claim.

### Retrieval evaluation

`bench/retrieval/` runs Ask's retrieval engine, unchanged, over a versioned synthetic corpus of 46 notes and 120 questions in six categories, split into development and held-out partitions. It reports recall at 5, mean reciprocal rank, false-answer and false-refusal rates, each with its numerator and denominator, and labels every failure. Read [bench/retrieval/README.md](bench/retrieval/README.md) for how to run it and read a report, and [bench/retrieval/RUBRIC.md](bench/retrieval/RUBRIC.md) for the human-judgment rubric. Baselines in `bench/retrieval/baselines/` are append-only.

Quote retrieval quality only from a report, with its partition, corpus checksum and commit. Its numbers describe the synthetic corpus, not your library.

## Known limitations

- **Default Ask quotes one passage.** Cross-note synthesis exists only as the optional, consented local feature, and its answers are generated interpretation with claim-level citations, never verified truth.
- **Semantic matching is optional.** Without it, retrieval is lexical, so "car" does not match "automobile". Semantic retrieval needs a capable device and a model you have chosen to download.
- **Saved questions run when the app is open.** Rediscovery checks on app open at the cadence you chose. There are no notifications, no background jobs and no promise of execution while the browser is closed.
- **Folder storage is Chromium only**, verified on Chrome and Edge.
- **No sync, no mobile app, no plugin API.** Use Drive, Dropbox or Git on the folder for sync. Links are not rewritten when you rename a note, and there is no graph view, transclusion or block references.
- **Stemming is a hand-rolled suffix stripper**, not a full Porter implementation. It handles the common English families and is tuned against the sample corpus.
