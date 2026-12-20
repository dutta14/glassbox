import { test, expect } from "@playwright/test";
import type { Page } from "@playwright/test";

/**
 * AI 04 end to end: an Ask answer hands its question to Explore as editable
 * controls, the scope is corrected without retyping, two periods are read
 * side by side, and opening a source always comes back to the same results.
 * Contract: specs/roadmap-architecture/ai-04-evidence-across-time.md
 */

const NOW = new Date("2026-03-14T12:00:00Z");

test.use({ timezoneId: "UTC" });

const notes = [
  {
    id: "w19",
    title: "Standup",
    body: "Asking for help early saved the release. I said I was stuck on the migration and two people offered to pair.",
    createdAt: "2019-06-01T12:00:00.000Z",
    tags: ["work"],
  },
  {
    id: "w20",
    title: "Retro",
    body: "We kept asking for help in the retro until it became a habit rather than an admission.",
    createdAt: "2020-06-01T12:00:00.000Z",
    tags: ["work"],
  },
  {
    id: "w21",
    title: "Offsite",
    body: "Asking for help across teams is still slow; the request sits in a queue for a week.",
    createdAt: "2021-03-01T12:00:00.000Z",
    tags: ["work"],
  },
  {
    id: "w22",
    title: "Later",
    body: "Asking for help is easier now that the team is smaller.",
    createdAt: "2022-06-01T12:00:00.000Z",
    tags: ["work"],
  },
  {
    id: "home",
    title: "Kitchen",
    body: "Asking for help with the kitchen shelves, a home note.",
    createdAt: "2020-02-01T12:00:00.000Z",
    tags: [],
  },
  {
    id: "bread",
    title: "Bread",
    body: "Sourdough starter notes.",
    createdAt: "2020-03-01T12:00:00.000Z",
    tags: [],
  },
].map((n) => ({ ...n, updatedAt: n.createdAt }));

const AT = encodeURIComponent(NOW.toISOString());
/* The app uses hash routing, so the Explore URL lives after the #. */
const COMPARE = `/#/explore?topic=asking+for+help&basis=created&tag=work&tz=UTC&at=${AT}&a=2019-01-01..2020-12-31&b=2021-01-01..2022-12-31`;

const seed = async (page: Page, theme: "light" | "dark" = "light") => {
  await page.clock.setFixedTime(NOW);
  await page.addInitScript(
    ([stored, t]) => {
      localStorage.setItem("glassbox.notes.v1", stored);
      localStorage.setItem("glassbox.theme.v1", t);
    },
    [JSON.stringify(notes), theme] as const,
  );
};

const explore = (page: Page) =>
  page.getByRole("region", { name: /across time$/ });
const results = (page: Page) =>
  page.getByRole("region", { name: "Matching passages" });
const group = (page: Page, side: "A" | "B") =>
  results(page)
    .getByRole("region")
    .filter({
      has: page.locator(".explore-group__label", {
        hasText: new RegExp(`^Period ${side} ·`),
      }),
    });
const titles = (root: ReturnType<Page["locator"]>) =>
  root.locator(".cand-card__title").allTextContents();

test("an Ask answer opens Explore with its scope as controls, and To can be corrected without retyping", async ({
  page,
}) => {
  await seed(page);
  await page.goto("/");
  await page.getByRole("button", { name: "Ask your notes" }).click();
  const input = page.getByRole("textbox", { name: "Ask a question" });
  await input.fill(
    "What did I write about asking for help between 2019 and 2021, only in work notes?",
  );
  await input.press("Enter");

  await page
    .getByRole("link", { name: "See these passages across time" })
    .click();
  await expect(page).toHaveURL(/#\/explore\?/);
  const scope = explore(page);
  await expect(scope.getByRole("textbox", { name: "Topic" })).toHaveValue(
    "asking for help",
  );
  await expect(scope.getByLabel("From", { exact: true })).toHaveValue(
    "2019-01-01",
  );
  await expect(scope.getByLabel("To", { exact: true })).toHaveValue(
    "2021-12-31",
  );
  await expect
    .poll(() => titles(results(page)))
    .toEqual(["Standup", "Retro", "Offsite"]);

  await scope.getByLabel("To", { exact: true }).fill("2022-12-31");
  await scope.getByRole("button", { name: "Apply filters" }).click();
  await expect(page).toHaveURL(/to=2022-12-31/);
  await expect
    .poll(() => titles(results(page)))
    .toEqual(["Standup", "Retro", "Offsite", "Later"]);

  await page.goBack();
  await expect(page).toHaveURL(/to=2021-12-31/);
  await expect(scope.getByLabel("To", { exact: true })).toHaveValue(
    "2021-12-31",
  );
});

test("compares two periods, opens a source from Period B and comes back to the same results and card", async ({
  page,
}) => {
  await seed(page);
  await page.goto(COMPARE);
  await expect(results(page).getByText("Periods do not overlap")).toBeVisible();
  await expect
    .poll(() => titles(group(page, "A")))
    .toEqual(["Standup", "Retro"]);
  await expect
    .poll(() => titles(group(page, "B")))
    .toEqual(["Offsite", "Later"]);
  const before = page.url();

  const offsite = group(page, "B")
    .getByRole("listitem")
    .filter({ hasText: "Offsite" });
  await offsite.getByRole("button", { name: "Open source" }).click();
  await expect(page).toHaveURL(/#\/note\/w21/);

  await page.getByRole("button", { name: "Back to results" }).click();
  await expect.poll(() => page.url()).toBe(before);
  await expect(
    group(page, "B")
      .getByRole("listitem")
      .filter({ hasText: "Offsite" })
      .getByRole("button", { name: "Open source" }),
  ).toBeFocused();
});

test("works from the keyboard alone: Tab through the scope, Apply, and skip to Period B", async ({
  page,
}) => {
  await seed(page);
  await page.goto(COMPARE);
  await expect
    .poll(() => titles(group(page, "B")))
    .toEqual(["Offsite", "Later"]);

  const scope = explore(page);
  await scope.getByRole("textbox", { name: "Topic" }).focus();
  const apply = scope.getByRole("button", { name: "Apply filters" });
  for (let i = 0; i < 30; i++) {
    if (await apply.evaluate((el) => el === document.activeElement)) break;
    await page.keyboard.press("Tab");
  }
  await expect(apply).toBeFocused();
  await page.keyboard.press("Enter");

  const skip = page.getByRole("link", { name: "Skip to Period B" });
  for (let i = 0; i < 30; i++) {
    if (await skip.evaluate((el) => el === document.activeElement)) break;
    await page.keyboard.press("Tab");
  }
  await expect(skip).toBeFocused();
  await page.keyboard.press("Enter");
  await expect(
    group(page, "B").getByRole("heading", { name: /^Passages from / }),
  ).toBeFocused();
});

for (const width of [480, 768, 992]) {
  test(`at ${width}px the periods read A then B, ${width >= 992 ? "side by side" : "stacked"}, without sideways scrolling`, async ({
    page,
  }) => {
    await page.setViewportSize({ width, height: 900 });
    await seed(page);
    await page.goto(COMPARE);
    await expect
      .poll(() => titles(group(page, "B")))
      .toEqual(["Offsite", "Later"]);

    const a = (await group(page, "A").boundingBox())!;
    const b = (await group(page, "B").boundingBox())!;
    if (width >= 992) {
      expect(Math.abs(a.y - b.y)).toBeLessThan(2);
      expect(a.x + a.width).toBeLessThanOrEqual(b.x);
    } else {
      expect(b.y).toBeGreaterThanOrEqual(a.y + a.height);
    }
    expect(
      await page.evaluate(
        () => document.documentElement.scrollWidth <= window.innerWidth,
      ),
    ).toBe(true);
  });
}

for (const theme of ["light", "dark"] as const) {
  test(`renders in the ${theme} theme with reduced motion and keeps the primary action without a transition`, async ({
    page,
  }) => {
    await page.emulateMedia({ reducedMotion: "reduce" });
    await seed(page, theme);
    await page.goto(COMPARE);
    await expect
      .poll(() => titles(group(page, "A")))
      .toEqual(["Standup", "Retro"]);
    if (theme === "dark")
      await expect(page.locator("body")).toHaveClass(/\bdark\b/);
    else await expect(page.locator("body")).not.toHaveClass(/\bdark\b/);
    const apply = explore(page).getByRole("button", { name: "Apply filters" });
    await expect(apply).toBeVisible();
    /* The global reduced-motion rule leaves a near-zero duration, not 0s. */
    const durations = await apply.evaluate((el) =>
      getComputedStyle(el).transitionDuration.split(",").map(parseFloat),
    );
    expect(Math.max(...durations)).toBeLessThan(0.01);
  });
}
