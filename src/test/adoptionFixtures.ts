// Contract: specs/roadmap-architecture/notes-01-workspace-adoption.md (Integration, item 6)
import type { AdoptionReviewProps } from "../components/AdoptionReview";
import type {
  ItemRef,
  SourceId,
  SourceInventory,
  UnresolvedRelationship,
} from "../workspace/types";

/* Plain data, shared by the component tests and the stories. It imports no
   browser or storage code, so Storybook can bundle it. */

const item = (
  sourceId: SourceId,
  kind: ItemRef["kind"],
  id: string,
  title: string,
  provenance: string,
): ItemRef => ({
  sourceId,
  kind,
  id,
  title,
  path: provenance,
  checksum: `sum-${id}`,
  bytes: 120,
  provenance,
  annotations: [],
});

export const folderInventory = (): SourceInventory => ({
  sourceId: "folder",
  label: "Selected folder",
  available: true,
  items: [
    item("folder", "note", "f1", "On walking", "notes/on-walking.md"),
    item("folder", "note", "f2", "Footbridge", "notes/footbridge.md"),
  ],
  corrupt: [],
  unresolved: [],
  references: [],
  checksum: "folder-sum",
  rawPayloads: [],
});

export const browserNotesInventory = (
  overrides: Partial<SourceInventory> = {},
): SourceInventory => ({
  sourceId: "browser-notes",
  label: "Browser notes",
  available: true,
  items: [
    item(
      "browser-notes",
      "note",
      "b1",
      "Morning pages",
      "localStorage glassbox.notes.v1[0]",
    ),
    item(
      "browser-notes",
      "note",
      "b2",
      "Reading list",
      "localStorage glassbox.notes.v1[1]",
    ),
  ],
  corrupt: [],
  unresolved: [],
  references: [],
  checksum: "browser-notes-sum",
  rawPayloads: [],
  ...overrides,
});

export const browserCollectionsInventory = (
  unresolved: UnresolvedRelationship[] = [],
): SourceInventory => ({
  sourceId: "browser-collections",
  label: "Browser collections",
  available: true,
  items: [
    {
      ...item(
        "browser-collections",
        "collection",
        "c1",
        "Essays",
        "localStorage glassbox.books.v1[0]",
      ),
      collection: {
        chapterIds: ["b1", "gone"],
        unnumberedIds: [],
        stories: [],
      },
    },
  ],
  corrupt: [],
  unresolved,
  references: [],
  checksum: "browser-collections-sum",
  rawPayloads: [],
});

export const emptyBrowserInventory = (
  sourceId: "browser-collections" | "browser-conversations",
  label: string,
): SourceInventory => ({
  sourceId,
  label,
  available: true,
  items: [],
  corrupt: [],
  unresolved: [],
  references: [],
  checksum: `${sourceId}-empty`,
  rawPayloads: [],
});

export const reviewInventories = (): SourceInventory[] => [
  folderInventory(),
  browserNotesInventory(),
  browserCollectionsInventory(),
  emptyBrowserInventory("browser-conversations", "Browser conversations"),
];

/** Handlers are left to the caller, so each test or story supplies its own. */
export const reviewProps = (
  overrides: Partial<AdoptionReviewProps> = {},
): Omit<
  AdoptionReviewProps,
  | "onDecide"
  | "onResolve"
  | "onChooseBackup"
  | "onConfirm"
  | "onCancel"
  | "onResume"
  | "onDiscard"
  | "onOpenWorkspace"
> => ({
  folderName: "Archive",
  phase: "review",
  mode: "adopt",
  inventories: reviewInventories(),
  conflicts: [],
  decisions: {},
  resolutions: {},
  blocks: [
    {
      code: "undecided-source",
      sourceId: "browser-notes",
      message: "Choose where the browser notes belong.",
    },
    {
      code: "no-backup",
      message: "Choose a backup location before adopting.",
    },
  ],
  backupLocation: null,
  backupError: null,
  progress: null,
  failure: null,
  backupSummary: null,
  accounting: null,
  ...overrides,
});
