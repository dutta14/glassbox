import { test, expect, type Page } from "@playwright/test";

/**
 * Contract: specs/roadmap-architecture/editor-03-document-index.md (Validation)
 *
 * The document index is a cache in IndexedDB, derived from the workspace and
 * never written into it. It builds on its own, says where it stands in
 * settings, rebuilds when its database goes missing, and when IndexedDB is
 * unusable the app keeps working with the index in memory.
 */

const PLAIN = "# Field notes\n\n## Trails\n\nSee [the map](map.md).\n";

const seedFolder = async (page: Page) => {
  await page.addInitScript(
    ({ plain }) => {
      localStorage.setItem("glassbox.theme.v1", "light");
      const picker = async () => {
        const opfs = await navigator.storage.getDirectory();
        await opfs
          .removeEntry("index-e2e", { recursive: true })
          .catch(() => undefined);
        const root = await opfs.getDirectoryHandle("index-e2e", {
          create: true,
        });
        const write = async (
          dir: FileSystemDirectoryHandle,
          name: string,
          data: string | Uint8Array<ArrayBuffer>,
        ) => {
          const handle = await dir.getFileHandle(name, { create: true });
          const out = await handle.createWritable();
          await out.write(data);
          await out.close();
        };
        const meta = await root.getDirectoryHandle(".glassbox", {
          create: true,
        });
        await write(
          meta,
          "workspace.json",
          JSON.stringify({
            schema: 1,
            workspaceId: "e2e-index",
            name: "index-e2e",
            createdAt: "2026-01-01T00:00:00.000Z",
          }),
        );
        const notes = await root.getDirectoryHandle("notes", { create: true });
        await write(notes, "plain.md", plain);
        await write(notes, "torn.md", new Uint8Array([0x61, 0x62, 0xff]));
        return root;
      };
      Object.assign(window, { showDirectoryPicker: picker });
    },
    { plain: PLAIN },
  );
};

const listFolder = (page: Page) =>
  page.evaluate(async () => {
    const opfs = await navigator.storage.getDirectory();
    const root = await opfs.getDirectoryHandle("index-e2e");
    const out: Record<string, number[]> = {};
    const walk = async (dir: FileSystemDirectoryHandle, prefix: string) => {
      for await (const [name, handle] of dir.entries()) {
        if (handle.kind === "directory")
          await walk(handle as FileSystemDirectoryHandle, `${prefix}${name}/`);
        else
          out[`${prefix}${name}`] = Array.from(
            new Uint8Array(
              await (
                await (handle as FileSystemFileHandle).getFile()
              ).arrayBuffer(),
            ),
          );
      }
    };
    await walk(root, "");
    return out;
  });

const openIndexSettings = async (page: Page) => {
  const dialog = page.getByRole("dialog");
  if (!(await dialog.isVisible()))
    await page.getByRole("button", { name: "Settings" }).click();
  await expect(
    dialog.getByRole("heading", { name: "Index", exact: true }),
  ).toBeVisible({
    timeout: 20_000,
  });
  return dialog;
};

test("indexes a folder without changing it and lists what it could not read", async ({
  page,
}) => {
  await seedFolder(page);
  await page.goto("/");
  await page.getByRole("button", { name: "Settings" }).click();
  await page.getByRole("button", { name: "Connect folder" }).click();
  await expect(
    page.locator("[data-note-id]").filter({ hasText: "Field notes" }),
  ).toHaveCount(1, { timeout: 20_000 });
  const before = await listFolder(page);

  const dialog = await openIndexSettings(page);
  await expect(dialog.getByText("Index ready").first()).toBeVisible({
    timeout: 20_000,
  });
  await expect(dialog.getByText("1 document, 1 not indexed")).toBeVisible();
  await expect(dialog.getByText("torn.md")).toBeVisible();
  await expect(dialog.getByText("Not UTF-8 text")).toBeVisible();

  const names = await page.evaluate(async () =>
    (await indexedDB.databases()).map((d) => d.name),
  );
  expect(names).toContain("glassbox-index:e2e-index");
  expect(await listFolder(page)).toEqual(before);
});

test("rebuilds the browser workspace's index when its database is gone", async ({
  page,
}) => {
  await page.goto("/");
  let dialog = await openIndexSettings(page);
  await expect(dialog.getByText("Index ready").first()).toBeVisible({
    timeout: 20_000,
  });

  await page.evaluate(async () => {
    const names = (await indexedDB.databases())
      .map((d) => d.name)
      .filter((n): n is string => Boolean(n?.startsWith("glassbox-index:")));
    // Close the live connection first, so the delete is not blocked.
    location.hash = "";
    await Promise.all(
      names.map(
        (n) =>
          new Promise<void>((resolve) => {
            const request = indexedDB.deleteDatabase(n);
            request.onsuccess =
              request.onerror =
              request.onblocked =
                () => resolve();
          }),
      ),
    );
  });
  await page.reload();
  dialog = await openIndexSettings(page);
  await expect(dialog.getByText("Index ready").first()).toBeVisible({
    timeout: 20_000,
  });
  const names = await page.evaluate(async () =>
    (await indexedDB.databases()).map((d) => d.name ?? ""),
  );
  expect(names.some((n) => n.startsWith("glassbox-index:"))).toBe(true);
});

test("keeps working in memory when IndexedDB cannot open the index", async ({
  page,
}) => {
  await page.addInitScript(() => {
    const open = IDBFactory.prototype.open;
    IDBFactory.prototype.open = function (name: string, version?: number) {
      if (name.startsWith("glassbox-index:"))
        throw new DOMException("denied", "SecurityError");
      return open.call(this, name, version);
    };
  });
  await page.goto("/");
  const dialog = await openIndexSettings(page);
  await expect(
    dialog
      .getByText(
        "Index could not be saved. Links work, but suggestions may be slower.",
      )
      .first(),
  ).toBeVisible({ timeout: 20_000 });
  await dialog.getByRole("button", { name: "Close settings" }).click();

  await page.getByRole("button", { name: "New document", exact: true }).click();
  await page.getByRole("textbox", { name: /body/i }).fill("Still saves");
  await page.getByRole("button", { name: "Save" }).click();
  await expect(page.getByRole("status").first()).toHaveText("Saved", {
    timeout: 20_000,
  });
});
