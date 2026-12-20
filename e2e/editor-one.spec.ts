import { test, expect, type Page } from "@playwright/test";

/* Notes 05 (specs/roadmap-architecture/notes-05-one-editor.md). What jsdom
   cannot show: the browser's own undo stack after a toolbar edit, Preview
   laid out beside the source, and real key handling for Save. */

const TITLE = "Harbour walk";

const seed = (body: string) => {
  const at = new Date("2024-03-01T10:00:00Z").toISOString();
  localStorage.setItem("glassbox.theme.v1", "light");
  localStorage.setItem(
    "glassbox.notes.v1",
    JSON.stringify([
      {
        id: "n1",
        title: "Harbour walk",
        body,
        tags: [],
        createdAt: at,
        updatedAt: at,
      },
    ]),
  );
};

const storedBody = (page: Page) =>
  page.evaluate(
    () =>
      (
        JSON.parse(localStorage.getItem("glassbox.notes.v1") ?? "[]") as {
          body: string;
        }[]
      )[0]?.body,
  );

const storedCount = (page: Page) =>
  page.evaluate(
    () => JSON.parse(localStorage.getItem("glassbox.notes.v1") ?? "[]").length,
  );

const edit = async (page: Page, body: string) => {
  await page.addInitScript(seed, body);
  await page.goto("/");
  await page.getByRole("link", { name: `Edit ${TITLE}` }).click();
  const field = page.getByLabel("Note body");
  // Edit opens on the text; a click starts writing, as it always has.
  await page
    .locator(".editor__bodywrap", { has: field })
    .locator(".editor__read")
    .click();
  await expect(field).toBeFocused();
  return field;
};

test("Bold from the toolbar wraps the selection, and one undo takes it back", async ({
  page,
}) => {
  const field = await edit(page, "plain words");
  await field.evaluate((el: HTMLTextAreaElement) => el.setSelectionRange(0, 5));

  await page
    .getByRole("toolbar", { name: "Formatting" })
    .getByRole("button", { name: "Bold" })
    .click();
  await expect(field).toHaveValue("**plain** words");
  await expect(field).toBeFocused();

  await page.keyboard.press("ControlOrMeta+z");
  await expect(field).toHaveValue("plain words");
});

test("Read, Write and Preview show one buffer, and Preview sits beside the source on a wide screen", async ({
  page,
}) => {
  const field = await edit(page, "Start");
  await field.press("End");
  await field.pressSequentially("\n\n## Tide table");

  await page.getByRole("tab", { name: "Preview" }).click();
  await expect(page.getByRole("tab", { name: "Preview" })).toHaveAttribute(
    "aria-selected",
    "true",
  );
  const heading = page.getByRole("heading", { name: "Tide table" });
  await expect(heading).toBeVisible();
  await expect(field).toBeVisible();
  const source = (await field.boundingBox())!;
  const rendered = (await heading.boundingBox())!;
  expect(rendered.x).toBeGreaterThan(source.x + source.width / 2);

  await page.getByRole("tab", { name: "Read" }).click();
  await expect(field).toBeHidden();

  await page.getByRole("tab", { name: "Write" }).click();
  await expect(field).toBeVisible();
  await expect(field).toHaveValue("Start\n\n## Tide table");
});

test("Save from the keyboard writes the note at once", async ({ page }) => {
  const field = await edit(page, "Start");
  await field.press("End");
  await field.pressSequentially(" and finish");
  await page.keyboard.press("ControlOrMeta+s");
  await expect(page.getByRole("status").first()).toHaveText("Saved");
  expect(await storedBody(page)).toBe("Start and finish");
});

test("leaving a new document with text asks first, and Cancel keeps the text", async ({
  page,
}) => {
  await page.addInitScript(seed, "Short.");
  await page.goto("/");
  await page.getByRole("button", { name: "New document", exact: true }).click();
  const body = page.getByLabel("Note body");
  await body.fill("Do not lose me.");

  await page.getByRole("button", { name: "Done" }).click();
  const ask = page.getByRole("alertdialog", {
    name: "Save this new document?",
  });
  await expect(ask).toBeVisible();
  await expect(ask.getByRole("button", { name: "Cancel" })).toBeFocused();

  await ask.getByRole("button", { name: "Cancel" }).click();
  await expect(ask).toBeHidden();
  await expect(body).toHaveValue("Do not lose me.");
  expect(await storedCount(page)).toBe(1);
});

/* A real folder: the browser's private file system behind a stand-in folder
   picker, so the File System Access code itself reads and writes the bytes. */

const WALK =
  "\uFEFF---\r\n# kept as written\r\ntags: [walks]\r\ntitle: Harbour walk\r\n---\r\nThe path ends at the river.";
const PLAIN = "# Field notes\n\nLantern and map.\n";

const pickFolder = async (page: Page) => {
  await page.addInitScript(
    ({ walk, plain }) => {
      localStorage.setItem("glassbox.theme.v1", "light");
      const picker = async () => {
        const opfs = await navigator.storage.getDirectory();
        await opfs
          .removeEntry("n05-e2e", { recursive: true })
          .catch(() => undefined);
        const root = await opfs.getDirectoryHandle("n05-e2e", {
          create: true,
        });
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
        const meta = await root.getDirectoryHandle(".glassbox", {
          create: true,
        });
        await write(
          meta,
          "workspace.json",
          JSON.stringify({
            schema: 1,
            workspaceId: "e2e-n05",
            name: "n05-e2e",
            createdAt: "2026-01-01T00:00:00.000Z",
          }),
        );
        const notes = await root.getDirectoryHandle("notes", { create: true });
        await write(notes, "walk.md", walk);
        await write(notes, "plain.md", plain);
        return root;
      };
      Object.assign(window, { showDirectoryPicker: picker });
    },
    { walk: WALK, plain: PLAIN },
  );
  await page.goto("/");
  await page.getByRole("button", { name: "Settings" }).click();
  await page.getByRole("button", { name: "Connect folder" }).click();
  await expect(
    page.locator("[data-note-id]").filter({ hasText: "Harbour walk" }),
  ).toHaveCount(1, { timeout: 20_000 });
};

const fileOf = (page: Page, name: string) =>
  page.evaluate(async (file) => {
    const opfs = await navigator.storage.getDirectory();
    const notes = await (
      await opfs.getDirectoryHandle("n05-e2e")
    ).getDirectoryHandle("notes");
    const handle = await notes.getFileHandle(file).catch(() => null);
    if (!handle) return null;
    const blob = await handle.getFile();
    return {
      bytes: Array.from(new Uint8Array(await blob.arrayBuffer())),
      lastModified: blob.lastModified,
    };
  }, name);

const writeOutside = (page: Page, name: string, text: string) =>
  page.evaluate(
    async ({ file, data }) => {
      const opfs = await navigator.storage.getDirectory();
      const notes = await (
        await opfs.getDirectoryHandle("n05-e2e")
      ).getDirectoryHandle("notes");
      const out = await (await notes.getFileHandle(file)).createWritable();
      await out.write(data);
      await out.close();
    },
    { file: name, data: text },
  );

const utf8 = (text: string) => Array.from(Buffer.from(text, "utf8"));

const editFile = async (page: Page, title: string) => {
  await page.getByRole("button", { name: title, exact: true }).click();
  await page.getByRole("link", { name: `Edit ${title}` }).click();
  const field = page.getByLabel("Note body");
  await page
    .locator(".editor__bodywrap", { has: field })
    .locator(".editor__read")
    .click();
  await expect(field).toBeFocused();
  await field.evaluate((el: HTMLTextAreaElement) =>
    el.setSelectionRange(el.value.length, el.value.length),
  );
  return field;
};

test.describe("one editor over a real folder", () => {
  test("a body edit to a BOM, CRLF file with comments and no final newline changes only the body", async ({
    page,
  }) => {
    await pickFolder(page);
    await editFile(page, "Harbour walk");
    await page.keyboard.type(" Then home.");
    await page.keyboard.press("ControlOrMeta+s");
    await expect(page.getByRole("status").first()).toHaveText("Saved");

    expect((await fileOf(page, "walk.md"))?.bytes).toEqual(
      utf8(`${WALK} Then home.`),
    );
  });

  test("Save with nothing changed writes nothing", async ({ page }) => {
    await pickFolder(page);
    const before = await fileOf(page, "plain.md");
    await editFile(page, "Field notes");
    await page.keyboard.press("ControlOrMeta+s");
    await page.waitForTimeout(800);

    expect(await fileOf(page, "plain.md")).toEqual(before);
  });

  test("a file changed on disk is never written over, and says so", async ({
    page,
  }) => {
    await pickFolder(page);
    await editFile(page, "Field notes");
    const outside = "# Field notes\n\nChanged in another app.\n";
    await writeOutside(page, "plain.md", outside);

    await page.keyboard.type(" Mine.");
    await page.keyboard.press("ControlOrMeta+s");

    await expect(
      page.getByText("File changed outside Glassbox", { exact: true }),
    ).toBeVisible();
    await expect(
      page.getByRole("button", { name: "Reload file" }),
    ).toBeVisible();
    await expect(page.getByLabel("Note body")).toHaveValue(
      "# Field notes\n\nLantern and map. Mine.",
    );
    expect((await fileOf(page, "plain.md"))?.bytes).toEqual(utf8(outside));
  });

  test("a new document's first save asks for a name and never overwrites", async ({
    page,
  }) => {
    await pickFolder(page);
    await page
      .getByRole("button", { name: "New document", exact: true })
      .click();
    await page.getByLabel("Note body").fill("# Plain\n\nA second plain file.");
    await page.keyboard.press("ControlOrMeta+s");

    const dialog = page.getByRole("dialog", { name: "Save document" });
    const name = dialog.getByRole("textbox", { name: "File name" });
    await expect(name).toHaveValue("plain.md");
    await dialog.getByRole("button", { name: "Save", exact: true }).click();
    await dialog.getByRole("button", { name: "Use plain-2.md" }).click();
    await expect(dialog).toBeHidden();

    expect((await fileOf(page, "plain.md"))?.bytes).toEqual(utf8(PLAIN));
    expect((await fileOf(page, "plain-2.md"))?.bytes).toEqual(
      utf8("# Plain\n\nA second plain file.\n"),
    );
  });
});
