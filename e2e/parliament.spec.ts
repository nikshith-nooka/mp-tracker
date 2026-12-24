import AxeBuilder from "@axe-core/playwright";
import { expect, type Page, test } from "@playwright/test";
import {
  clean,
  misaligned,
  rejected,
  summarised,
  summaryText,
  unsummarised,
  unverified,
  withheld,
} from "./records";

const NOTE =
  "The text of this answer could not be checked against the official page; read it in the official PDF.";

test("search without JavaScript, then the question shows verbatim text, credit and PDF links", async ({
  browser,
  baseURL,
}) => {
  const context = await browser.newContext({ javaScriptEnabled: false });
  const page = await context.newPage();
  await page.goto(`${baseURL}/`);
  await page
    .getByLabel("Words, a member’s name or a ministry")
    .fill(clean.subject.toLowerCase());
  await page.getByRole("button", { name: "Search questions" }).click();
  await expect(page).toHaveURL(/\/search\?q=/);
  await page.getByRole("link", { name: new RegExp(clean.subject) }).click();
  await expect(page).toHaveURL(`/questions/${clean.id}`);

  await expect(page.getByRole("heading", { level: 1 })).toHaveText(
    clean.subject,
  );
  // Character for character, as in the data: no trimming, no reflow.
  expect(await page.getByTestId("question-text").textContent()).toBe(
    clean.question_text,
  );
  expect(await page.getByTestId("answer-text").textContent()).toBe(
    clean.answer_text,
  );
  expect(await page.getByTestId("credit").textContent()).toBe(clean.credit);
  await expect(
    page.getByRole("link", { name: /Official Report \(Part-I\)/ }),
  ).toHaveAttribute("href", clean.source.pdf_url);
  await expect(page.getByText(NOTE)).toHaveCount(0);
  await context.close();
});

test("garbled text is withheld: the note and the PDF instead", async ({
  page,
}) => {
  await page.goto(`/questions/${withheld.id}`);
  await expect(page.getByText(NOTE)).toBeVisible();
  expect(await page.getByTestId("credit").textContent()).toBe(withheld.credit);
  await expect(
    page.getByRole("link", { name: /Official Report \(Part-I\)/ }),
  ).toHaveAttribute("href", withheld.source.pdf_url);
  await expect(page.getByTestId("answer-text")).toHaveCount(0);
  await expect(page.getByTestId("question-text")).toHaveCount(0);
});

test("another question's answer sheet is withheld, with the reason (issue #20)", async ({
  page,
}) => {
  await page.goto(`/questions/${misaligned.id}`);
  await expect(page.getByText(NOTE)).toBeVisible();
  await expect(
    page.getByText("The extracted text is another question's answer sheet", {
      exact: false,
    }),
  ).toBeVisible();
  await expect(
    page.getByRole("link", { name: /Official Report \(Part-I\)/ }),
  ).toHaveAttribute("href", misaligned.source.pdf_url);
  await expect(page.getByTestId("answer-text")).toHaveCount(0);
  await expect(page.getByTestId("question-text")).toHaveCount(0);
});

test("unverified text sits behind a label, after the note", async ({
  page,
}) => {
  await page.goto(`/questions/${unverified.id}`);
  await expect(page.getByText(NOTE)).toBeVisible();
  await expect(page.getByTestId("answer-text")).toBeHidden();
  await page.getByText("Show the extracted text (unverified)").click();
  expect(await page.getByTestId("answer-text").textContent()).toBe(
    unverified.answer_text,
  );
});

test("an AI summary is labelled and sits beside the verbatim text", async ({
  page,
}) => {
  await page.goto(`/questions/${summarised.id}`);
  const box = page.getByTestId("ai-summary");
  await expect(
    box.getByRole("heading", {
      name: "AI summary, may contain errors, read the official text",
    }),
  ).toBeVisible();
  expect(await box.locator("p").textContent()).toBe(summaryText);
  // The official text is on the same page, unchanged, right after the summary.
  expect(await page.getByTestId("answer-text").textContent()).toBe(
    summarised.answer_text,
  );
  expect(await page.getByTestId("credit").textContent()).toBe(
    summarised.credit,
  );
  // Verbatim text follows the summary; the credit and PDF link come before it.
  await expect(
    box.locator("xpath=following-sibling::*").getByTestId("answer-text"),
  ).toHaveCount(1);
  await expect(
    box.locator("xpath=preceding-sibling::*").getByTestId("credit"),
  ).toHaveCount(1);
});

for (const [what, r] of [
  ["without a summary", unsummarised],
  ["whose summary a reviewer rejected", rejected],
] as const)
  test(`a question ${what} shows no summary block`, async ({ page }) => {
    await page.goto(`/questions/${r.id}`);
    await expect(page.getByTestId("answer-text")).toBeVisible();
    await expect(page.getByTestId("ai-summary")).toHaveCount(0);
    await expect(page.getByText(/AI summary/)).toHaveCount(0);
  });

test("member page: descriptive counts, no rankings", async ({ page }) => {
  await page.goto("/members");
  const first = page.locator(".index a").first();
  await first.click();
  await expect(
    page.getByRole("table", { name: "By kind of question" }),
  ).toBeVisible();
  await expect(page.getByRole("table", { name: /By ministry/ })).toBeVisible();
  await expect(
    page.getByRole("heading", { name: "Questions by sitting day" }),
  ).toBeVisible();
  const text = (await page.locator("main").textContent())!.toLowerCase();
  for (const word of ["rank", "score", "most active", "top ", "leaderboard"])
    expect(text, word).not.toContain(word);
});

test("Lok Sabha: links out to sansad.in in a new tab, nothing framed", async ({
  page,
}) => {
  await page.goto("/lok-sabha");
  const link = page.getByRole("link", {
    name: /Lok Sabha questions and answers on sansad\.in/,
  });
  await expect(link).toHaveAttribute(
    "href",
    "https://sansad.in/ls/questions/questions-and-answers",
  );
  await expect(link).toHaveAttribute("target", "_blank");
  await expect(link).toHaveAttribute("rel", /noopener/);
  await expect(page.locator("iframe")).toHaveCount(0);
});

test("every page carries the not-official footer", async ({ page }) => {
  for (const path of ["/", "/about", `/questions/${clean.id}`]) {
    await page.goto(path);
    await expect(page.locator("footer")).toContainText(
      "Not an official website of the Parliament of India or the Rajya Sabha Secretariat.",
    );
  }
});

test("skip link moves focus to the content", async ({ page }) => {
  await page.goto("/");
  await page.keyboard.press("Tab");
  const skip = page.getByRole("link", { name: "Skip to content" });
  await expect(skip).toBeFocused();
  await page.keyboard.press("Enter");
  await expect(page).toHaveURL(/#main$/);
});

const PAGES = [
  "/",
  "/search?q=railway+safety",
  `/questions/${clean.id}`,
  `/questions/${withheld.id}`,
  `/questions/${unverified.id}`,
  `/questions/${summarised.id}`,
  "/members",
  "/ministries",
  "/ministries/coal",
  "/lok-sabha",
  "/about",
  "/nope",
];

async function axe(page: Page) {
  const r = await new AxeBuilder({ page }).analyze();
  return r.violations.map(
    (v) => `${v.id}: ${v.nodes.map((n) => n.target).join(", ")}`,
  );
}

for (const width of [390, 1280]) {
  test(`axe: no violations at ${width}px`, async ({ page }) => {
    await page.setViewportSize({ width, height: 900 });
    for (const path of PAGES) {
      await page.goto(path);
      if (path.includes(unverified.id))
        await page
          .locator("details")
          .evaluate((d) => ((d as HTMLDetailsElement).open = true));
      expect(await axe(page), path).toEqual([]);
    }
    await page.goto("/members");
    await page.locator(".index a").first().click();
    expect(await axe(page), "member page").toEqual([]);
  });
}
