import { expect, test } from "@playwright/test";
import { startServer } from "../server/local.js";

const TEST_TOKEN = "e2e-moderation-value-never-for-deployment";
let server;
let base;
test.beforeAll(async () => {
  server = await startServer({
    port: 0,
    production: true,
    vars: { MODERATOR_TOKEN: TEST_TOKEN },
  });
  base = `http://127.0.0.1:${server.address().port}`;
});
test.afterAll(async () => {
  if (server) await new Promise((done) => server.close(done));
});
const button = (page, name) => page.getByRole("button", { name, exact: true });

test("desktop sample ocean, audio, water interaction, draft recovery, keep, return and quiet mode", async ({
  page,
}) => {
  const errors = [];
  page.on("pageerror", (error) => errors.push(error.message));
  page.on("console", (entry) => {
    if (entry.type() === "error") errors.push(entry.text());
  });
  await page.goto(base + "/?demo=1");
  await expect(button(page, "Sample ocean")).toBeVisible();
  await page.mouse.click(340, 335);
  await button(page, "Turn sound on").click();
  await expect(button(page, "Mute sound")).toHaveAttribute(
    "aria-pressed",
    "true",
  );
  await button(page, "Mute sound").click();
  await button(page, "Write a letter").click();
  await button(page, "Fold letter").click();
  await expect(page.getByRole("alert")).toHaveText(
    "Write something on the paper first.",
  );
  const words = "A pair of sparrows waited on the railing.";
  await page.getByLabel("Your letter", { exact: true }).fill(words);
  await page.getByRole("radio", { name: "Sea blue", exact: true }).check();
  await button(page, "Close and keep draft").click();
  await page.reload();
  await button(page, "Write a letter").click();
  await expect(page.getByLabel("Your letter", { exact: true })).toHaveValue(
    words,
  );
  await expect(
    page.getByRole("radio", { name: "Sea blue", exact: true }),
  ).toBeChecked();
  await button(page, "Fold letter").click();
  await expect(button(page, "Release boat")).toBeVisible({ timeout: 9000 });
  await button(page, "Release boat").click();
  await expect(
    page.getByText("Your sample boat is afloat on this screen."),
  ).toBeVisible();
  await button(page, "Open floral paper boat").focus();
  await page.keyboard.press("Enter");
  await expect(page.getByRole("dialog", { name: "Sample letter" })).toBeVisible(
    { timeout: 9000 },
  );
  await button(page, "Keep a copy").click();
  await button(page, "Return to water").click();
  await expect(button(page, "Write a letter")).toBeVisible({ timeout: 9000 });
  await button(page, "Kept letters").click();
  await expect(
    page.getByRole("dialog", { name: "Kept letters" }),
  ).toBeVisible();
  await expect(button(page, "Remove")).toHaveCount(1);
  await button(page, "Back to the ocean").click();
  await button(page, "Enter quiet mode").click();
  await expect(button(page, "Write a letter")).toBeHidden();
  await page.keyboard.press("Escape");
  await expect(button(page, "Write a letter")).toBeVisible();
  expect(errors).toEqual([]);
});

test("independent visitors share only reviewed letters, then report, return and withdraw", async ({
  browser,
  request,
}) => {
  const a = await browser.newContext({ reducedMotion: "reduce" });
  const b = await browser.newContext({ reducedMotion: "reduce" });
  const author = await a.newPage();
  const reader = await b.newPage();
  const text = "<b>I found sea glass by the stairs.</b>";
  try {
    await author.goto(base);
    await reader.goto(base);
    await expect(
      reader.getByText("No letters are passing just now."),
    ).toBeVisible();
    await button(author, "Write a letter").click();
    await author.getByLabel("Your letter", { exact: true }).fill(text);
    await author.getByRole("radio", { name: "Notebook", exact: true }).check();
    await button(author, "Fold letter").click();
    await expect(button(author, "Skip folding")).toBeHidden();
    await button(author, "Release boat").click();
    await expect(
      author.getByText(
        "Your letter is awaiting review before others can find it.",
      ),
    ).toBeVisible();
    const auth = { Authorization: `Bearer ${TEST_TOKEN}` };
    const queue = await (
      await request.get(base + "/api/admin", { headers: auth })
    ).json();
    expect(queue.pending).toHaveLength(1);
    const { id } = queue.pending[0];
    expect((await b.request.get(base + `/api/boats/${id}`)).status()).toBe(404);
    expect(
      (
        await request.post(base + "/api/admin", {
          headers: auth,
          data: { action: "approve", id },
        })
      ).ok(),
    ).toBeTruthy();
    await reader.reload();
    await button(reader, "Open notebook paper boat").click();
    await expect(reader.locator("#letter-body")).toHaveText(text);
    await expect(reader.locator("#letter-body b")).toHaveCount(0);
    await button(reader, "Keep a copy").click();
    await button(reader, "Report").click();
    await reader
      .getByLabel("Why should a moderator look at this letter?")
      .selectOption("other");
    await button(reader, "Send report").click();
    await expect(reader.getByText("Report sent for review.")).toBeVisible();
    await button(reader, "Return to water").click();
    await expect(button(reader, "Open notebook paper boat")).toBeVisible();
    expect((await b.request.get(base + `/api/boats/${id}`)).status()).toBe(200);
    await button(author, "Kept letters").click();
    await button(author, "My releases").click();
    await button(author, "Withdraw").click();
    await button(author, "Confirm withdrawal").click();
    await expect(author.getByText("Letter withdrawn.")).toBeVisible();
    expect((await b.request.get(base + `/api/boats/${id}`)).status()).toBe(404);
    await button(reader, "Kept letters").click();
    await expect(
      reader.getByText("Letters no longer afloat have been removed."),
    ).toBeVisible();
  } finally {
    await a.close();
    await b.close();
  }
});

test("portrait, landscape and degraded network keep controls usable", async ({
  page,
}) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await page.emulateMedia({ reducedMotion: "reduce" });
  await page.goto(base + "/?demo=1");
  await button(page, "Write a letter").click();
  await expect(page.getByRole("dialog")).toBeInViewport();
  await page.setViewportSize({ width: 667, height: 375 });
  await expect(page.getByRole("dialog")).toBeInViewport();
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBe(
    667,
  );
  await button(page, "Close and keep draft").click();
  await page.route("**/api/boats?**", (route) => route.abort());
  await page.goto(base + "/?demo=0");
  await expect(
    page.getByText("The shared ocean is out of reach. Try again shortly."),
  ).toBeVisible();
  await button(page, "About Paper Boats").click();
  await page.getByLabel("Water", { exact: true }).selectOption("rain");
  await button(page, "Visit the sample ocean").click();
  await expect(button(page, "Sample ocean")).toBeVisible();
});
