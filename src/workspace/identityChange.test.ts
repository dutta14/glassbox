import { createMemoryFs, domError, type MemoryFs } from "../test/memoryFs";
import {
  IDENTITY_JOURNAL_PATH,
  makeIndependentCopy,
  resumeIdentityChange,
} from "./identityChange";
import { readManifest } from "./manifest";

const FROM = "ws-field";

const seedCopiedFolder = (): MemoryFs => {
  const fs = createMemoryFs("field-notebook-copy");
  fs.seed(
    ".glassbox/workspace.json",
    `${JSON.stringify(
      {
        schema: 1,
        workspaceId: FROM,
        name: "Field notebook",
        createdAt: "2026-03-01T10:00:00.000Z",
        theme: "moss",
      },
      null,
      2,
    )}\n`,
  );
  fs.seed(".glassbox/documents.json", '{"schema":1,"paths":{"17.md":"17"}}');
  fs.seed(
    ".glassbox/provenance.json",
    `${JSON.stringify({ schema: 1, revision: 4, workspaceId: FROM, entries: [] }, null, 2)}\n`,
  );
  fs.seed("notes/17.md", "# Lichens\n\nGrey-green on the north wall.\n");
  fs.seed("books/b1.json", '{"id":"b1","noteIds":["17"]}');
  fs.seed(
    "chats/c1.json",
    JSON.stringify({ id: "c1", workspaceId: FROM, extra: 1 }, null, 2),
  );
  fs.seed("chats/c2.json", JSON.stringify({ id: "c2" }, null, 2));
  fs.seed(
    "chats/c3.json",
    JSON.stringify({ id: "c3", workspaceId: "ws-elsewhere" }, null, 2),
  );
  return fs;
};

const untouched = (fs: MemoryFs) => {
  const snap = fs.snapshot();
  return {
    "notes/17.md": snap["notes/17.md"],
    "books/b1.json": snap["books/b1.json"],
    ".glassbox/documents.json": snap[".glassbox/documents.json"],
    "chats/c2.json": snap["chats/c2.json"],
    "chats/c3.json": snap["chats/c3.json"],
  };
};

describe("makeIndependentCopy", () => {
  it("restamps only this workspace's conversations and provenance, keeping unknown keys", async () => {
    const fs = seedCopiedFolder();
    const before = untouched(fs);
    const toId = await makeIndependentCopy(fs.root, FROM);

    expect(toId).not.toBe(FROM);
    expect(JSON.parse(fs.read("chats/c1.json") ?? "")).toEqual({
      id: "c1",
      workspaceId: toId,
      extra: 1,
    });
    expect(JSON.parse(fs.read(".glassbox/provenance.json") ?? "")).toEqual({
      schema: 1,
      revision: 4,
      workspaceId: toId,
      entries: [],
    });
    expect(untouched(fs)).toEqual(before);
    expect(fs.exists(IDENTITY_JOURNAL_PATH)).toBe(false);
  });

  it("gives the manifest the new id and records where it was copied from", async () => {
    const fs = seedCopiedFolder();
    const toId = await makeIndependentCopy(fs.root, FROM);
    const manifest = await readManifest(fs.root);
    expect(manifest).toMatchObject({
      kind: "ok",
      manifest: {
        workspaceId: toId,
        copiedFrom: FROM,
        name: "Field notebook",
        createdAt: "2026-03-01T10:00:00.000Z",
        theme: "moss",
      },
    });
    expect(manifest.kind === "ok" && manifest.manifest.copiedAt).toEqual(
      expect.any(String),
    );
  });

  it("keeps the name and tagline byte-for-byte, so the copy shares the identity (Notes 03 D4)", async () => {
    const fs = createMemoryFs("archive-copy");
    const name = "  Small observations \u202e \u{1F327}\u{FE0F}";
    const tagline = 'Walks, "weather" & <b>unfinished</b> thoughts';
    fs.seed(
      ".glassbox/workspace.json",
      `${JSON.stringify({ schema: 1, workspaceId: FROM, name, createdAt: "2026-03-01T10:00:00.000Z", tagline }, null, 2)}\n`,
    );
    await makeIndependentCopy(fs.root, FROM);
    const manifest = await readManifest(fs.root);
    expect(manifest.kind === "ok" && manifest.manifest.name).toBe(name);
    expect(manifest.kind === "ok" && manifest.manifest.tagline).toBe(tagline);
    expect(fs.read(".glassbox/workspace.json")).toContain(
      JSON.stringify(tagline),
    );
  });

  it.each([
    ["the conversations", "chats/c1.json"],
    ["the provenance", ".glassbox/provenance.json"],
    ["the manifest", ".glassbox/workspace.json"],
  ])(
    "finishes with the same new id when it was interrupted while writing %s",
    async (_step, path) => {
      const fs = seedCopiedFolder();
      const before = untouched(fs);
      fs.failWrites({ match: path, error: domError("InvalidStateError", "x") });
      await expect(makeIndependentCopy(fs.root, FROM)).rejects.toThrow();
      const journal = JSON.parse(fs.read(IDENTITY_JOURNAL_PATH) ?? "") as {
        toId: string;
      };

      expect(await resumeIdentityChange(fs.root)).toBe("resumed");
      const manifest = await readManifest(fs.root);
      expect(manifest.kind === "ok" && manifest.manifest.workspaceId).toBe(
        journal.toId,
      );
      expect(JSON.parse(fs.read("chats/c1.json") ?? "").workspaceId).toBe(
        journal.toId,
      );
      expect(untouched(fs)).toEqual(before);
      expect(fs.exists(IDENTITY_JOURNAL_PATH)).toBe(false);
    },
  );

  it("resumes the unfinished copy instead of starting a second one", async () => {
    const fs = seedCopiedFolder();
    fs.failWrites({ match: "workspace.json" });
    await expect(makeIndependentCopy(fs.root, FROM)).rejects.toThrow();
    const journal = JSON.parse(fs.read(IDENTITY_JOURNAL_PATH) ?? "") as {
      toId: string;
    };
    expect(await makeIndependentCopy(fs.root, FROM)).toBe(journal.toId);
  });

  it("reports nothing to resume when no journal exists", async () => {
    const fs = seedCopiedFolder();
    expect(await resumeIdentityChange(fs.root)).toBe("none");
    expect(fs.mutations).toEqual([]);
  });
});
