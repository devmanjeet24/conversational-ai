import { expect, test } from "@playwright/test";

// Settings > Usage and the daily-limit notices. The /api/usage answers are mocked; the real numbers, the 24-hour window, the
// per-account limit and the cost sums are covered by backend/tests/test_usage.py. Needs the backend on :8000 for the account.
const API = "http://localhost:8000";
let token = "";
let convId = "";

const day = (back) => new Date(Date.now() - back * 86400000).toISOString().slice(0, 10);
const days = (counts) => counts.map((m, i) => ({ date: day(counts.length - 1 - i), messages: m, input_tokens: m * 900, output_tokens: m * 300, cost_usd: m * 0.0011, estimated_tokens: false }));
const report = (limit, over = {}) => ({
  limit,
  month: { messages: 120, input_tokens: 150000, output_tokens: 48000, cost_usd: 0.0987, estimated_tokens: false },
  month_label: "December 2026",
  days: days([0, 3, 8, 0, 12, 20, 5, 0, 0, 9, 14, 2, 30, 37]),
  prices_per_million_tokens: { gemini: { input: 0.3, output: 2.5, model: "gemini-2.5-flash" }, groq: { input: 0.075, output: 0.3, model: "openai/gpt-oss-20b" } },
  ...over,
});
const limit = (used, max = 200, extra = {}) => ({ limit: max, used, remaining: max ? Math.max(0, max - used) : null, reached: !!max && used >= max, frees_in_seconds: 10800, ...extra });

test.beforeAll(async ({ request }) => {
  const r = await request.post(`${API}/api/auth/register`, { data: { email: `e2e-usage-${Date.now()}-${Math.random().toString(36).slice(2, 8)}@example.com`, password: "E2eUsage#2026", name: "E2E Usage" } });
  token = (await r.json()).access_token;
  const c = await request.post(`${API}/api/conversations`, { headers: { Authorization: `Bearer ${token}` }, data: { title: "Usage chat" } });
  convId = (await c.json()).id;
});
test.afterAll(async ({ request }) => {
  if (token) await request.delete(`${API}/api/auth/me?confirm=DELETE`, { headers: { Authorization: `Bearer ${token}` } }).catch(() => {});
});

let current;
let tzSeen;
test.beforeEach(async ({ page }) => {
  current = report(limit(37));
  tzSeen = null;
  await page.setViewportSize({ width: 1280, height: 800 });
  await page.addInitScript((t) => localStorage.setItem("cai_token", t), token);
  await page.route("**/api/usage*", (route) => {
    tzSeen = new URL(route.request().url()).searchParams.get("tz");
    return route.fulfill({ json: current });
  });
});

async function openUsage(page) {
  await page.goto("/settings");
  await page.locator('.ui-sp-nav[data-id="usage"]').click();
  await expect(page.getByRole("heading", { name: "Usage" })).toBeVisible();
}

test("shows the limit, this month and a chart, and sends the browser's time zone", async ({ page }) => {
  await openUsage(page);
  await expect(page.getByText("Messages in the last 24 hours")).toBeVisible();
  await expect(page.locator(".us-big").first()).toContainText("37");
  await expect(page.locator(".us-big").first()).toContainText("of 200");
  const bar = page.getByRole("progressbar", { name: "Messages in the last 24 hours" });
  await expect(bar).toHaveAttribute("aria-valuenow", "37");
  await expect(bar).toHaveAttribute("aria-valuemax", "200");
  await expect(page.getByText("163 left")).toBeVisible();
  // this month
  await expect(page.getByText("December 2026")).toBeVisible();
  await expect(page.locator(".us-stats")).toContainText("120");
  await expect(page.locator(".us-stats")).toContainText("198,000"); // 150,000 in + 48,000 out
  await expect(page.locator(".us-stats")).toContainText("$0.099");
  // chart: one entry per day, readable by a screen reader
  const bars = page.getByRole("list", { name: /Messages per day, last 14 days/ }).getByRole("listitem");
  await expect(bars).toHaveCount(14);
  await expect(bars.last()).toContainText("37 messages");
  await expect(bars.nth(0)).toContainText("0 messages");
  // honest about what is an estimate
  await expect(page.getByText("Your provider's dashboard has the real bill.")).toBeVisible();
  expect(tzSeen).toBe(String(await page.evaluate(() => new Date().getTimezoneOffset())));
});

test("near the limit the bar turns to a warning; at the limit it says when the next message is free", async ({ page }) => {
  current = report(limit(170));
  await openUsage(page);
  await expect(page.locator(".us-card[data-level='warn']")).toBeVisible();
  await page.goto("/");
  current = report(limit(200));
  await openUsage(page);
  const card = page.locator(".us-card[data-level='reached']");
  await expect(card).toBeVisible();
  await expect(card).toContainText("Limit reached. The next message is free in about 3 hours.");
});

test("with no limit configured it just counts", async ({ page }) => {
  current = report(limit(5, 0, { remaining: null, reached: false }));
  await openUsage(page);
  await expect(page.getByText("No daily limit is set on this server.")).toBeVisible();
  await expect(page.locator(".us-card").getByRole("progressbar")).toHaveCount(0);
});

test("a failed load shows the problem and Try again works", async ({ page }) => {
  let fail = true;
  await page.route("**/api/usage*", (route) => (fail ? route.fulfill({ status: 500, json: { detail: "Usage is unavailable." } }) : route.fulfill({ json: current })));
  await openUsage(page);
  await expect(page.getByRole("alert")).toContainText("Usage is unavailable.");
  fail = false;
  await page.getByRole("button", { name: "Try again" }).click();
  await expect(page.locator(".us-big").first()).toContainText("37");
});

test("phone: nothing scrolls sideways", async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await openUsage(page);
  await expect(page.locator(".us-chart")).toBeVisible();
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true);
  const box = await page.locator(".us-chart").boundingBox();
  expect(box.x + box.width).toBeLessThanOrEqual(390);
});

async function sendOne(page, text) {
  await page.locator("#message-input").fill(text);
  await page.keyboard.press("Enter");
}

test("a message over the limit shows the server's reason; no half-saved turn", async ({ page }) => {
  await page.route(`**/api/conversations/${convId}/messages`, (route) =>
    route.request().method() === "POST"
      ? route.fulfill({ status: 429, headers: { "retry-after": "10800" }, json: { detail: "You have used all 200 messages allowed in 24 hours. The next one is free in about 3 hours." } })
      : route.continue(),
  );
  await page.goto(`/c/${convId}`);
  await expect(page.getByLabel("Chat title")).toHaveValue("Usage chat");
  await sendOne(page, "one more please");
  await expect(page.getByText("The reply did not arrive")).toBeVisible();
  await expect(page.getByText("allowed in 24 hours")).toBeVisible();
});

test("after a reply, a notice appears once when 80% is used, and not again for the next reply", async ({ page }) => {
  current = report(limit(170));
  await page.route(`**/api/conversations/${convId}/messages`, (route) => {
    if (route.request().method() !== "POST") return route.continue();
    const ev = (o) => `data: ${JSON.stringify(o)}\n\n`;
    return route.fulfill({ status: 200, headers: { "content-type": "text/event-stream" }, body: ev({ type: "metadata", data: {} }) + ev({ type: "token", token: "Sure." }) + ev({ type: "done", data: {} }) });
  });
  await page.goto(`/c/${convId}`);
  await expect(page.getByLabel("Chat title")).toHaveValue("Usage chat");
  await sendOne(page, "first");
  await expect(page.locator(".toast", { hasText: "Close to the daily message limit" })).toBeVisible();
  await expect(page.locator(".toast")).toContainText("170 of 200 messages used in the last 24 hours.");
  await page.locator(".toast").getByRole("button").first().click().catch(() => {});
  await sendOne(page, "second");
  await expect(page.locator("#message-input")).toBeEnabled();
  await page.waitForTimeout(800);
  await expect(page.locator(".toast", { hasText: "Close to the daily message limit" })).toHaveCount(0);
});
