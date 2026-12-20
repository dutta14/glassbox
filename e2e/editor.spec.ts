import { test, expect } from "@playwright/test";

/* The note body grows to fit its text so the section scrolls the whole note as
   one document. That arrangement is invisible to jsdom, which has no layout,
   and it is exactly the sort of thing a stray flex rule squashes back down. So
   it is measured in a real browser. */

const LONG = Array.from(
  { length: 60 },
  (_, i) =>
    `Paragraph ${i + 1}. ${"The quick brown fox jumps over it. ".repeat(3)}`,
).join("\n\n");

const VERSE = [
  "Walking the long road home in the falling light,",
  "Wondering why the lamps came on so early,",
  "",
  "I counted every window on the street,",
  "And found the one I used to know by heart,",
].join("\n");

const init = ({
  body,
  theme,
  format,
}: {
  body: string;
  theme: "light" | "dark";
  format?: "prose" | "verse";
}) => {
  const now = new Date("2024-03-01T10:00:00Z").toISOString();
  localStorage.setItem("glassbox.theme.v1", theme);
  localStorage.setItem(
    "glassbox.notes.v1",
    JSON.stringify([
      {
        id: "n2",
        title: "A note with a great deal to say",
        body,
        tags: ["evaluation", "ambiguity"],
        createdAt: new Date("2024-02-02T10:00:00Z").toISOString(),
        updatedAt: now,
        ...(format === undefined ? {} : { format }),
      },
      {
        id: "n1",
        title: "The older note that came before it",
        body: "Short.",
        tags: [],
        createdAt: new Date("2024-02-01T10:00:00Z").toISOString(),
        updatedAt: now,
      },
      {
        id: "n3",
        title: "The newer note that came after it",
        body: "Also short.",
        tags: [],
        createdAt: new Date("2024-02-03T10:00:00Z").toISOString(),
        updatedAt: now,
      },
    ]),
  );
};

const NOTE = "A note with a great deal to say";

/**
 * Installs the fixture, loads the app and opens a note from the rail.
 *
 * The fixture lives in here rather than in each test because forgetting it
 * leaves an empty library, the wanted title never appears, and all you get is
 * a thirty second timeout on a click.
 */
const open = async (
  page: import("@playwright/test").Page,
  {
    body = LONG,
    theme = "light" as "light" | "dark",
    title = NOTE,
    format = undefined as "prose" | "verse" | undefined,
  } = {},
) => {
  await page.addInitScript(init, { body, theme, format });
  await page.goto("/");
  // Targeted by data attribute rather than accessible name: the rail's notes
  // section can start collapsed, and the name would then match nothing.
  await page.locator(`[data-note-id]`, { hasText: title }).first().click();
  // The rail opens a note in the reading feed. Writing starts from its Edit link.
  await page.getByRole("link", { name: `Edit ${title}` }).click();
  await expect(page.getByLabel("Note body")).toBeVisible();
};

test("the body grows to fit its text instead of scrolling inside itself", async ({
  page,
}) => {
  await open(page);

  const body = page.getByLabel("Note body");
  await expect(body).toBeVisible();

  const box = await body.evaluate((el: HTMLTextAreaElement) => ({
    scrollHeight: el.scrollHeight,
    clientHeight: el.clientHeight,
  }));

  // If these diverge the text is cropped and unreachable, since the field no
  // longer offers a scrollbar of its own.
  expect(box.clientHeight).toBeGreaterThanOrEqual(box.scrollHeight - 2);
  // And it really is a long note, so the check above had something to catch.
  expect(box.clientHeight).toBeGreaterThan(2000);
});

test("the section scrolls the whole note, navigation included", async ({
  page,
}) => {
  await open(page);

  const section = page.locator(".editor");
  const metrics = await section.evaluate((el) => ({
    scrollHeight: el.scrollHeight,
    clientHeight: el.clientHeight,
  }));
  expect(metrics.scrollHeight).toBeGreaterThan(metrics.clientHeight + 100);

  const nav = page.locator(".note-nav");
  await expect(nav).not.toBeInViewport();
  await section.evaluate((el) => {
    el.scrollTop = el.scrollHeight;
  });
  await expect(nav).toBeInViewport();
});

/**
 * The field no longer scrolls itself, so keeping the caret in view is now the
 * section's job. Browsers scroll the nearest scrollable ancestor to reveal the
 * caret, and this asserts that the ancestor is in fact the section and that
 * nothing between them traps the scroll.
 */
/**
 * How a reader actually starts writing. The note is rendered as prose so it can
 * carry a drop cap, and the field waits underneath until it is wanted, so the
 * prose is what receives the click. Clicking the field directly does not work
 * and is not something anyone does.
 */
const startWriting = async (page: import("@playwright/test").Page) => {
  await page.locator(".editor__read").click();
  const body = page.getByLabel("Note body");
  await expect(body).toBeFocused();
  return body;
};

test("clicking the prose hands over to the field, ready to type", async ({
  page,
}) => {
  await open(page);

  await expect(page.locator(".editor__read")).toBeVisible();
  await startWriting(page);
  // The prose steps aside rather than sitting over the text being typed.
  await expect(page.locator(".editor__read")).toHaveCount(0);
});

test("the drop cap is withheld from a note too short to carry one", async ({
  page,
}) => {
  await open(page, { title: "The older note that came before it" });

  await expect(page.locator(".editor__read")).not.toHaveAttribute(
    "data-dropcap",
  );
});

test("typing at the end of a long note keeps the caret in view", async ({
  page,
}) => {
  await open(page);

  const body = await startWriting(page);
  // Collapsing a select-all to its right edge lands at the very end on any
  // platform, unlike the Ctrl/Cmd+End pair which differ on macOS.
  await page.keyboard.press("ControlOrMeta+a");
  await page.keyboard.press("ArrowRight");
  await page.keyboard.type("XYZZY");

  await expect(body).toHaveValue(/XYZZY$/);

  const grew = await body.evaluate((el: HTMLTextAreaElement) => ({
    scrollHeight: el.scrollHeight,
    clientHeight: el.clientHeight,
  }));
  expect(grew.clientHeight).toBeGreaterThanOrEqual(grew.scrollHeight - 2);

  // The last line of the note is at least half inside the section's visible
  // window. The field's bottom padding may hang below it, and browsers differ
  // by a few pixels in how far they scroll to reveal the caret.
  const visible = await page.locator(".editor").evaluate((section, sel) => {
    const el = document.querySelector(sel) as HTMLElement;
    const bottom =
      el.getBoundingClientRect().bottom -
      parseFloat(getComputedStyle(el).paddingBottom) -
      parseFloat(getComputedStyle(el).lineHeight) / 2 -
      section.getBoundingClientRect().top;
    return bottom <= section.clientHeight + 4 && bottom > 0;
  }, "textarea.editor__body");
  expect(visible).toBe(true);
});

test("moving to a neighbour starts you at the top of it", async ({ page }) => {
  await open(page);

  const section = page.locator(".editor");
  await section.evaluate((el) => {
    el.scrollTop = el.scrollHeight;
  });
  expect(await section.evaluate((el) => el.scrollTop)).toBeGreaterThan(100);

  await page.locator(".note-nav__link").first().click();

  await expect(page.getByLabel("Note title")).toHaveValue(
    "The older note that came before it",
  );
  expect(await section.evaluate((el) => el.scrollTop)).toBe(0);
});

test("the note reads the way the blog post does", async ({ page }) => {
  await open(page, { body: "A short note.\n\nWith two paragraphs." });
  await page.waitForFunction(() => document.fonts.ready.then(() => true));

  const title = page.getByLabel("Note title");
  const styles = await title.evaluate((el) => {
    const s = getComputedStyle(el);
    return { family: s.fontFamily, size: s.fontSize, weight: s.fontWeight };
  });
  expect(styles.family).toContain("EB Garamond");
  expect(styles.size).toBe("40px");
  expect(styles.weight).toBe("400");

  const bodyStyles = await page.getByLabel("Note body").evaluate((el) => {
    const s = getComputedStyle(el);
    return { family: s.fontFamily, size: s.fontSize, height: s.lineHeight };
  });
  expect(bodyStyles.family).toContain("EB Garamond");
  expect(bodyStyles.size).toBe("19px");
  expect(bodyStyles.height).toBe("33.25px");

  await expect(page.locator(".editor__reading-time")).toHaveText("1 min read");
  // The hash is how you write a tag, not what a tag is.
  await expect(page.locator(".editor__tags")).not.toContainText("#");
});

for (const theme of ["light", "dark"] as const) {
  test(`the note page holds together in ${theme}`, async ({ page }) => {
    await open(page, {
      body: "A short note.\n\nWith two paragraphs to look at.",
      theme,
    });
    await page.waitForFunction(() => document.fonts.ready.then(() => true));
    await expect(page.locator(".note-nav")).toBeVisible();
    await expect(page.locator(".editor")).toHaveScreenshot(
      `editor-${theme}.png`,
    );
  });
}

/* Verse is laid out by measuring the reading view, and a measurement is only
   ever as good as the moment it was taken. jsdom has no layout at all, so none
   of this can be caught anywhere but here. */
test("a poem is centred as a block with its lines left aligned", async ({
  page,
}) => {
  await open(page, { body: VERSE, format: "verse" });
  await page.evaluate(() => document.fonts.ready);

  const read = page.locator(".editor__read");
  const box = (await read.boundingBox())!;

  // The column is exactly as wide as the poem's longest line. Measuring before
  // the serif loads reports the fallback's wider metrics and the poem then sits
  // off centre for the life of the note, which is the bug this pins.
  const widest = await read.evaluate((el) => {
    const range = document.createRange();
    range.selectNodeContents(el);
    return Math.max(...Array.from(range.getClientRects()).map((r) => r.width));
  });
  expect(Math.abs(box.width - widest)).toBeLessThan(1.5);

  // The block is NOT centred on its bounding box. Centring the widest line on
  // the page leaves every shorter line stopping short of that right edge, the
  // weight of the text collects on the left, and the poem reads as though it
  // has slipped sideways from the title. It is the average line that is
  // centred instead. See verseOpticalShift.
  const title = (await page.getByLabel("Note title").boundingBox())!;
  const titleCentre = title.x + title.width / 2;
  expect(Math.abs(box.x + box.width / 2 - titleCentre)).toBeGreaterThan(4);
});

test("a ragged poem is centred on its average line, not its longest", async ({
  page,
}) => {
  // Ragged enough that bounding-box centring visibly fails, but not so ragged
  // that the correction runs out of column to move into. The clamped case is
  // covered separately below.
  const ragged = [
    "A line of a rather more moderate length here,",
    "Short line here,",
    "Another short one,",
    "And a third,",
  ].join("\n");
  await open(page, { body: ragged, format: "verse" });
  await page.evaluate(() => document.fonts.ready);

  const read = page.locator(".editor__read");
  const lines = await read.evaluate((el) => {
    const node = el.firstChild!;
    const text = node.textContent ?? "";
    const widths: number[] = [];
    let at = 0;
    for (const line of text.split("\n")) {
      if (line.trim() !== "") {
        const r = document.createRange();
        r.setStart(node, at);
        r.setEnd(node, at + line.length);
        for (const rect of r.getClientRects()) widths.push(rect.width);
      }
      at += line.length + 1;
    }
    return widths;
  });
  const mean = lines.reduce((a, b) => a + b, 0) / lines.length;

  const box = (await read.boundingBox())!;
  const title = (await page.getByLabel("Note title").boundingBox())!;
  const opticalCentre = box.x + mean / 2;

  expect(Math.abs(opticalCentre - (title.x + title.width / 2))).toBeLessThan(2);
});

/* The correction is capped so that the longest line can never be pushed out of
   the column. A poem ragged enough to want more than there is room for gets
   what is available and no more, which leaves it short of optically centred.
   That is the right trade: text leaving the page is a worse fault than text
   sitting a little left. */
test("the nudge never pushes the longest line out of the column", async ({
  page,
}) => {
  const veryRagged = [
    "A line that runs on considerably longer than all of the others below it,",
    "Short line here,",
    "Another short one,",
    "And a third,",
  ].join("\n");
  await open(page, { body: veryRagged, format: "verse" });
  await page.evaluate(() => document.fonts.ready);

  const read = (await page.locator(".editor__read").boundingBox())!;
  const column = (await page.locator(".editor__inner").boundingBox())!;

  expect(read.x).toBeGreaterThanOrEqual(column.x - 1);
  expect(read.x + read.width).toBeLessThanOrEqual(column.x + column.width + 1);
});

/* The correction is proportional to how ragged the poem is, so a block of
   even lines needs none and must not be pushed off the axis it already sits
   on. */
test("a poem with even line lengths is left where it is", async ({ page }) => {
  const even = [
    "Even lines of a kind,",
    "Even lines of a kind,",
    "Even lines of a kind,",
  ].join("\n");
  await open(page, { body: even, format: "verse" });
  await page.evaluate(() => document.fonts.ready);

  const box = (await page.locator(".editor__read").boundingBox())!;
  const title = (await page.getByLabel("Note title").boundingBox())!;

  expect(
    Math.abs(box.x + box.width / 2 - (title.x + title.width / 2)),
  ).toBeLessThan(2);
});

test("a poem does not shift when it is clicked to start writing", async ({
  page,
}) => {
  await open(page, { body: VERSE, format: "verse" });
  await page.evaluate(() => document.fonts.ready);

  const before = (await page.locator(".editor__read").boundingBox())!;
  await page.locator(".editor__read").click();
  await expect(page.getByLabel("Note body")).toBeFocused();
  const after = (await page.getByLabel("Note body").boundingBox())!;

  expect(Math.abs(after.x - before.x)).toBeLessThan(1.5);
  expect(Math.abs(after.width - before.width)).toBeLessThan(1.5);
});

test("a poem keeps the same line breaks when it is clicked to start writing", async ({
  page,
}) => {
  await open(page, { body: VERSE, format: "verse" });
  await page.evaluate(() => document.fonts.ready);

  // The min-height floor is lifted on both views so content height is compared.
  const readHeight = await page.locator(".editor__read").evaluate((el) => {
    el.style.minHeight = "0";
    return el.getBoundingClientRect().height;
  });
  await page.locator(".editor__read").click();
  await expect(page.getByLabel("Note body")).toBeFocused();

  // The field is sized to the reading view's width, so any padding of its own
  // wraps the longest line and the whole poem reflows.
  const fieldHeight = await page.getByLabel("Note body").evaluate((el) => {
    el.style.minHeight = "0";
    el.style.height = "auto";
    return el.scrollHeight;
  });

  expect(Math.abs(fieldHeight - readHeight)).toBeLessThan(1.5);
});

test("a poem line longer than the column stays inside it", async ({ page }) => {
  const long = `${"A line far longer than the column can hold ".repeat(4)}\nShort one.`;
  await open(page, { body: long, format: "verse" });
  await page.evaluate(() => document.fonts.ready);

  const read = (await page.locator(".editor__read").boundingBox())!;
  const wrap = (await page.locator(".editor__bodywrap").boundingBox())!;

  expect(read.width).toBeLessThanOrEqual(wrap.width + 1);
});

test("a verse line typed longer than the poem widens the field instead of wrapping", async ({
  page,
}) => {
  await open(page, { body: "The mind wanders\nand stops", format: "verse" });
  await page.evaluate(() => document.fonts.ready);

  const body = await startWriting(page);
  const before = (await body.boundingBox())!.width;
  await page.keyboard.press("ControlOrMeta+a");
  await page.keyboard.press("ArrowLeft");
  await page.keyboard.press("End");
  await page.keyboard.type(" around all the places I once knew");

  const after = (await body.boundingBox())!.width;
  expect(after).toBeGreaterThan(before + 100);

  // Two lines of text. A wrapped first line would make three.
  const lines = await body.evaluate((el: HTMLTextAreaElement) => {
    const style = getComputedStyle(el);
    el.style.minHeight = "0";
    el.style.height = "auto";
    const padding =
      parseFloat(style.paddingTop) + parseFloat(style.paddingBottom);
    return (el.scrollHeight - padding) / parseFloat(style.lineHeight);
  });
  expect(Math.round(lines)).toBe(2);
});

test("the poem's left edge stays put while writing a new line and a longer one", async ({
  page,
}) => {
  await open(page, {
    body: "A line of a rather more moderate length here,\nShort line,",
    format: "verse",
  });
  await page.evaluate(() => document.fonts.ready);

  const body = await startWriting(page);
  const left = async () => (await body.boundingBox())!.x;
  const start = await left();

  await page.keyboard.press("ControlOrMeta+a");
  await page.keyboard.press("ArrowRight");
  await page.keyboard.press("Enter");
  // A short fresh line drags the mean down, then a long one pushes the widest
  // line out. Neither may move the block.
  for (const chunk of [
    "The",
    " mind wanders",
    " around all the places I knew",
  ]) {
    await page.keyboard.type(chunk);
    expect(Math.abs((await left()) - start)).toBeLessThan(1.5);
  }

  // And it settles back to the centre once writing stops.
  await page.getByLabel("Note title").focus();
  const read = (await page.locator(".editor__read").boundingBox())!;
  expect(Math.abs(read.x - start)).toBeGreaterThan(1.5);
});

test("a poem is never given a chapter drop cap", async ({ page }) => {
  await open(page, { body: VERSE, format: "verse" });

  await expect(page.locator(".editor__read")).not.toHaveAttribute(
    "data-dropcap",
  );
});

const SECTIONED = [
  "[1]",
  "",
  "The first part of the story.",
  "",
  "---",
  "[2]",
  "",
  "The second part of the story.",
].join("\n");

test("section markers are drawn as breaks in the reading view", async ({
  page,
}) => {
  await open(page, { body: SECTIONED });

  await expect(page.locator(".editor__break")).toHaveCount(2);
  await expect(page.locator(".editor__break-number")).toHaveText(["1", "2"]);
  await expect(page.locator(".editor__read")).not.toContainText("---");
  await expect(page.getByLabel("Note body")).toHaveValue(SECTIONED);
});

test("a note with section breaks keeps its height when clicked to write", async ({
  page,
}) => {
  await open(page, { body: SECTIONED });
  await page.evaluate(() => document.fonts.ready);

  const read = await page.locator(".editor__read").evaluate((el) => {
    el.style.minHeight = "0";
    return el.getBoundingClientRect().height;
  });
  await page.locator(".editor__read").click();
  await expect(page.getByLabel("Note body")).toBeFocused();
  const field = await page.getByLabel("Note body").evaluate((el) => {
    el.style.minHeight = "0";
    el.style.height = "auto";
    return el.scrollHeight;
  });

  // Padding is the same on both, so any difference is the breaks' own height.
  expect(Math.abs(field - read)).toBeLessThan(2);
});

test("clicking prose after a section break puts the caret in that prose", async ({
  page,
}) => {
  await open(page, { body: SECTIONED });
  await page.evaluate(() => document.fonts.ready);

  await page.locator(".editor__read").getByText("The second part").click();
  const field = page.getByLabel("Note body");
  await expect(field).toBeFocused();

  const caret = await field.evaluate(
    (el: HTMLTextAreaElement) => el.selectionStart,
  );
  expect(caret).toBeGreaterThan(SECTIONED.indexOf("The second"));
});

test.describe("writing swaps the feed for the editor", () => {
  const storedCount = (page: import("@playwright/test").Page) =>
    page.evaluate(
      () =>
        JSON.parse(localStorage.getItem("glassbox.notes.v1") ?? "[]").length,
    );

  const start = async (page: import("@playwright/test").Page) => {
    await page.addInitScript(init, { body: "Short.", theme: "light" as const });
    await page.goto("/");
    await expect(page.getByRole("region", { name: "Posts" })).toBeVisible();
  };

  test("New then Done with nothing typed leaves no trace", async ({ page }) => {
    await start(page);
    const rows = page.locator("[data-note-id]");
    const before = await rows.count();

    await page
      .getByRole("button", { name: "New document", exact: true })
      .click();
    await expect(
      page.getByText("New document · not saved yet").first(),
    ).toBeVisible();
    await expect(page.getByLabel("Note title")).toBeFocused();
    await page.getByRole("button", { name: "Done" }).click();

    await expect(page.getByRole("region", { name: "Posts" })).toBeVisible();
    await expect(rows).toHaveCount(before);
    // Past the autosave delay, so a stray write would have landed by now.
    await page.waitForTimeout(800);
    expect(await storedCount(page)).toBe(3);
  });

  test("a new post joins the rail when it is first saved, and Done lands on it at the top of the feed", async ({
    page,
  }) => {
    await start(page);

    await page
      .getByRole("button", { name: "New document", exact: true })
      .click();
    await page.getByLabel("Note title").fill("On waiting");
    await page.getByLabel("Note body").fill("The kettle takes its time.");
    const first = page.locator("[data-note-id]").first();
    // Nothing is written, or listed, until the first save (D7).
    await expect(first).not.toContainText("On waiting");
    expect(await storedCount(page)).toBe(3);

    // A browser-only workspace has no file name to choose, so Save just saves.
    await page.getByRole("button", { name: "Save", exact: true }).click();
    await expect(first).toContainText("On waiting");
    await expect(first).toHaveAttribute("aria-current", "true");

    await page.getByRole("button", { name: "Done" }).click();

    const feed = page.getByRole("region", { name: "Posts" });
    await expect(feed.getByRole("article").first()).toContainText("On waiting");
    await expect(first).toHaveAttribute("aria-current", "true");
    await expect.poll(() => storedCount(page)).toBe(4);
  });

  test("Esc from Edit returns to the feed on that post", async ({ page }) => {
    await start(page);
    await page
      .getByRole("link", { name: "Edit The older note that came before it" })
      .click();
    await expect(page.getByLabel("Note body")).toBeVisible();

    await page.keyboard.press("Escape");

    const feed = page.getByRole("region", { name: "Posts" });
    await expect(feed).toBeVisible();
    await expect(feed).toBeFocused();
    await expect(
      page.locator("[data-note-id]", {
        hasText: "The older note that came before it",
      }),
    ).toHaveAttribute("aria-current", "true");
  });
});
