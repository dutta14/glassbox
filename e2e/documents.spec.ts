import { test, expect, type Page } from "@playwright/test";

/**
 * Contract: specs/roadmap-architecture/notes-04-ordinary-markdown.md (Validation)
 *
 * A folder workspace holding a plain Markdown file nobody wrote with Glassbox.
 * The folder is the browser's private file system, handed to the app by a
 * stand-in folder picker, so the real File System Access code reads it. The
 * file opens with its own title and structure, a file that is not UTF-8 is
 * listed as needing attention, and reading changes no byte of either.
 */

const PLAIN =
  "# Field notes\n\nSome **strong** words.\n\n- lantern\n- map\n\n| Trail | Miles |\n| --- | ---: |\n| Ridge | 4.2 |\n";

const seedAndPick = async (page: Page) => {
  await page.addInitScript(
    ({ plain }) => {
      localStorage.setItem("glassbox.theme.v1", "light");
      const picker = async () => {
        const opfs = await navigator.storage.getDirectory();
        await opfs
          .removeEntry("docs-e2e", { recursive: true })
          .catch(() => undefined);
        const root = await opfs.getDirectoryHandle("docs-e2e", {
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
            workspaceId: "e2e-docs",
            name: "docs-e2e",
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

const readBytes = (page: Page, name: string) =>
  page.evaluate(async (file) => {
    const opfs = await navigator.storage.getDirectory();
    const root = await opfs.getDirectoryHandle("docs-e2e");
    const notes = await root.getDirectoryHandle("notes");
    const handle = await notes.getFileHandle(file);
    return Array.from(
      new Uint8Array(await (await handle.getFile()).arrayBuffer()),
    );
  }, name);

test("opens an ordinary Markdown file and leaves it as it was", async ({
  page,
}) => {
  await seedAndPick(page);
  await page.goto("/");
  await page.getByRole("button", { name: "Settings" }).click();
  await page.getByRole("button", { name: "Connect folder" }).click();

  const row = page.locator("[data-note-id]").filter({ hasText: "Field notes" });
  await expect(row).toHaveCount(1, { timeout: 20_000 });
  const before = await readBytes(page, "plain.md");
  expect(before).toEqual(Array.from(Buffer.from(PLAIN, "utf8")));

  await page.getByRole("button", { name: "Field notes", exact: true }).click();
  const main = page.getByRole("main");
  await expect(main.getByText("Title from first heading")).toBeVisible({
    timeout: 20_000,
  });
  await expect(main.getByRole("table")).toBeVisible({ timeout: 20_000 });
  await expect(main.getByRole("cell", { name: "Ridge" })).toBeVisible();
  await expect(
    main.getByRole("listitem").filter({ hasText: "lantern" }),
  ).toBeVisible();
  await expect(main.locator("strong", { hasText: "strong" })).toBeVisible();

  const attention = page.getByRole("button", {
    name: "Some files need attention (1)",
  });
  await expect(attention).toBeVisible();
  await attention.click();
  const dialog = page.getByRole("dialog", {
    name: "Files that need attention",
  });
  await expect(dialog).toBeVisible({ timeout: 20_000 });
  await expect(dialog).toContainText("torn.md");
  await expect(dialog).toContainText(
    "This file is not supported UTF-8 Markdown",
  );
  await page.keyboard.press("Escape");
  await expect(dialog).toHaveCount(0);

  await page.goto("/");
  await expect(
    page.locator("[data-note-id]").filter({ hasText: "Field notes" }),
  ).toHaveCount(1, { timeout: 20_000 });
  expect(await readBytes(page, "plain.md")).toEqual(before);
  expect(await readBytes(page, "torn.md")).toEqual([0x61, 0x62, 0xff]);
});
