import { test, expect, type Page } from "@playwright/test";

/**
 * Contract: specs/roadmap-architecture/ai-03-safe-archive-import.md (Validation)
 *
 * The whole import in a real browser, in a browser-only workspace: pick files,
 * read the preview, import, read the report, find the notes in the rail, and
 * pick the same files again to see that nothing would be written twice.
 */

const file = (name: string, text: string) => ({
  name,
  mimeType: "text/markdown",
  buffer: Buffer.from(text, "utf8"),
});

const essay = file(
  "harbour.md",
  "---\ntitle: The harbour at dusk\ndate: 2019-11-06\n---\nThe boats came in one by one, and the lamps came on after them.\n",
);
const fragment = file(
  "fragment.md",
  "# Stairs\n\nSomething about the light on the stairs.\n",
);
const malformed = file(
  "broken.md",
  "---\ntitle: Half finished\ndraft: |\n---\nA draft with front matter that never closed properly.\n",
);
const repeated = file("harbour-copy.md", essay.buffer.toString("utf8"));

const openImport = async (page: Page) => {
  await page.getByRole("button", { name: "New document options" }).click();
  await page.getByRole("menuitem", { name: "Import Markdown" }).click();
  // The dialog is a lazy chunk, and the dev server transforms it on first
  // request, which under a parallel run can outlast the default wait.
  await expect(page.getByRole("dialog")).toBeVisible({ timeout: 20_000 });
};

const row = (page: Page, name: string) =>
  page.getByRole("row").filter({
    has: page.locator(".import-table__name", { hasText: name }),
  });

test("imports a small archive and recognises it when picked again", async ({
  page,
}) => {
  await page.addInitScript(() => {
    localStorage.setItem("glassbox.theme.v1", "light");
  });
  await page.goto("/");
  await expect(page.getByText("Nothing here yet.").first()).toBeVisible();

  await openImport(page);
  await page
    .getByLabel("Choose files")
    .setInputFiles([essay, fragment, malformed, repeated]);

  await expect(row(page, "harbour.md")).toContainText("Ready");
  await expect(row(page, "harbour.md")).toContainText("Published");
  await expect(row(page, "fragment.md")).toContainText("Ready");
  await expect(row(page, "fragment.md")).toContainText("Unknown");
  await expect(row(page, "broken.md")).toContainText("Needs review");
  await expect(row(page, "harbour-copy.md")).toContainText(
    "Exact duplicate of harbour.md in this selection",
  );
  // Nothing is written while the owner is only looking.
  expect(
    await page.evaluate(() => localStorage.getItem("glassbox.notes.v1")),
  ).toBeNull();

  // Needs review is unselected by default; the owner imports it as shown.
  await row(page, "broken.md").getByRole("checkbox").check();
  await page.getByRole("button", { name: /Import selected \(3\)/ }).click();

  await expect(
    page.getByRole("heading", { name: "Import finished" }),
  ).toBeVisible();
  await expect(page.getByText("Saved 3 · Skipped 1 · Failed 0")).toBeVisible();
  await page.getByRole("button", { name: "Close import" }).click();
  await expect(page.getByRole("dialog")).toHaveCount(0);

  const rail = page.locator("[data-note-id]");
  await expect(rail).toHaveCount(3);
  await expect(rail.filter({ hasText: "The harbour at dusk" })).toHaveCount(1);
  await expect(rail.filter({ hasText: "Stairs" })).toHaveCount(1);
  await expect(rail.filter({ hasText: "Half finished" })).toHaveCount(1);

  await openImport(page);
  await page
    .getByLabel("Choose files")
    .setInputFiles([essay, fragment, malformed]);
  for (const name of ["harbour.md", "fragment.md", "broken.md"])
    await expect(row(page, name)).toContainText("Already imported");
  await expect(
    page.getByRole("button", { name: /Import selected \(0\)/ }),
  ).toBeDisabled();
});
