/** Every fixed string the assistant can say. If it is not here, it came from a note. */
export const COPY = {
  greeting: "Hi. Ask me something you've written about.",

  /* Every example here has to do what it says. "postgres recently" is in the
     list because a topic and a date now combine; before, the date won and the
     topic was dropped. */
  help:
    'I can find passages in your notes that share your words. Try: "what did I write about postgres", ' +
    '"postgres recently", "what did I write last week", "show me #work notes", or "how many notes do I have". ' +
    "Dates I understand: today, yesterday, this week, last week, this month, last month, recently, a month and year, " +
    "or years: in 2019, between 2019 and 2021, since 2019, before 2020. " +
    "I only quote what you wrote. If nothing matches, I will say so.",

  unknown:
    'I did not understand that. Try rephrasing, or type "help" to see what I can do.',

  /* Reports what the search found, not what the archive holds. A keyword
     search that finds nothing is not proof the reader never wrote about it,
     so this names the scope and offers the two ways to widen it. */
  notFound:
    "No matching passages found in this scope. Try different wording or change the filters.",

  /* "Matching", not "Your answer". A passage that shares the question's words
     can still answer a different question, and calling it the answer would be
     claiming something term overlap cannot establish. */
  matchingPassages: "Matching passages",
  clarificationNeeded: "clarification needed",
  clarifyHeading: "Which meaning did you intend?",
  clarifyBody:
    "These passages share your words. None is presented as an answer to your question.",
  /* Names the date words that work, so the reader can fix the question in one
     go instead of guessing. */
  clarifyDateFuture: (phrase: string) =>
    `That range is in the future, so no note is dated "${phrase}" yet. Try dates up to today, or clear From and To.`,
  clarifyDateInverted:
    "From is after To, so no day is in that range. Swap the two dates, or clear one.",
  clarifyDate: (phrase: string) =>
    `I can't tell which dates "${phrase}" means. Try today, yesterday, this week, last week, this month, recently, or set From and To.`,

  /* The disclosure. Matched terms, provenance and limitations are separate
     because they answer separate questions: why did this appear, where is it
     from, and what can this search not know. */
  whyTheseAppeared: "Why these appeared",
  keywordDisclaimer:
    "Match strength reflects shared terms, not factual correctness.",
  poolLimit: "Keyword pool: top 5 candidates.",
  authorshipLimit:
    "Authorship isn't recorded for these notes; notes tagged ai-generated are excluded.",
  /* AI 03. Declared authorship is recorded, never verified, and a question
     that claims the writing as the asker's own is told so. */
  selfAttributionLimit: (n: number) =>
    `Glassbox doesn't verify who wrote a note. ${n} of these passages ${
      n === 1 ? "has" : "have"
    } no owner-authorship declaration.`,
  /* Saved answers whose note moved on since (AI 03). Never re-targeted. */
  evidenceChanged:
    "This note has changed since this answer. The quoted version isn't kept.",
  evidenceDeleted: "The note this came from was deleted.",
  evidenceExcluded: "This note is now kept out of Ask.",
  openCurrentVersion: "Open current version",
  importMarkdown: "Import Markdown",
  importUnavailable: "Import is unavailable: ",
  importProvenanceError: "the import record couldn't be read.",
  importNotWritable: "this workspace can't be written to.",
  dateUnknown: "Date unknown",
  dateLimit: (interval: string, timeZone: string) =>
    `Dates: ${interval}, by the day each note was created, to the day, in ${timeZone}. Notes without a readable date are left out.`,
  /* Qualitative on purpose. The old labels said "confidence" and showed a
     score out of 1.00, which reads as a calibrated probability. These say
     what was measured: how many of your words, and how distinctive. */
  matchStrong: "Strong term match",
  matchPartial: "Partial term match",
  matchWeak: "Weak term match",
  sharesWords: (n: number, m: number) =>
    `Shares ${n} of ${m} ${m === 1 ? "word" : "words"}`,
  rejectedCoverage: "Too few of your words",
  setAside: "Set aside",

  searchAgain: "Search again",
  searchThisMeaning: "Search this meaning",
  openSource: "Open source",
  helpAction: "Help",
  engineFooter: "Keyword search · no model enabled",

  /* The scope bar above the input. */
  scopeRegion: "Search scope",
  scopeDates: "Dates",
  scopeFrom: "From",
  scopeTo: "To",
  scopeMeaning: (terms: string) => `Meaning: ${terms}`,
  removeScope: (label: string) => `Remove ${label}`,

  count: (n: number) => `You have ${n} notes.`,
  countOne: "You have 1 note.",

  recentEmpty: "You did not write any notes in that period.",
  tagEmpty: (tag: string) => `No notes tagged #${tag}.`,

  untitled: "Untitled",
  /* A chat is titled by its first prompt, so this only appears if that prompt
     was whitespace. Distinct from a note's "Untitled" so the two lists in the
     rail never show an identical unlabelled row. */
  untitledChat: "Untitled question",
  /* "Ask", not "New chat". A chat invites comparison with an assistant that
     writes its own sentences, which is the one thing this cannot do and the
     one comparison it always loses. Asking is what the reader is actually
     here to do, and what comes back is their own writing. The route and the
     stored keys still say chat; only the words on screen changed, because
     renaming those buys nothing and costs a migration. */
  askRow: "Ask",
  /* The list holds past questions, each one titled by the words that opened
     it, so this names what is in it rather than the shape of the exchange. */
  questionsHeading: "Questions",
  /* Names the main region for anyone moving by landmark. Distinct from the
     rail's "Questions", which is the list of past ones: hearing the same
     word for the list and for the thing it opens would hide the move
     between them. */
  chatRegion: "Conversation",
  emptyChatsSidebar: "Ask a question to start one.",

  /* The pane. Ask is no longer a place you navigate to, it is something you
     open while reading, so these name a control and a container rather than a
     destination. */

  /* On the floating button. The button shows only a question mark, so this is
     the whole of its accessible name and has to say what opens. */
  askOpen: "Ask your notes",
  askClose: "Close Ask",
  /* Names the pane itself for anyone moving by landmark. It is a complementary
     region beside the note, not a dialog: the note stays readable and
     interactive alongside it, and calling it a dialog would tell a screen
     reader user the rest of the page had gone away when it had not. */
  askPaneRegion: "Ask",
  /* The drawer of past questions inside the pane. "Questions" alone is the
     rail's old word; this says where it is, because it opens over the
     conversation rather than beside it. */
  askHistoryOpen: "Past questions",
  askHistoryClose: "Back to the conversation",
  askHistoryRegion: "Past questions",
  askNewQuestion: "New question",
  /* The drag handle between the note and the pane. Named as the thing it does
     rather than what it is, since "separator" is already announced by role. */
  askResize: "Resize the Ask pane",

  /* Shown at '/' when there is nothing to open. Ask used to fill this space,
     so the app had something to say to a new reader before they had written
     anything. Now the first move is theirs, and this says what it is. */
  emptyLibraryTitle: "Nothing here yet",
  emptyLibraryBody: "Write your first note and it will appear in the list.",

  /* Distinct from the other two for the same reason they are distinct from
     each other: three lists share the rail, and an unnamed row in one must
     never be mistaken for an unnamed row in another. */
  untitledBook: "Untitled collection",
  emptyBooksSidebar:
    "No collections yet. Add a post to a collection from its ⋯ menu.",
  addToCollection: "Add to collection",
  deleteCollection: "Delete collection",
  /* The link under the collection list, and the label of the field it becomes. */
  newCollectionLabel: "Collection name",
  removeChapterTitle: (chapter: string, collection: string) =>
    `Remove "${chapter}" from "${collection}"?`,
  removeChapterDescription:
    "The post is kept and goes back to your posts. If you add it again later it joins as the last chapter, so you would need to move it back.",
  deleteCollectionDescription:
    "This deletes the collection and its running order. Every post in it stays in your library.",

  emptyNotesSidebar: "Nothing here yet. Start with the first line.",
  /* Posts lists only notes that are in no collection. Saying "Use
     New note to start one." to someone whose 566 notes are all shelved would
     be a lie, so this states the fact instead. */
  emptyNotesAllBooked: "Every note is in a collection.",

  /* One phrasing for the rail row and the landing page, so the same collection is
     never "Empty" in one place and "0 chapters" in another. An empty collection says
     so rather than showing a count, which reads like a counter that failed. */
  chapterCount: (n: number) =>
    n === 0 ? "Empty" : n === 1 ? "1 chapter" : `${n} chapters`,

  /* The collection's own page. An empty collection shows "Empty" under the
     title, from chapterCount, and this beneath it. */
  collectionEmpty: "No chapters yet. Add a post from its ⋯ menu.",
  collectionEnd: (name: string) => `End of ${name}.`,
  removeFromCollection: "Remove from collection",

  /* The two tabs under the action links. */
  railTabsLabel: "Library",
  railTabPosts: "Posts",
  railTabCollections: "Collections",
  /* Under the masthead, only where no workspace backend exists (unit tests,
     the legacy path). An open workspace shows its own tagline, or no line
     at all (notes-03 D10). */
  railTagline: "Notes, mostly unfinished.",
  /* Inline search in the rail. The quoted word is the reader's own, so the
     message names what was searched without naming posts or collections. */
  searchLabel: "Search notes",
  searchClose: "esc",
  searchCloseLabel: "Close search",
  searchPrompt: "Search every post and collection.",
  searchNone: (query: string) => `Nothing matches “${query}”.`,
  searchCount: (n: number) => (n === 1 ? "1 result" : `${n} results`),
  searchResultsLabel: "Search results",
  /* The reading feed in the main pane. */
  feedLabel: "Posts",
  feedSearchLabel: "Matching notes",
  feedEmpty: "Nothing here yet. Start with the first line.",
  feedLoading: "Loading more…",
  feedEnd: "That’s everything.",
  feedNoResults: "Nothing to show.",
  feedSearchPrompt: "Results open here as you type.",
  feedEdit: "Edit",
  editorDone: "Done",
  /* Notes 05 (specs/roadmap-architecture/notes-05-one-editor.md, D16). The
     middle dots are part of the lines. */
  editor: {
    modes: "Editor mode",
    modeRead: "Read",
    modeWrite: "Write",
    modePreview: "Preview",
    readDirty: "Reading the unsaved buffer",
    previewSource: "Markdown source · edited buffer",
    previewRendered: (dirty: boolean) =>
      dirty ? "Reading preview · unsaved buffer" : "Reading preview",
    toolbar: "Formatting",
    bold: "Bold",
    italic: "Italic",
    link: "Link",
    list: "List",
    code: "Code",
    undo: "Undo",
    redo: "Redo",
    toolbarHint: (mac: boolean) =>
      mac ? "Markdown · ⌘S Save" : "Markdown · Ctrl+S Save",
    save: "Save",
    status: {
      unsaved: "Unsaved changes",
      saving: "Saving…",
      saved: "Saved",
      draft: "Draft kept in this browser",
      failed: "Save failed",
    },
    tryAgain: "Try again",
    copyMarkdown: "Copy Markdown",
    keepDraft: "Keep a draft in this browser",
    download: "Download .md",
    copied: "Markdown copied.",
    copyFailed: "Couldn't copy. Select the text and copy it yourself.",
    draftQuota:
      "Couldn't keep a draft in this browser: storage is full. Copy your Markdown or download it before leaving.",
    oneDocument: (name: string) =>
      `One Markdown document · filename stays ${name}`,
    footerKept: (
      metadata: boolean,
      newline: "lf" | "crlf" | "mixed",
      bom: boolean,
    ) =>
      `${metadata ? "Untouched metadata kept · " : ""}${
        newline === "crlf"
          ? "CRLF"
          : newline === "mixed"
            ? "Mixed line endings"
            : "LF"
      } · UTF-8${bom ? " · BOM" : ""}`,
    footerHeading: "Heading edits do not rename the file.",
    renameFile: "Rename file",
    shortcuts: "Keyboard shortcuts",
    newDocument: "New document",
    newDocumentOptions: "New document options",
    newTitlePlaceholder: "Untitled",
    newBodyPlaceholder: "Write in Markdown. Use #tags to group related notes.",
    newBar: "New document · not saved yet",
    renamePartial: "Renamed, but the old file could not be removed.",
    changedOnDisk: "File changed outside Glassbox",
    changedOnDiskBody:
      "This file changed on disk after you opened it. Your text is still here and was not saved over it.",
    reviewVersions: "Review versions",
    reloadFile: "Reload file",
    details: "Document details",
    setTitle: "Set title in metadata",
    metaBlocked: "This metadata needs review before it can be changed here.",
  },
  booksPageTitle: "Collections",
  /* Placeholder and label share their words: a placeholder is not a label, but
     there is no reason for the two to say different things. */
  booksSearch: "Search collections",
  /* Names what was searched, so the reader knows the app heard them and the
     shelf is genuinely empty for that word. */
  booksSearchEmpty: (query: string) => `No collections match "${query}".`,
  newBook: "New collection",
  /* Points at the button on this page rather than teaching the add-a-note
     gesture, which would send the reader past a control in front of them. */
  booksPageEmpty: "No collections yet. Use New collection to start one.",
  emptyNotesChat: "Add a note to ask questions about it.",
  emptyChat: "Ask a question about your notes.",

  /* The pitch, in the reader's own numbers. Any note app can claim to be an
     archive; one that says how many notes it holds and how far back they go
     is making a claim the reader can check against their own memory. The
     span is the part no general-purpose assistant can answer for, because it
     never read your 2010. */
  askTitle: "Ask what you've written",
  archiveLine: (count: number, firstYear: number, lastYear: number) => {
    const notes = count === 1 ? "1 note" : `${count} notes`;
    /* A library written entirely within one year would otherwise read
       "2026 to 2026", which looks like a bug rather than a fact. */
    return firstYear === lastYear
      ? `${notes}, ${firstYear}.`
      : `${notes}, ${firstYear} to ${lastYear}.`;
  },
  /* Stated as a limit, not a boast. It is the reason to trust the answer and
     the reason it will sometimes refuse, and both come from the same fact. */
  archiveContract: "Every passage shown is one you wrote, quoted exactly.",

  storageUnavailable:
    "Your browser is not saving data. Notes and questions will disappear when you close this tab.",

  noteDeleted: "This note was deleted.",

  placeholderTitle: "Title",
  placeholderBody: "Write your note. Use #tags to group related notes.",
  /* Deliberately not the same words as askTitle above it. The heading states
     the promise; the field has to invite a question, and an input echoing the
     heading it sits under reads like a stutter. */
  placeholderChat: "Ask this workspace",
  placeholderChatEmpty: "Add a note first",

  tooltipIntent: "The kind of question I thought you were asking.",
  tooltipTerms:
    "Your question after removing common words and reducing to word stems.",

  /* The two Explore strings Ask shows. The rest of AI 04's copy lives in
     exploreCopy.ts so it loads with the Explore chunk, not with every page. */
  explore: {
    offer: "See these passages across time",
    paneLink: "Explore across time",
  },
} as const;
