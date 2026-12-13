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
  await button(page, "Close and keep draft").click();
  await page.reload();
  await button(page, "Write a letter").click();
  await expect(page.getByLabel("Your letter", { exact: true })).toHaveValue(
    words,
  );
  await expect(page.getByRole("radio")).toHaveCount(0);
  await button(page, "Fold letter").click();
  await expect(button(page, "Release boat")).toBeVisible({ timeout: 9000 });
  await button(page, "Release boat").click();
  await expect(
    page.getByText("Your sample boat is afloat on this screen."),
  ).toBeVisible();
  await button(page, "Open paper boat").first().focus();
  await page.keyboard.press("Enter");
  await expect(page.getByRole("dialog", { name: "Sample letter" })).toBeVisible(
    { timeout: 9000 },
  );
  await button(page, "Keep a copy").focus();
  await button(page, "Keep a copy").click();
  await button(page, "Return to water").focus();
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
    const { id, paper } = queue.pending[0];
    expect(paper).toBe("ivory");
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
    await button(reader, "Open paper boat").click();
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
    await expect(button(reader, "Open paper boat")).toBeVisible();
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

const sample = "/?demo=1";
const boatsOnPage = (page) => page.locator("#boats button");
const zoomLabel = (page) => button(page, "Reset ocean zoom");
const pagePose = (page) =>
  page.locator("#paper-motion").evaluate((canvas) => ({
    type: canvas.dataset.pose,
    bounds: JSON.parse(canvas.dataset.bounds),
  }));
function matchBounds(a, b) {
  for (const key of ["x", "y", "width", "height"])
    expect(Math.abs(a[key] - b[key]), key).toBeLessThanOrEqual(2);
}

test("camera keeps IDs and native controls while pointer targets follow the artwork", async ({
  page,
}) => {
  await page.setViewportSize({ width: 1536, height: 1024 });
  await page.emulateMedia({ reducedMotion: "reduce" });
  await page.goto(base + sample);
  await expect(boatsOnPage(page)).toHaveCount(5);
  await expect(boatsOnPage(page).first()).toBeVisible();
  const snapshot = () =>
    boatsOnPage(page).evaluateAll((boats) =>
      boats.map((boat) => {
        const r = boat.getBoundingClientRect();
        return {
          id: boat.dataset.boatId,
          x: r.x + r.width / 2,
          y: r.y + r.height / 2,
          w: r.width,
          h: r.height,
        };
      }),
    );
  const initial = await snapshot();
  const title = await page
    .getByRole("heading", { name: "Paper Boats", exact: true })
    .boundingBox();
  const anchor = { x: 520, y: 650 };
  await page.mouse.move(anchor.x, anchor.y);
  await page.mouse.wheel(0, 380);
  await expect(zoomLabel(page)).toHaveText("70%");
  // Wait for composited transforms before reading hit bounds after the wheel event.
  await expect
    .poll(async () => (await snapshot())[0].x)
    .toBeCloseTo(anchor.x + (initial[0].x - anchor.x) * 0.7, -1);
  const distant = await snapshot();
  expect(distant.map((p) => p.id)).toEqual(initial.map((p) => p.id));
  for (const [i, point] of distant.entries()) {
    expect(
      Math.abs(point.x - anchor.x - (initial[i].x - anchor.x) * 0.7),
    ).toBeLessThan(2);
    expect(point.w).toBeGreaterThanOrEqual(44);
    expect(point.h).toBeGreaterThanOrEqual(44);
  }
  await expect(page.getByRole("dialog")).toBeHidden();
  await zoomLabel(page).focus();
  await page.keyboard.press("Enter");
  await expect(zoomLabel(page)).toHaveText("100%");
  await page.mouse.move(40, 120);
  await page.mouse.wheel(0, -480);
  await expect(zoomLabel(page)).toHaveText("150%");
  expect(
    await page
      .getByRole("heading", { name: "Paper Boats", exact: true })
      .boundingBox(),
  ).toEqual(title);
  expect(
    await boatsOnPage(page).evaluateAll((nodes) =>
      nodes.some((node) => node.hidden && node.tabIndex === -1),
    ),
  ).toBeTruthy();
  await expect(boatsOnPage(page)).toHaveCount(5);
  const marked = page.locator('#boats button[data-boat-id="sample-1"]');
  // The hit target's centre is covered by visible, neutral hull pixels.
  const anchorPoint = await marked.evaluate((button) => {
    const r = button.getBoundingClientRect();
    return { x: r.x + r.width / 2, y: r.y + r.height / 2 };
  });
  const visible = await page.locator("#scene").evaluate((canvas, point) => {
    const x = Math.floor((point.x * canvas.width) / canvas.clientWidth);
    const y = Math.floor((point.y * canvas.height) / canvas.clientHeight);
    const rgba = canvas.getContext("2d").getImageData(x - 3, y - 3, 6, 6).data;
    return rgba.some((c, i) => i % 4 === 3 && c === 255 && rgba[i - 1] > 170);
  }, anchorPoint);
  expect(visible).toBeTruthy();
  await marked.click();
  await expect(page.locator("#letter-body")).toContainText(
    "wooden box of pencils",
  );
  await button(page, "Return to water").click();
  await expect(zoomLabel(page)).toHaveText("150%");
  await expect(marked).toBeFocused();
});

test("animated paper and resting reader agree through opening, sway, refold and resize", async ({
  page,
}) => {
  await page.setViewportSize({ width: 1536, height: 1024 });
  await page.addInitScript(() => {
    const watch = new MutationObserver(() => {
      const dialog = document.querySelector(
        "dialog[open][data-surface=letter]",
      );
      if (!dialog) return;
      const { x, y, width, height } = dialog
        .querySelector("canvas")
        .getBoundingClientRect();
      window.paperArrival = { x, y, width, height };
    });
    watch.observe(document, {
      subtree: true,
      attributes: true,
      attributeFilter: ["open"],
    });
  });
  await page.goto(base + sample);
  await button(page, "Open paper boat").first().focus();
  await page.keyboard.press("Enter");
  await expect(button(page, "Skip folding")).toBeVisible();
  await page.setViewportSize({ width: 667, height: 375 });
  await page.mouse.move(9, 190);
  await page.mouse.wheel(0, -500);
  await expect(button(page, "Return to water")).toBeVisible({ timeout: 9000 });
  const opened = await pagePose(page);
  expect(opened.type).toBe("open");
  matchBounds(opened.bounds, await page.evaluate(() => window.paperArrival));
  expect(opened.bounds.angle).toBe(0);
  await expect
    .poll(() =>
      page
        .locator("dialog")
        .evaluate((dialog) => parseFloat(dialog.style.rotate)),
    )
    .toBeGreaterThan(0.002);
  const exit = await page.locator("dialog").evaluate((dialog) => {
    const sheet = dialog.querySelector("canvas");
    const { x, y, width, height } = sheet.getBoundingClientRect();
    const angle = parseFloat(dialog.style.rotate);
    dialog.querySelector("#return").click();
    return { x, y, width, height, angle };
  });
  await expect(page.locator("#paper-motion")).toHaveAttribute(
    "data-pose",
    "fold",
  );
  const refold = await pagePose(page);
  expect(refold.type).toBe("fold");
  matchBounds(refold.bounds, exit);
  expect(refold.bounds.angle).toBeCloseTo(exit.angle, 5);
  await page.emulateMedia({ reducedMotion: "reduce" });
  await expect(button(page, "Write a letter")).toBeVisible();
  await expect(zoomLabel(page)).toHaveText("100%");
  await expect(page.locator("dialog")).not.toHaveAttribute("open", "");
});

test("legacy letters render on white stock and scroll inside the same phone sheet", async ({
  page,
}) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await page.emulateMedia({ reducedMotion: "reduce" });
  const meta = {
    id: "018b8a48-e487-46a7-8c0f-f215bbbd3798",
    paper: "floral",
    created: Date.now() - 100 * 86400000,
  };
  const message =
    "The wind moved through the grass, and the birds were quiet.\n"
      .repeat(7)
      .slice(0, 420);
  await page.route("**/api/boats?**", (route) =>
    route.fulfill({
      json: { boats: [meta], accepting: true, annotations: false },
    }),
  );
  await page.route("**/api/boats/" + meta.id, (route) =>
    route.fulfill({ json: { ...meta, body: message } }),
  );
  await page.goto(base);
  await button(page, "Open paper boat").click();
  await expect(page.locator(".letter-sheet")).toHaveAttribute(
    "data-paper",
    "ivory",
  );
  await expect(page.locator("#letter-body")).toHaveText(message.trim());
  await expect(button(page, "Skip folding")).toBeHidden();
  const stock = await page.locator(".paper-grain").evaluate((canvas) => {
    const p = [...canvas.getContext("2d").getImageData(35, 38, 1, 1).data];
    return (
      Math.min(...p.slice(0, 3)) > 225 &&
      Math.max(...p.slice(0, 3)) - Math.min(...p.slice(0, 3)) < 9
    );
  });
  expect(stock).toBeTruthy();
  const reading = page.locator("dialog");
  const old = await reading.boundingBox();
  await page.locator(".letter-content").evaluate((el) => {
    el.scrollTop = el.scrollHeight;
  });
  expect(
    await page.locator(".letter-content").evaluate((el) => el.scrollTop),
  ).toBeGreaterThan(0);
  matchBounds(await reading.boundingBox(), old);
  expect(await reading.evaluate((dialog) => dialog.style.rotate)).toBe("");
  await expect(button(page, "Return to water")).toBeInViewport();
});

test("pinch zoom stays on the ocean and respects browser magnification", async ({
  browser,
}) => {
  const context = await browser.newContext({
    viewport: { width: 390, height: 844 },
    deviceScaleFactor: 3,
    hasTouch: true,
    isMobile: true,
    reducedMotion: "reduce",
  });
  try {
    const page = await context.newPage();
    const cdp = await context.newCDPSession(page);
    await page.goto(base + sample);
    await expect(boatsOnPage(page)).toHaveCount(4);
    const fingers = (a, b) => [
      { x: a, y: 420, id: 1 },
      { x: b, y: 420, id: 2 },
    ];
    await cdp.send("Input.dispatchTouchEvent", {
      type: "touchStart",
      touchPoints: fingers(140, 240),
    });
    await cdp.send("Input.dispatchTouchEvent", {
      type: "touchMove",
      touchPoints: fingers(113, 267),
    });
    await cdp.send("Input.dispatchTouchEvent", {
      type: "touchEnd",
      touchPoints: [],
    });
    await expect(zoomLabel(page)).toHaveText("150%");
    await expect(page.getByRole("dialog")).toBeHidden();
    expect(await page.evaluate(() => devicePixelRatio)).toBe(3);
    expect(
      await page.locator("#scene").evaluate((canvas) => canvas.width),
    ).toBe(195);
    await cdp.send("Emulation.setPageScaleFactor", { pageScaleFactor: 1.25 });
    expect(await page.evaluate(() => visualViewport.scale)).toBeCloseTo(1.25);
    await expect(zoomLabel(page)).toHaveText("150%");
    const nativeGesture = await page.locator("#scene").evaluate((canvas) =>
      canvas.dispatchEvent(
        new WheelEvent("wheel", {
          bubbles: true,
          cancelable: true,
          ctrlKey: true,
          deltaY: 140,
        }),
      ),
    );
    expect(nativeGesture).toBeTruthy();
    await expect(zoomLabel(page)).toHaveText("150%");
  } finally {
    await context.close();
  }
});

test("WebGL context loss uses a live fallback and restores the same camera", async ({
  page,
}) => {
  await page.emulateMedia({ reducedMotion: "reduce" });
  await page.goto(base + sample);
  const canvas = page.locator("#water");
  await expect(canvas).toHaveAttribute("data-renderer", "webgl");
  await button(page, "Zoom out").click();
  await canvas.evaluate((surface) => {
    window.waterContext = surface
      .getContext("webgl")
      .getExtension("WEBGL_lose_context");
    window.waterContext.loseContext();
  });
  await expect(canvas).toHaveAttribute("data-renderer", "canvas");
  await expect(page.locator(".water-fallback")).toBeVisible();
  await page.setViewportSize({ width: 667, height: 375 });
  await expect
    .poll(() =>
      page.locator(".water-fallback").evaluate((surface) => surface.width),
    )
    .toBe(334);
  await canvas.evaluate(() => window.waterContext.restoreContext());
  await expect(canvas).toHaveAttribute("data-renderer", "webgl");
  await expect(zoomLabel(page)).toHaveText("80%");
  await expect(page.locator(".water-fallback")).toBeHidden();
});

test("slow and failed pickup requests retain a single boat and restore focus", async ({
  page,
}) => {
  await page.emulateMedia({ reducedMotion: "reduce" });
  const meta = {
    id: "5391c423-f768-443c-aaf4-b26515cdc32a",
    paper: "kraft",
    created: Date.now(),
  };
  await page.route("**/api/boats?**", (route) =>
    route.fulfill({
      json: { boats: [meta], accepting: true, annotations: false },
    }),
  );
  let resolveRead;
  let calls = 0;
  await page.route("**/api/boats/" + meta.id, async (route) => {
    calls++;
    await new Promise((resolve) => {
      resolveRead = resolve;
    });
    await route.fulfill({
      status: 503,
      json: { error: "The letter could not be opened." },
    });
  });
  await page.goto(base);
  const boat = button(page, "Open paper boat");
  await boat.focus();
  await page.keyboard.press("Enter");
  await expect(
    page.getByText("Opening the letter…", { exact: true }),
  ).toBeVisible();
  await page.keyboard.press("Enter");
  expect(calls).toBe(1);
  resolveRead();
  await expect(
    page.getByText("The letter could not be opened.", { exact: true }),
  ).toBeVisible();
  await expect(boat).toBeFocused();
  await expect(boat).toHaveCount(1);
  await page.keyboard.press("Enter");
  await expect(
    page.getByText("Opening the letter…", { exact: true }),
  ).toBeVisible();
  await button(page, "Write a letter").click();
  resolveRead();
  await expect(
    page.getByRole("dialog", { name: "A letter to the ocean" }),
  ).toBeVisible();
  await expect(
    page.getByText("The letter could not be opened.", { exact: true }),
  ).toBeHidden();
});

test("an initial shader failure keeps the active software surface usable", async ({
  page,
}) => {
  await page.emulateMedia({ reducedMotion: "reduce" });
  await page.addInitScript(() => {
    const result = WebGLRenderingContext.prototype.getShaderParameter;
    WebGLRenderingContext.prototype.getShaderParameter = function (
      shader,
      parameter,
    ) {
      return parameter === this.COMPILE_STATUS
        ? false
        : result.call(this, shader, parameter);
    };
  });
  await page.goto(base + sample);
  await expect(page.locator("#water")).toHaveAttribute(
    "data-renderer",
    "canvas",
  );
  await expect(page.locator(".water-fallback")).toHaveCount(1);
  const water = page.locator(".water-fallback");
  await expect(water).toBeVisible();
  const read = (canvas) => [
    ...canvas.getContext("2d").getImageData(23, 91, 1, 1).data,
  ];
  const initial = await water.evaluate(read);
  expect(initial[0]).toBeGreaterThan(95);
  expect(initial[2]).toBeGreaterThan(initial[0]);
  await button(page, "Zoom in").click();
  expect(await water.evaluate(read)).not.toEqual(initial);
  await button(page, "Open paper boat").first().click();
  await expect(button(page, "Return to water")).toBeVisible();
});
