import { test, expect, type Page } from "@playwright/test";

/**
 * Contract: specs/roadmap-architecture/notes-02-switch-workspaces.md (Validation, E2E)
 *
 * Two folders in the browser's private file system, "Field notebook" and
 * "Reading room", both holding a note in notes/17.md with different text. A
 * stand-in folder picker returns whichever folder window.__glassboxNextPick
 * names, so the real File System Access code, IndexedDB and handle cloning are
 * exercised. Private file system handles always report "granted", so denied
 * and read-only folders are covered by src/App.workspaceSwitch.test.tsx.
 */

const FIELD = {
  dir: "field-notebook",
  name: "Field notebook",
  id: "e2e-field",
};
const READING = {
  dir: "reading-room",
  name: "Reading room",
  id: "e2e-reading",
};
const FIELD_TITLE = "Tide tables";
const READING_TITLE = "Marginalia";

const seedAndPick = async (page: Page) => {
  await page.addInitScript(
    ({ folders }) => {
      localStorage.setItem("glassbox.theme.v1", "light");
      const write = async (
        dir: FileSystemDirectoryHandle,
        name: string,
        data: string,
      ) => {
        const handle = await dir.getFileHandle(name, { create: true });
        const out = await handle.createWritable();
        await out.write(data);
        await out.close();
      };
      // Seeded once per tab, so a reload keeps whatever the app wrote.
      const seeded = (async () => {
        const opfs = await navigator.storage.getDirectory();
        if (sessionStorage.getItem("e2e-workspaces-seeded")) return opfs;
        for (const folder of folders) {
          await opfs
            .removeEntry(folder.dir, { recursive: true })
            .catch(() => undefined);
          const root = await opfs.getDirectoryHandle(folder.dir, {
            create: true,
          });
          const meta = await root.getDirectoryHandle(".glassbox", {
            create: true,
          });
          await write(
            meta,
            "workspace.json",
            JSON.stringify({
              schema: 1,
              workspaceId: folder.id,
              name: folder.name,
              createdAt: "2026-01-01T00:00:00.000Z",
            }),
          );
          const notes = await root.getDirectoryHandle("notes", {
            create: true,
          });
          await write(notes, "17.md", `# ${folder.title}\n\n${folder.body}\n`);
        }
        sessionStorage.setItem("e2e-workspaces-seeded", "1");
        return opfs;
      })();
      const picker = async () => {
        const opfs = await seeded;
        const next = (window as { __glassboxNextPick?: string })
          .__glassboxNextPick;
        if (!next) throw new DOMException("No folder chosen.", "AbortError");
        return opfs.getDirectoryHandle(next);
      };
      Object.assign(window, { showDirectoryPicker: picker });
    },
    {
      folders: [
        { ...FIELD, title: FIELD_TITLE, body: "High water at dawn." },
        { ...READING, title: READING_TITLE, body: "Notes in the margin." },
      ],
    },
  );
};

const nextPick = (page: Page, dir: string) =>
  page.evaluate((name) => {
    (window as { __glassboxNextPick?: string }).__glassboxNextPick = name;
  }, dir);

const workspaceButton = (page: Page) =>
  page.getByRole("button", { name: /^(Workspaces, |Choose a workspace)/ });

const panel = (page: Page) => page.getByRole("dialog", { name: "Workspaces" });

const noteRow = (page: Page, title: string) =>
  page.locator("[data-note-id]").filter({ hasText: title });

const openFolder = async (page: Page, dir: string) => {
  await nextPick(page, dir);
  await workspaceButton(page).click();
  await panel(page).getByRole("button", { name: "Open folder" }).click();
};

test("opens two folders, switches through the masthead without mixing note 17, and keeps both after a reload", async ({
  page,
}) => {
  await seedAndPick(page);
  await page.goto("/");

  await openFolder(page, FIELD.dir);
  await expect(
    page.getByRole("button", { name: `Workspaces, ${FIELD.name} open` }),
  ).toBeVisible({ timeout: 20_000 });
  await expect(noteRow(page, FIELD_TITLE)).toHaveCount(1, { timeout: 20_000 });

  await openFolder(page, READING.dir);
  await expect(
    page.getByRole("button", { name: `Workspaces, ${READING.name} open` }),
  ).toBeVisible({ timeout: 20_000 });
  await expect(noteRow(page, READING_TITLE)).toHaveCount(1, {
    timeout: 20_000,
  });
  await expect(noteRow(page, FIELD_TITLE)).toHaveCount(0);

  await workspaceButton(page).click();
  await panel(page)
    .getByRole("button", { name: `Switch to ${FIELD.name}` })
    .click();
  await expect(
    page.getByRole("button", { name: `Workspaces, ${FIELD.name} open` }),
  ).toBeVisible({ timeout: 20_000 });
  await expect(noteRow(page, FIELD_TITLE)).toHaveCount(1, { timeout: 20_000 });
  await expect(noteRow(page, READING_TITLE)).toHaveCount(0);

  await page.reload();
  await expect(
    page.getByRole("button", { name: `Workspaces, ${FIELD.name} open` }),
  ).toBeVisible({ timeout: 20_000 });
  await workspaceButton(page).click();
  const rows = panel(page).locator(".workspaces__row-name");
  await expect(rows).toHaveText([FIELD.name, READING.name], {
    timeout: 20_000,
  });
  await expect(panel(page).getByText("Current")).toHaveCount(1);
});

test("reuses the existing row when the same folder is picked again", async ({
  page,
}) => {
  await seedAndPick(page);
  await page.goto("/");
  await openFolder(page, FIELD.dir);
  await expect(
    page.getByRole("button", { name: `Workspaces, ${FIELD.name} open` }),
  ).toBeVisible({ timeout: 20_000 });
  await openFolder(page, READING.dir);
  await expect(
    page.getByRole("button", { name: `Workspaces, ${READING.name} open` }),
  ).toBeVisible({ timeout: 20_000 });

  await openFolder(page, FIELD.dir);
  await expect(
    page.getByRole("button", { name: `Workspaces, ${FIELD.name} open` }),
  ).toBeVisible({ timeout: 20_000 });
  await workspaceButton(page).click();
  await expect(panel(page).locator(".workspaces__row-name")).toHaveText(
    [FIELD.name, READING.name],
    { timeout: 20_000 },
  );
});

test("opens the panel from the keyboard, moves between rows with the arrows, and returns focus on Escape", async ({
  page,
}) => {
  await seedAndPick(page);
  await page.goto("/");
  await openFolder(page, FIELD.dir);
  await expect(
    page.getByRole("button", { name: `Workspaces, ${FIELD.name} open` }),
  ).toBeVisible({ timeout: 20_000 });
  await openFolder(page, READING.dir);
  const button = page.getByRole("button", {
    name: `Workspaces, ${READING.name} open`,
  });
  await expect(button).toBeVisible({ timeout: 20_000 });

  await button.focus();
  await page.keyboard.press("Enter");
  await expect(panel(page)).toBeVisible();
  const switchField = panel(page).getByRole("button", {
    name: `Switch to ${FIELD.name}`,
  });
  await switchField.focus();
  await page.keyboard.press("ArrowUp");
  await page.keyboard.press("ArrowDown");
  await expect(switchField).toBeFocused();

  await page.keyboard.press("Escape");
  await expect(panel(page)).toHaveCount(0);
  await expect(button).toBeFocused();
});

/* Contract: specs/roadmap-architecture/notes-03-workspace-identity.md
   (Validation, E2E). Renames by keyboard only and checks the real files. */
const readOpfs = (page: Page, dir: string, path: string[]) =>
  page.evaluate(
    async ({ dir, path }) => {
      let at = await (
        await navigator.storage.getDirectory()
      ).getDirectoryHandle(dir);
      for (const part of path.slice(0, -1)) {
        at = await at.getDirectoryHandle(part);
      }
      const file = await at.getFileHandle(path[path.length - 1]);
      return (await file.getFile()).text();
    },
    { dir, path },
  );

test("renames a folder workspace from Settings by keyboard, and the name and tagline survive a reload", async ({
  page,
}) => {
  await seedAndPick(page);
  await page.goto("/");
  await openFolder(page, FIELD.dir);
  await expect(
    page.getByRole("button", { name: `Workspaces, ${FIELD.name} open` }),
  ).toBeVisible({ timeout: 20_000 });
  await expect(noteRow(page, FIELD_TITLE)).toHaveCount(1, { timeout: 20_000 });
  const noteBefore = await readOpfs(page, FIELD.dir, ["notes", "17.md"]);

  await page.getByRole("button", { name: "Settings" }).focus();
  await page.keyboard.press("Enter");
  const settings = page.getByRole("dialog", { name: "Settings" });
  const name = settings.getByRole("textbox", { name: "Workspace name" });
  await expect(name).toHaveValue(FIELD.name, { timeout: 20_000 });
  await name.focus();
  await page.keyboard.press("ControlOrMeta+a");
  await page.keyboard.type("Small observations");
  await page.keyboard.press("Tab");
  await expect(
    settings.getByRole("textbox", { name: "Tagline (optional)" }),
  ).toBeFocused();
  await page.keyboard.type("Kept on the beach");
  // Enter in the tagline is a line break (O4); Enter in the name saves.
  await page.keyboard.press("Shift+Tab");
  await expect(name).toBeFocused();
  await page.keyboard.press("Enter");
  await expect(settings.getByText("Workspace identity saved.")).toBeVisible({
    timeout: 20_000,
  });
  await page.keyboard.press("Escape");
  await expect(settings).toHaveCount(0);

  const renamed = page.getByRole("button", {
    name: "Workspaces, Small observations open",
  });
  await expect(renamed).toBeVisible();
  await expect(page.getByText("Kept on the beach")).toBeVisible();

  await page.reload();
  await expect(renamed).toBeVisible({ timeout: 20_000 });
  await expect(page.getByText("Kept on the beach")).toBeVisible();

  const manifest = JSON.parse(
    await readOpfs(page, FIELD.dir, [".glassbox", "workspace.json"]),
  );
  expect(manifest).toMatchObject({
    schema: 1,
    workspaceId: FIELD.id,
    name: "Small observations",
    tagline: "Kept on the beach",
    createdAt: "2026-01-01T00:00:00.000Z",
  });
  expect(await readOpfs(page, FIELD.dir, ["notes", "17.md"])).toBe(noteBefore);
});
