# Contributing to Glassbox

Glassbox is a local-first personal archive that retrieves attributed passages
from your own writing. Contributions should protect the archive, keep retrieval
explainable, and make reading and writing dependable.

## Before starting

For a bug, [open an issue](https://github.com/dutta14/glassbox/issues) with steps
to reproduce, expected and actual behavior, browser/OS, and a minimal synthetic
example. For a substantial feature, storage change, or new dependency, discuss
the approach in an issue before building it. Roadmap proposals are ideas for
review, not commitments or authorization to implement them.

Report vulnerabilities privately using [the security policy](SECURITY.md), not
in public issues or pull requests. Never attach a real personal archive,
credentials, browser storage exports, or unredacted logs. Use invented notes
and inspect screenshots and test artifacts for private content before sharing.

## Local setup

Use the Node.js version in `.nvmrc` (currently Node 22) and npm.

```bash
npm ci
npm run dev
```

For browser tests, install Playwright's Chromium:

```bash
npx playwright install chromium
```

On Linux, Playwright may also require system dependencies; CI uses
`npx playwright install --with-deps chromium`.

The [README](README.md) describes the storage model, supported browsers,
directory layout, and available commands. Folder access requires a
Chromium-based browser; other supported browsers use browser-local storage.
Back up any real notes separately and develop against a disposable test folder.

## Making a change

- Keep pull requests focused and follow existing TypeScript, React, and CSS
  patterns. Avoid unrelated refactors or dependency updates.
- Keep `src/engine/` independent of React and storage. Preserve attributed
  evidence and refusal behavior; similarity scores are not correctness
  probabilities.
- Protect document identity, metadata, and existing files. Explain migration,
  failure, and recovery behavior for storage changes.
- Preserve local-first behavior. Discuss any new network access, telemetry,
  model downloads, or transmission of note content explicitly before adding it.
- Include keyboard access, visible focus, and appropriate semantics for UI
  changes. Test reading and editing in both themes where affected.
- Add focused regression tests for changed behavior using synthetic data.
  Update stories and screenshots only when the intended UI changes.

## Validation

For code changes, run the fast checks and production build:

```bash
npm run check
npm run build
```

For changes affecting UI, browser storage, or integration behavior, also run the
relevant browser suites:

```bash
npm run test:storybook
npm run test:e2e
```

CI runs dependency audit, formatting, lint, type checking, coverage, Storybook,
end-to-end tests, and the GitHub Pages build/smoke test. All required checks
must pass before merging. Existing lint and coverage allowances are not a
reason to add new warnings or weaken thresholds.

For changes to the editor or anything it renders, also run the editor benchmark
(see [bench/editor/README.md](bench/editor/README.md)):

```bash
npm run build
npm run bench:bundle
npm run bench:editor:smoke
```

Do not quote editor performance in a pull request, README or release note
unless a benchmark report backs it, with its tier and machine. "Obsidian-grade
for writing" stays out of public material until Editor 10 passes.

For changes to `src/engine/` or anything that affects what Ask retrieves,
also run the retrieval evaluation (see
[bench/retrieval/README.md](bench/retrieval/README.md)):

```bash
npm run eval:retrieval
```

Tune only against the development partition. Do not run
`npm run eval:retrieval:release` while iterating; it reads the held-out set and
logs the exposure. Do not quote retrieval quality unless a report backs it, with
its partition, corpus checksum and commit.

Screenshot baselines are platform-specific. See the README's
[screenshot baseline instructions](README.md#screenshot-baselines) for intentional
updates; do not replace Linux baselines with Mac captures.

Documentation-only changes do not need application test runs locally. Check
their accuracy, links, and formatting; CI still runs on the pull request.
Git hooks run lint/format before commits and type checks/unit tests before
pushes, including documentation-only changes. Do not bypass them to hide a
failure.

## Opening a pull request

Target `main`. Describe the problem, what changed, how it was validated, and any
remaining risks. Include synthetic-data screenshots for visible changes and
link the relevant issue when one exists. Call out storage compatibility,
privacy, dependency, and accessibility implications rather than leaving them
for reviewers to discover.

Keep feedback constructive and focused on the work. Maintainers may request
changes or decline work that does not fit the project's direction.

## License

By submitting a contribution, you agree to license it under the project's
[MIT License](LICENSE). Submit only material you have the right to contribute.
Third-party code and assets must retain their applicable notices and have
compatible terms. This does not grant Glassbox rights to users' private notes.
