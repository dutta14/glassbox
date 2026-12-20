# Notes 04: make ordinary Markdown the single document model (issue #32). Architecture contract

Source of truth: `specs/roadmap/notes-04-open-ordinary-markdown.md` (12 acceptance criteria). This contract fixes the
decisions the spec leaves open. Where it and the code disagree, the code wins and this file is fixed in the same change.

## Today (verify before building)

- `src/storage/markdown.ts` `parseNote` is strict: it needs Glassbox front matter (`id`, JSON `title`, JSON `tags`,
  `createdAt`, `updatedAt`). `fileSystemStore.list()` drops any other `.md` file in `notes/` without a word, and
  `serialiseNote` rewrites the whole file in the Glassbox shape. A plain file that someone edited would lose its BOM,
  its CRLF line endings, its YAML and its file name.
- `put` renames the file to `<slug>-<id>.md` when the title changes. When two files claim one id, `list()` keeps the
  one with the newer `updatedAt` and ignores the other.
- There is no Markdown renderer. `ReadingView` (`NoteReading.tsx`) prints the body as literal text with section breaks,
  a drop cap, a leading image and search highlighting. The editor (`NoteEditor.tsx`) overlays the same `ReadingView` on
  its textarea and maps carets by `data-offset`.
- `readAsset` already refuses `..` segments. `utils/noteImage.ts` already has `isExternalAsset`.
- AI 03 added a loose YAML subset parser in `src/import/frontmatter.ts`, which is lazy-loaded, and typed provenance.
  `workspace/discover.ts` (Notes 01) reports folder notes that fail `parseNote` as corrupt.

## Decisions

### D1. A loss-aware envelope (`src/document/`, pure TypeScript, on the boot path, kept small)

```ts
// src/document/envelope.ts
interface DocumentEnvelope {
  path: string; // relative to notes/, e.g. "river.md". Original case kept.
  kind: "glassbox" | "markdown"; // glassbox = strict parseNote() succeeds (legacy model)
  bom: boolean;
  newline: "lf" | "crlf" | "mixed"; // how a changed body is written back: see D3
  finalNewline: boolean;
  frontMatter: null | {
    raw: string; // verbatim, delimiters included, original newlines
    state: "parsed" | "partial" | "unclosed" | "duplicate-keys";
    fields: Record<string, FrontMatterValue>; // known keys only, read-only, never objects
    diagnostics: Diagnostic[];
  };
  bodyStart: number; // UTF-16 offset in the decoded text where the body begins
  body: string; // decoded body with LF newlines (what the app edits)
  declaredId: string | null;
  title: string;
  titleSource: "front matter" | "first heading" | "file name" | "untitled";
  diagnostics: Diagnostic[]; // envelope level: metadata, title, encoding notes
  revision: string; // fingerprint() of the decoded original text (src/provenance/evidence.ts)
  bytesFingerprint: string; // fingerprint of the raw bytes as latin1, cheap and sync; used for write guards
}
interface Diagnostic {
  code: DiagnosticCode;
  message: string;
  line?: number;
  column?: number;
  byteOffset?: number;
}
```

- Decode with `TextDecoder("utf-8", { fatal: true, ignoreBOM: true })` and strip a leading U+FEFF yourself, remembering
  `bom`. An invalid sequence is a file-level failure (D6), never a replacement-character document. Locate the first
  invalid byte for the diagnostic by re-decoding prefixes, binary search, capped at 64 KiB of scanning.
- Front matter only opens at byte 0 (after a BOM), with `---` followed by LF or CRLF. It closes at the first line that
  is exactly `---` or `...`. Move `parseLooseFrontMatter` from `src/import/frontmatter.ts` to
  `src/document/frontmatter.ts`, have `src/import/` import it from there, and extend it:
  - Duplicate keys give state `duplicate-keys` and a diagnostic.
  - `!tag`, anchors (`&`, `*`), `<<` merges, flow mappings `{...}`, block scalars and nested maps give a
    `partial` diagnostic.
  - Values are bounded: at most 256 lines, 64 KiB per block and 4 KiB per scalar.
  - It never builds objects from YAML: values are strings, string arrays, booleans, numbers or null.
  - Comment lines (`#`) are ignored, and kept in `raw`.
- Known keys: `id`; `title`; `tags`/`tag`/`keywords`; `createdAt`/`created`/`date`/`published`; `updatedAt`/`updated`/
  `modified`; `format`; `author`/`authors`/`by`; `authorship`; `exclude`/`glassbox-exclude`; `ai-generated`.
  Legacy Glassbox JSON-encoded `title`/`tags` values parse through the same path.
- `kind: "glassbox"` only when the strict `parseNote` accepts the decoded text. Those files keep today's model
  exactly: `serialiseNote`, slug-id renames. All other files are `markdown`.

### D2. Title resolution (`src/document/title.ts`)

The first that applies wins:

1. A `title` front matter value that is a string and not blank once trimmed. An empty, null, number or list value
   falls through, and a non-string value adds a diagnostic.
2. The first level-1 heading that is outside fenced and indented code: ATX `# x` or setext `x\n===`. The Markdown
   is flattened to text: emphasis, code, links (keeping their text) and images (keeping their alt) are stripped, and
   entities are decoded.
3. The file name stem, without `.md` in any case.
4. "Untitled document".

A legacy `glassbox` note with an empty title uses step 2, then `COPY.untitled`. It skips step 3, because its stem is
a generated slug.

The resolved title is never written to the body or the front matter. Editing an H1 changes the displayed title on
the next parse and never renames the file. In the reading view, when `titleSource === "first heading"`, that one H1
is omitted from the rendered body, so the title doesn't show twice. This is presentation only; the source keeps the
H1.

The `Note` shape stays as it is, with these additions:

```ts
interface Note {
  // existing fields...
  /** Set for documents read from a folder. Derived on read, never serialised. */
  source?: DocumentSource;
}
interface DocumentSource {
  path: string;
  kind: "glassbox" | "markdown";
  titleSource: DocumentEnvelope["titleSource"];
  diagnostics: Diagnostic[];
  metadataLocked: boolean;
  rawFrontMatter: string | null;
  revision: string;
  idOrigin: "source" | "registry";
}
```

- `metadataLocked` is true for every `markdown` document in this milestone: nothing writes its front matter yet
  (Notes 05 owns explicit metadata edits). For a document with a malformed, partial or duplicate-key block, the
  message is "Metadata could not be read. Source was kept unchanged." For clean front matter the reason is "Editing
  this document's metadata arrives in a later milestone."
- `note.title` is the resolved title. `note.tags` combines the front matter tags with the body hashtags, plus
  `no-ask` when `exclude`/`glassbox-exclude` is true, and `ai-generated` when that key is true.
  - Dates: a `created`/`date`/`published` value becomes `createdAt`. Without one, set `dateUnknown: true` (AI 03),
    with `createdAt` set to the file's `lastModified` (used for sorting only).
  - `updatedAt` is the file's `lastModified`.
  - Declared authorship from the keys above goes to the engine's authorship map, next to the AI 03 provenance
    records, via `useProvenance`. Only `authorship: owner` makes a document owner-authored. Being in the workspace
    never does.

### D3. Writing a `markdown` document (`src/document/write.ts`)

`serialiseDocument(envelope, nextBody): string` produces, in order:

- the BOM, if there was one;
- the front matter `raw`, byte for byte;
- the bytes between front matter and body, byte for byte;
- `nextBody`, with LF converted back to the file's convention: CRLF when `crlf`, LF when `lf` or `mixed`;
- a final newline only if the original had one. The editor's trailing-newline normalisation is undone here.

Invariant: `serialiseDocument(parse(x), parse(x).body) === x` for every `lf`/`crlf` file. For a `mixed` file the
equality holds as long as the body is unchanged. When the body does change, the whole body is written with LF, and
the save status says "Line endings were normalised to LF in this document."

`fileSystemStore.put` behaves as follows:

- **`markdown` documents:**
  - It writes `serialiseDocument` to the document's own `path` and never renames.
  - It changes nothing but the body. Title, tag and format changes for a `metadataLocked` document are refused
    earlier, at the UI and in `useNotes` (D7).
  - **Write guard:** before writing, it reads the file and compares its `bytesFingerprint` with the one from load.
    A mismatch rejects the write with `DocumentChangedOnDisk`, and the existing save status shows it as a failed
    save ("This file changed outside Glassbox. Your edit wasn't saved."). It never merges or overwrites. Notes 08
    owns the resolution UI.
  - After a successful write, the stored fingerprint is updated.
- **`glassbox` documents:** unchanged.
- **New notes created in the app:** still `glassbox`. The file model for new notes changes in Notes 05, not here.

Opening, reading, scrolling or focusing a document never calls `put`. `useNotes` already skips no-op saves; add a test
that opening and closing a `markdown` document writes nothing.

### D4. Document registry (`src/document/registry.ts`)

- **Storage:** `.glassbox/documents.json`, with the shape `{ schema: 1, documents: { [path]: { id, firstSeen } },
[unknown]: unknown }`. Unknown keys are kept on rewrite.
- **Ids:**
  - A document with a declared `id` uses it, and the registry stores nothing for it.
  - A document without one gets its id from the registry. On first sight that is `createId()`, recorded against
    its path.
  - Discovery writes the registry only when there are new paths. Writing this sidecar is the only write that
    discovery may make.
- **Path matching:** paths are matched case-sensitively, exactly as the directory lists them.
- **Renames:** a file renamed outside the app gets a new id. Notes 08 owns rename continuity; record this as a known
  limitation.
- **Duplicate ids within a workspace:**
  - **Which file keeps the id:** files sharing an id are ordered by their declared `updatedAt` (newest first), then
    by path. The first keeps the id. This keeps today's choice when a legacy rename crashed and left two files.
  - **The other files:** each gets a registry id, and its `idOrigin` is `"registry"`.
  - **Diagnostic:** "Duplicate id <id>, also used by <path>. Both files are shown; edit one file's id to resolve."
  - Nothing is merged or hidden. Equal ids in different workspaces are fine, because the registry belongs to its
    workspace.
- **Write failures:** if the registry write fails, the session uses in-memory ids and shows one notice: "Document ids
  couldn't be saved. They may change next time." Documents still load.
- **Browser-only workspaces:** these have no files and therefore no registry. Their notes are legacy JSON records and
  stay as they are.

### D5. Rendering (`src/document/render/`, lazy chunk)

New dependencies, pinned exactly in `package.json`. They are the only new ones, and they are parsers only:
`mdast-util-from-markdown@2.1.0`, `micromark-extension-gfm@3.0.0` and `mdast-util-gfm@3.1.0`. The parser and
`MarkdownView.tsx` are loaded with `React.lazy`.

- **AST to React:**
  - `renderMdast(tree, policy)` returns React elements. There is no `dangerouslySetInnerHTML` anywhere.
  - Raw `html` nodes, both block and inline, render as literal text in `<code class="md-literal-html">`.
  - The GFM nodes supported are tables, task lists, strikethrough and autolinks. Footnotes and other extensions are
    turned off.
  - Task list items render as `<input type="checkbox" disabled>` with the checked state.
  - Definitions and references resolve normally.
  - Any node type the renderer doesn't know renders as its source text, sliced from the original by its position.
    Nothing is deleted.
- **Soft line breaks render as `<br>`.** CommonMark allows this, and it keeps today's line-preserving look for prose
  with single newlines.
- **Typography:**
  - A thematic break (`---`, `***`, `* * *`) renders as the existing section-break element, with its numbering.
  - The drop cap applies to the first paragraph when `dropCapDepth` says so.
  - The leading image keeps its `NoteImage` treatment.
  - Search hits are highlighted with `Highlight` inside text nodes.
- **Where rendered Markdown applies:** only on read-only surfaces, for `prose` notes: `NoteArticle` (the feed) and
  the reading surfaces of the collection and book pages (find them with `grep ReadingView`). Two things keep the
  literal `ReadingView` exactly as it is today:
  - **The editor:** its textarea mirror needs offsets.
  - **Notes with `format: "verse"`:** criterion 7 requires their indentation and lines to be preserved.
  - Until the lazy chunk arrives, the literal view shows, so there is never an empty article.
- **"Show source" and "Show reading":** a toggle button in the article colophon area shows the complete decoded
  original, front matter included, in a read-only `<pre>`. Its label switches between the two names and it carries
  `aria-pressed`. This is how malformed metadata "remains visible in source".
- **Link policy (`src/document/linkPolicy.ts`, on the boot path):**
  - `http:`, `https:` and `mailto:` are allowed. External links open with
    `target="_blank" rel="noopener noreferrer"`.
  - Any other scheme, including `javascript:`, `data:`, `file:` and `vbscript:`, renders as plain text with the
    title "Link not opened: unsupported address".
  - Relative targets are percent-decoded repeatedly, up to 3 times, and then refused if they contain any of:
    - `..`
    - a leading `/`
    - `\`
    - a drive letter
    - a NUL character
    - a `%2e%2e`-style residue
  - **An allowed relative `.md` target that matches a loaded document's path** becomes an in-app link to that note.
  - **Any other allowed relative target** renders as text, titled "Linked file isn't available here yet". Notes 08
    owns assets beyond images.
- **Images:**
  - Relative images go through `readAsset`, which already refuses traversal; reuse `NoteImage`.
  - Remote `http(s)` images never load on their own. They render as a placeholder showing the alt text, the host, and
    a "Load image" button; the image loads only when that button is pressed, and only for that session.
  - Images with any other scheme render as alt text.
- **A per-document size guard** (D6) applies before any parse.

### D6. File-level diagnostics and limits

`fileSystemStore.list()` keeps going after a file fails. The results are reported as
`lastDiagnostics(): FileDiagnostic[]`, a new optional `NotesStore` method:

```ts
interface FileDiagnostic {
  path: string;
  code: "not-utf8" | "too-large" | "unreadable";
  message: string;
  byteOffset?: number;
}
```

The messages are:

- **Not UTF-8:** "This file is not supported UTF-8 Markdown", with "byte <n>" in the details.
- **Over 5 MiB (5,242,880 bytes):** "File exceeds the current editor limit". This is checked from `File.size`, before
  the file is read.
- **Unreadable:** "This file could not be read".

These files are never loaded, never written and never listed as notes.

The extension test stays case-insensitive `.md`. `.markdown` is not promised: such files are ignored, and counted in
the panel as "Other files ignored: n".

### D7. UI

- **Rail footer:** when there are file diagnostics or document diagnostics, show the line "Some files need attention
  (n)" as a button. It opens `DocumentProblems` (a dialog in the same modal pattern as `SettingsModal`).
  - **The dialog:** a list grouped by file, giving path, problem, location and an "Open" link for documents that
    loaded.
  - **Keyboard:** the list can be navigated with the keyboard.
  - **Announcement:** when the count changes after a load, the existing polite live region says "n files need
    attention".
- **Document colophon** (`NoteColophon`):
  - "Title from first heading" or "Title from file name" when the title isn't from front matter, followed by the
    file name.
  - For a document with metadata diagnostics, the notice "Metadata could not be read. Source was kept unchanged.",
    with a "Show source" button.
  - For a duplicate id, the duplicate diagnostic.
- **Editor:** for a `markdown` document, the title input is read-only and shows the resolved title. Its description
  reads "Title from first heading — edit the heading in the text." (or the matching source). The verse/prose toggle
  and any tag or metadata editing are disabled, with the `metadataLocked` reason as their accessible description.
  `useNotes.updateNote` refuses title, tag and format changes to a locked document. Tags still follow body hashtags
  in memory, but are never written to front matter.
- **Discovery** (`workspace/discover.ts`): use the envelope. A plain `.md` file is a document, not corrupt. Only D6
  failures are corrupt, and they carry D6's messages.

### D8. Downstream consumers

`chunkNote` and the engine keep reading `note.body`: the source Markdown body, without front matter. Rendered or
sanitised text is never handed to the engine. Exclusion tags, `dateUnknown` and authorship come from D2.

## Validation

- **Golden byte-equality tests** (`src/document/*.test.ts`), each one parsed and then serialised with the body
  unchanged, which must give back identical bytes:
  - BOM and CRLF with an H1 and custom YAML (the spec's `drafts/river.md`);
  - a single paragraph with no front matter;
  - no trailing newline;
  - several blank lines;
  - comments, unknown keys and dates in the YAML;
  - legacy Glassbox files.
- **Body edits:** only the body bytes change.
- **Title precedence:** every case in criterion 3, including `title: ""`, `title: null`, `title: 3`, two H1s,
  `# heading` inside a fence, a setext H1, and none at all.
- **Registry:**
  - stable ids across reloads;
  - only new paths are written;
  - duplicates are flagged, both files are shown and nothing is merged;
  - equal ids work across two workspaces;
  - a failed registry write gives in-memory ids and the notice.
- **YAML:** duplicate keys, anchors, tags, nested maps, block scalars and the size bounds, each giving a diagnostic.
  No metadata is written for these.
- **Files:** a file over 5 MiB is not read. An invalid UTF-8 file reports its byte offset. One bad file doesn't stop
  the others loading.
- **Write guard:** a file changed on disk rejects the save and leaves it unwritten.
- **Renderer:**
  - The CommonMark sample set (headings, lists, code, blockquotes, emphasis, links, autolinks, tables, task lists,
    strikethrough) renders as expected.
  - Raw HTML stays literal: test `<script>`, `<img onerror>`, `<iframe>` and `<a href="javascript:">`.
  - The link policy table, with encoded traversal: `..%2f`, `%252e%252e`, `/etc/passwd`, `C:\`, `file:`.
  - Remote images make no request until clicked. Spy on `Image`/`fetch`, and assert that no `<img src="http...">`
    exists before the click.
- **Verse:** a verse note still renders the literal view.
- **Accessibility:** Storybook stories for `MarkdownView` (sample, hostile and table) and `DocumentProblems`, with axe
  as errors.
- **e2e** `e2e/documents.spec.ts`: seed a folder workspace through the existing memory-FS hooks or fixtures used by
  the other e2e specs (reuse their approach). Open a plain document, check the title, check the rendered list and
  table, close it, and assert that the file bytes are unchanged.
- **Benches:**
  - `npm run bench:bundle`: initial-route growth of at most 3 KB gzip. The renderer and the dependencies sit in a lazy
    chunk.
  - `npm run eval:retrieval` is unchanged.
  - Visual snapshots: report every changed baseline. The orchestrator regenerates them.

## Non-negotiables

- Viewing never writes. A `markdown` document's file name, BOM, newline style, final newline and front matter bytes
  are never changed by Glassbox in this milestone.
- No `dangerouslySetInnerHTML`, no automatic remote image loads, and no access outside the granted root.
- No document is hidden because another document failed.
- No `any`. Erasable TypeScript only.

## Build notes

Built on `feat/notes-04-ordinary-markdown`. These notes record where the build differs from the contract, the choices it had to make, and what was measured.

### Deviations, with reasons

1. **The folder store and the envelope/registry are lazy, not on the boot path (D1).**
   - With D1 taken literally, the initial route grew by 8.3 KB gzip, well over the 3 KB budget.
   - `fileSystemStore` is now reached through `src/storage/lazyFileSystemStore.ts`. This is a proxy `NotesStore`, following the `src/provenance/lazy.ts` precedent: `kind`, `label` and `isAvailable` are synchronous, every async method imports the real store first, and the report getters return empty defaults until it has loaded.
   - `isFolderStoreSupported` and `NOTES_DIR` moved to `src/storage/folderSupport.ts`, and `fileSystemStore` re-exports them.
   - `workspace/discover.ts` imports `envelope` and `registry` inside its async function.
   - Still eager: `linkPolicy`, `messages`, `problems`, `links`, `write.ts` (for `DocumentChangedOnDisk` in `useNotes`) and `DocumentBody`.
   - Behaviour is unchanged. A folder workspace was already asynchronous to open.
2. **The remote-image placeholder is lazy (D5).**
   - `NoteImage` loads `RemoteNoteImage`, which holds `classifyImage` and `RemoteImage`, inside `Suspense fallback={null}`.
   - A remote leading image appears one small chunk later than a relative one.
   - Relative images still go straight through `readAsset`.
3. **The announcement has its own live region (D7).**
   - The contract assumed there was already a polite live region for "n files need attention". The rail had none that fit.
   - A visually hidden `aria-live="polite"` region was added to the rail footer.
4. **Envelope additions beyond the D1 shape.**
   - **Additions:** `gap` (the bytes between front matter and body), `rawBody`, `text` (the full decoded original, used by Show source), `meta`, `newline` and `declaredAuthorship`.
   - **The store's `LoadReport`:** `fileSystemStore` also exposes `lastLoadReport()`, holding the ignored count and the registry notice. `useNotes` passes it on as `loadReport`. Both feed the problems panel.
5. **The fingerprint is FNV-1a over the raw bytes.** It is sync, cheap and needs no latin1 string. `revision` still uses `src/provenance/evidence.ts`.
6. **Discovery (Notes 01) uses a read-only registry.**
   - So that discovery writes nothing outside `.glassbox/documents.json`, it assigns ids per inventory and does not persist them.
   - It still reads oversize files, because it backs them up.
   - It keeps its existing "unreadable" wording, using D6's messages for UTF-8 failures.
7. **Footnotes are disabled and stay literal text**, as D5 says ("other extensions turned off"). The sample-set test asserts this.
8. **`isBlockProblem` narrows the metadata lock message.**
   - Only `front-matter-*` diagnostics give "Metadata could not be read. Source was kept unchanged."
   - Duplicate-id, title-not-text, date-unreadable and authorship-invalid show as individual colophon notices.
   - The contract groups these as "metadata diagnostics", but the blanket message would be false for a readable block.

### Decisions the contract left open

- **BOM files:** a file with a BOM is never `glassbox`, even when strict `parseNote` would accept it. Writing it through `serialiseNote` would drop the BOM.
- **Source dates:** keys are tried in the order `createdAt`, `published`, `date`, `created`. A bare `YYYY-MM-DD` maps to local noon, so it doesn't shift a day across time zones. A document with no readable date falls back to file `lastModified`, marked `dateUnknown`.
- **Which file keeps a duplicate id:**
  - Files are ordered by newest declared `updatedAt`, then by path.
  - A losing file's `idOrigin` is `"source"` if its id still matches its declared one, otherwise `"registry"`.
  - If the loser is a legacy glassbox file and gets edited, its registry id is written into it.
- **Declared authorship:** `metaRevision` is `0` for front-matter authorship. An import provenance record still overrides front matter.
- **Invalid UTF-8 offset:** the reported byte is the start of the ill-formed sequence.
- **Show source / Show reading:** the toggle appears only for `markdown` documents and for legacy files that carry a title label or diagnostics.
- **Remote images:**
  - The gate applies everywhere `NoteImage` is used, including the feed and book stage.
  - After "Load image" is pressed, focus moves to the loaded image.
- **BookStage:** soft breaks render as spaces (page layout), and no `readAsset` is passed there.
- **The problems dialog:**
  - "Open" is a button that calls `onSelect`, because documents are routed in-app rather than linked.
  - The registry notice also appears in the rail footer.
  - The attention button renders only when the count is above zero.
- **Registry notice wording:** "Document ids couldn't be saved. They may change next time."

### Measured

- **Initial-route bundle:**
  - 163,670 → 166,519 B gzip, **+2,849 B**, within the 3 KB budget (js 148,201 → 150,759; css 15,469 → 15,760).
  - `bench:bundle` exits 1 on any growth unless `--update` is passed. Per instructions, it was not updated.
- **Lazy chunks (gzip):**
  - MarkdownView (parser and renderer): 25.24 KB js, 0.74 KB css
  - envelope: 3.10 KB
  - fileSystemStore: 1.99 KB
  - frontmatter: 1.24 KB
  - DocumentProblems: 1.20 KB js, 0.42 KB css
  - RemoteImage: 0.97 KB js, 0.41 KB css
  - registry: 0.73 KB
  - RemoteNoteImage: 0.24 KB
  - ImportDialog shrank from 11.03 to 10.40 KB because `frontmatter` is now shared.
- **Vitest:**
  - The last full parallel run covered 144 files and 2,043 tests.
  - Under load average around 30, 12 files failed with timeouts: App.*, AdoptionReview, BookStage, ChatPanel.scope, ImportDialog and bench/retrieval/cli.
  - All 12 passed when rerun serially (238 tests), so they are load flakes, not regressions.
  - The `useNotes.noop` file, extended with the D3 open/close test after that run, passes 6/6.
- **Unit tests in `src/document/`:** envelope 25 (41 cases with the tables), registry 14, linkPolicy 27, frontmatter 8, MarkdownView 20.
- **Typecheck:** clean.
- **oxlint:** 21 warnings, unchanged.
- **Prettier:** clean.
- **Storybook tests:** 45/45 on rerun. The first run, made while e2e ran alongside it, hit 6 × 15 s timeouts.
- **Playwright (darwin):**
  - 69 passed with `--workers=3`, including the new `e2e/documents.spec.ts`.
  - Port 5199 was held by another project, so the run used a temporary config on 5211, since deleted.
  - Seven cold-start 30 s timeouts in an earlier run all passed on rerun.
  - No visual snapshots changed.
- **`eval:retrieval`:**
  - Identical to comparator `503b0c8`: Recall@5 0.738, MRR 0.682, false-answer 0.423, false-refusal 0.452, ambiguous 0.583, citations 1.000.
  - The gate reports "Not evaluated (supported-cases-retained)".

### Known limitations

- A file renamed outside Glassbox gets a new id. Rename continuity is Notes 08's.
- There is no metadata editing for `markdown` documents in this milestone. Tags follow body hashtags in memory only.
- `.markdown` files are ignored and counted, not opened.
- A symlink that escapes the root can't be detected through the File System Access API. `readAsset` and the link policy refuse traversal syntax only.
- The 5 MiB guardrail is the contract's limit, not a measured editor capability.
- A remote image that has been loaded stays loaded only for that session.

### QA traceability (spec acceptance criteria → tests)

1. **Bytes untouched by opening:**
   - `envelope.test.ts` "golden bytes: parse then serialise with the body unchanged"
   - `registry.test.ts` "opening a document writes nothing but the registry"
   - `useNotes.noop.test.ts` "writes nothing for an open and close, a title change or a format change"
   - `e2e/documents.spec.ts` (bytes compared after reload)
2. **Body edit round trip:**
   - `envelope.test.ts` "body edits change only the body bytes"
   - `registry.test.ts` "writes a body edit to the same file…", "refuses to save over a file that changed on disk", "saves again after a save…"
   - `fileSystemStore.test.ts` "opens a plain Markdown file beside the Glassbox notes"
3. **Title precedence:**
   - `envelope.test.ts` "title precedence (criterion 3)"
   - `NoteEditor.document.test.tsx` (read-only title with its source description)
   - `MarkdownView.test.tsx` "leaves out the H1 the title was taken from, and only that one"
   - `e2e/documents.spec.ts` "Title from first heading"
4. **Stable ids, registry and duplicates:**
   - `registry.test.ts` "document registry (criterion 4)": same id per load, write only on new paths, declared ids, duplicates, two workspaces, write failure
5. **CommonMark/GFM rendering:**
   - `MarkdownView.test.tsx` "the CommonMark and GFM sample set (criterion 5)"
   - the `MarkdownView.stories.tsx` Sample story
   - `e2e/documents.spec.ts` (table, list, strong)
6. **Unreadable YAML stays visible, with metadata locked:**
   - `envelope.test.ts` "YAML that cannot be read safely (criterion 6)"
   - `frontmatter.test.ts`
   - `NoteEditor.document.test.tsx` "Metadata could not be read"
7. **Legacy notes and verse unchanged:**
   - `envelope.test.ts` "reads a strict legacy file as glassbox…" and the legacy golden bytes
   - `MarkdownView.test.tsx` "verse keeps the literal view (criterion 7)"
   - the existing `markdown.test.ts` and the `fileSystemStore.test.ts` legacy cases
   - `NoteEditor.document.test.tsx` (a Glassbox note stays editable)
8. **Raw HTML and unsafe links are inert:**
   - `MarkdownView.test.tsx` "raw HTML stays literal (criterion 8)"
   - `linkPolicy.test.ts` "classifyLink"
   - the `MarkdownView.stories.tsx` HostileSource story
9. **Links, root boundary and remote images:**
   - `linkPolicy.test.ts` (traversal, encoded residue, drive letters, NUL, schemes)
   - `MarkdownView.test.tsx` "remote images (criterion 9)" and "links a relative .md target…"
   - `NoteImage.test.tsx` "does not ask the folder for a web address, and loads it only when asked"
10. **Tags, ai-generated, authorship, exclusion and dates downstream:**
    - `envelope.test.ts` "carries front matter tags, body hashtags, exclusion and ai-generated", "reads declared owner authorship and never assumes it", "uses a source date and marks a dateless document as date unknown"
    - `useProvenance.test.ts` (declared authorship; an import record overrides front matter)
11. **Per-file diagnostics for unreadable and oversize files:**
    - `registry.test.ts` "files that cannot be loaded (criterion 11)"
    - `discover.test.ts` "reports a file that is not UTF-8 as corrupt and keeps its bytes"
    - `plan.test.ts`
    - `NotesRail.documents.test.tsx`
    - `e2e/documents.spec.ts` (torn.md in the problems dialog)
12. **Keyboard and announcements; one failure hides nothing:**
    - `NotesRail.documents.test.tsx` (count, live text, Open, Escape returning focus)
    - the `DocumentProblems.stories.tsx` play tests
    - `registry.test.ts` "keeps loading the other files when one cannot be read"
    - `NoteEditor.document.test.tsx` (locked controls carry their reason)
    - `NoteRowMenu` (locked format item)

### Review fixes

1. **Critical: Import "Update note" could replace a Markdown file.**
   - **The bug:** `noteFor` in `src/import/run.ts` builds the updated note without `source`, so `fileSystemStore.put` took the legacy path. It wrote `<slug>-<id>.md` and then removed the user's `river.md`.
   - **Fix in the import:**
     - `preview.ts` sets `changed.updateLocked` when the existing note is a `markdown` document (or `metadataLocked`). The value is `UPDATE_LOCKED`: "Update isn't available: this note is a Markdown file in your folder, and Glassbox changes it only when you edit its text. Choose Keep current or Skip."
     - `willWrite` never writes such a row, so `planImport` skips it even if a stale choice says Update.
     - The dialog offers only Keep current and Skip. Its fieldset is described by the reason, and the row checkbox is disabled and described by the same text. The "replaces those edits" and tags/format warnings are left out, because they describe an Update that can't happen.
   - **Defence in the store:**
     - `list()` records which ids belong to `markdown` files.
     - `put` with a note that has no `markdown` source but such an id throws `MarkdownDocumentNotReplaceable` (`src/document/write.ts`) before any write or removal. `useNotes.importNotes` reports it as a failed write.
     - The localStorage store has no equivalent hole: it replaces a JSON record by id, and it never renames or deletes files and never holds `markdown` documents.
   - The matching Known limitations item is removed.
   - **Tests:**
     - `run.test.ts` "never updates a note that is an ordinary Markdown file in the folder"
     - `ImportDialog.test.tsx` "offers only Keep current and Skip when the note is a Markdown file in the folder, and says why"
     - `registry.test.ts` "a Markdown file is never replaced by a Glassbox note" (no filesystem mutation at all)
2. **High: registry ids were regenerated on every `list()`.**
   - **The bug:** `openRegistry` ran on every load, so a path that couldn't be saved got a new `createId()` on each window focus. This happened on a write failure, invalid JSON or a read error. Overlapping loads also raced, and the last writer won with a stale snapshot.
   - **Fix:**
     - `fileSystemStore` opens one registry lazily and keeps it for its session. Ids added but not saved stay stable, and only those are retried on the next save.
     - `list()` calls are queued, so two overlapping loads run one after another against the same registry.
     - `save()` re-reads `documents.json` just before writing and merges. Entries already on disk win over in-memory ones for the same path (another window), unknown keys are kept, and a file that is unreadable or invalid JSON is still never overwritten.
     - An empty `documents.json` reads as a fresh registry. Found by the new tests: a failed write can leave an empty file behind, because `getFileHandle({ create: true })` creates it, and that file would otherwise block every retry.
     - `remove()` uses the session registry through a new non-creating `peek(path)`, so it finds ids that were never saved.
     - Discovery still opens its own read-only registry.
   - **Tests in `registry.test.ts` "one registry per store session":**
     - the same ids across loads with an unwritable registry, and with invalid JSON (left untouched);
     - the kept ids are saved once writes succeed;
     - two concurrent `list()` calls return the same ids, which are the ids persisted;
     - entries saved by another window, and unknown keys, are kept.
3. **Measured after the fixes:**
   - **Bundle:** initial route 166,579 B gzip, **+2,909 B** against 163,670, still within 3 KB. The growth is the error class in the eager `write.ts`. `bench:bundle` was not updated.
   - **Typecheck:** clean.
   - **oxlint:** 21 warnings.
   - **Prettier:** clean.
   - **Vitest:** the affected files were run serially (`src/document`, `src/import`, `src/storage`, `src/workspace`, ImportDialog, NotesRail.documents, `useNotes*`, useStorageBackend, App.adoption, App.workspaceScope and App.import): 42 files, 648 tests.
     - One failure: the ImportDialog "writes nothing … when the owner cancels" test, which boots `AppReady`, took 6.4 s against the 5 s limit at load average 41–50.
     - The whole file passes 16/16 with `--testTimeout=30000`, so it's a load flake.
   - **Playwright:** `e2e/documents.spec.ts` and `e2e/import.spec.ts` both pass. They ran on port 5211 through a temporary config, since deleted, because 5199 was held by another project.
4. **CI bench regression: P2 (open a 5,000-word note to editable) p95 went from 63.5 to 80.3 ms on PR #86.**
   - **Cause:** every feed `NoteArticle` rendered its body through `MarkdownView` as soon as the lazy chunk arrived, so all 218 posts were parsed and laid out. Before, each was the 12-node literal view.
     - The bench corpus's hostile `table-1000-rows` note became a real 5,024-node `<table>`.
     - The read page went from 5,086 to 12,074 DOM nodes (feed 2,845 → 9,828).
     - Clicking Edit unmounts that whole feed. In the CPU profiles, `removeChild` went from 7.7 to 24.8 ms per open, with more style and layout work ("(program)") and longer accessibility-tree queries.
   - **Fix:** feed bodies render Markdown only once they're near the viewport. `MarkdownView` takes a `placeholder`, and while one is set it neither parses nor renders. It shows the placeholder (the literal `ReadingView`) and waits on one shared `IntersectionObserver` (rootMargin one viewport above and below) watching the body's container.
     - `DocumentBody` passes the placeholder only when it uses the default literal fallback, which means the feed. Book chapters pass their own fallback and render at once, as before.
     - Without `IntersectionObserver` (jsdom), bodies render at once, so existing tests are unchanged.
     - This is the same literal view the contract already allows while the chunk loads. Nothing about the rendered result changes once a post is in reach.
     - The observer lives in the lazy chunk. Removing `DocumentBody`'s duplicate prop defaults (which `ReadingView` and `MarkdownView` already apply) pays for the wiring.
   - **Measured** (bench smoke tier, 219-note library, run back to back on this machine at load average about 6):

     | Build                    | P2 p50   | P2 p95   |
     | ------------------------ | -------- | -------- |
     | base 69ceb49             | 95.9 ms  | 139.2 ms |
     | before the fix (180c36f) | 115.0 ms | 206.9 ms |
     | after the fix            | 97.1 ms  | 137.8 ms |
     - An earlier back-to-back pair: base 111.6 / 144.0 ms, fixed 111.9 / 151.9 ms.
     - P1-small and P3a show no change.
     - The read page is 5,467 nodes (feed 3,221), and `removeChild` is 8.7 ms against base 7.2 ms.

   - **Bundle:** initial route 166,576 B gzip, 3 B under the recorded 166,579. `node scripts/check-bundle.mjs` passes with no `--update`.
   - **Tests:** `MarkdownView.test.tsx` "the feed parses only what the reader can reach":
     - the placeholder, not Markdown, shows until the body nears the viewport;
     - with no placeholder, Markdown renders at once.
   - **Results:**
     - typecheck clean; oxlint 21 warnings;
     - MarkdownView, BookStage, NoteImage and App.routing tests pass: 4 files, 123 tests;
     - the e2e documents, import, editor, rail and library specs pass (59 tests, no snapshot changes), run on port 5211 through a temporary config, since deleted.
