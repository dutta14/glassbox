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

(Filled in by the build.)
