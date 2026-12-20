import { test, expect } from "@playwright/test";
import type { Page } from "@playwright/test";

/**
 * The two named failures from AI 01, end to end: a "why" question whose
 * shared word has two meanings, and a date word that has to narrow the search
 * before ranking instead of being searched for as a word.
 */

const NOW = new Date("2026-03-14T12:00:00Z");

test.use({ timezoneId: "UTC" });

const notes = [
  {
    id: "job",
    title: "Work",
    body: "I left Amazon in 2019 after six years on the Alexa team, mostly because the reorg moved me away from the work I cared about.",
    createdAt: "2026-01-10T10:00:00.000Z",
  },
  {
    id: "parcel",
    title: "Errands",
    body: "The Amazon package was waiting at the pickup locker by the station, so I collected it on the way home.",
    createdAt: "2026-01-11T10:00:00.000Z",
  },
  {
    id: "pg-old",
    title: "Postgres upgrade",
    body: "Postgres upgrade notes: the replica lagged for an hour.",
    createdAt: "2025-06-02T10:00:00.000Z",
  },
  {
    id: "pg-new",
    title: "Postgres vacuum",
    body: "Postgres vacuum settings need tuning before the import.",
    createdAt: "2026-03-10T10:00:00.000Z",
  },
].map((n) => ({ ...n, tags: [], updatedAt: n.createdAt }));

const seed = async (page: Page) => {
  await page.clock.setFixedTime(NOW);
  await page.addInitScript((stored) => {
    localStorage.setItem("glassbox.notes.v1", stored);
    localStorage.setItem("glassbox.theme.v1", "light");
  }, JSON.stringify(notes));
  await page.goto("/");
  await page.getByRole("button", { name: "Ask your notes" }).click();
  await expect(page.getByRole("complementary", { name: "Ask" })).toBeVisible();
};

const input = (page: Page) =>
  page.getByRole("textbox", { name: "Ask a question" });

/** The newest message in the transcript, not a card nested inside one. */
const latestMessage = (page: Page) =>
  page
    .getByRole("list", { name: "Conversation" })
    .locator(":scope > li")
    .last();

const ask = async (page: Page, q: string) => {
  await input(page).fill(q);
  await input(page).press("Enter");
};

test("an ambiguous why question asks which meaning, then narrows to the chosen one", async ({
  page,
}) => {
  await seed(page);
  const pane = page.getByRole("complementary", { name: "Ask" });

  await ask(page, "Why did I leave Amazon?");
  await expect(
    pane.getByRole("heading", { name: "Which meaning did you intend?" }),
  ).toBeVisible();
  await expect(pane.getByRole("blockquote")).toHaveCount(2);
  await expect(pane).not.toContainText(/confidence|\d+%/i);

  const work = pane.locator(".cand-card").filter({ hasText: "Work" });
  await work.getByRole("button", { name: "Search this meaning" }).click();

  await expect(pane.getByText(/^Meaning: /)).toBeVisible();
  await expect(input(page)).toBeFocused();
  // The rerun is narrowed to the chosen meaning, but a why-question is still
  // never answered by term overlap, so it stays a question back.
  const latest = latestMessage(page);
  await expect(latest.getByRole("blockquote")).toHaveCount(1);
  await expect(latest.getByRole("blockquote")).toContainText(
    "I left Amazon in 2019",
  );
});

test("a date word narrows the search to that window before ranking", async ({
  page,
}) => {
  await seed(page);
  const pane = page.getByRole("complementary", { name: "Ask" });

  await ask(page, "Postgres recently");
  await expect(pane.getByText(/^Recently: /)).toBeVisible();
  const latest = latestMessage(page);
  await expect(latest).toContainText("Postgres vacuum settings");
  await expect(latest).not.toContainText("replica lagged");

  await latest.getByRole("button", { name: "Why these appeared" }).click();
  await expect(latest).toContainText(/by the day each note was created/);
});

test("Search again puts the question back in the input without running it", async ({
  page,
}) => {
  await seed(page);
  const pane = page.getByRole("complementary", { name: "Ask" });

  await ask(page, "Postgres vacuum");
  const answers = pane.getByRole("button", { name: "Search again" });
  await expect(answers).toHaveCount(1);
  await answers.click();
  await expect(input(page)).toHaveValue("Postgres vacuum");
  await expect(input(page)).toBeFocused();
  await expect(answers).toHaveCount(1);
});

test("the pane still fits at 320px wide", async ({ page }) => {
  await page.setViewportSize({ width: 320, height: 700 });
  await seed(page);
  await ask(page, "Why did I leave Amazon?");
  const pane = page.getByRole("complementary", { name: "Ask" });
  await expect(
    pane.getByRole("heading", { name: "Which meaning did you intend?" }),
  ).toBeVisible();
  const overflow = await pane.evaluate((el) => el.scrollWidth - el.clientWidth);
  expect(overflow).toBeLessThanOrEqual(0);
});
