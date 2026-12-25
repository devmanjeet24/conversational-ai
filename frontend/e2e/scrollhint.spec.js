import { expect, test } from "@playwright/test";

// A table wider than the chat column, and the Settings tab strip on a phone, must show that they scroll sideways.
// Needs the backend on :8000 (registers a throw-away account). The reply that holds the table is mocked.
const API = "http://localhost:8000";
let token = "";
let convId = "";
const TABLE = "| Feature | FastAPI | Flask | Django | Pyramid | Tornado |\n|---|---|---|---|---|---|\n| Performance | Extremely high, comparable to NodeJS and Go | Moderate | Moderate | Moderate | High |\n";

test.beforeAll(async ({ request }) => {
  const r = await request.post(`${API}/api/auth/register`, { data: { email: `e2e-scrollhint-${Date.now()}@example.com`, password: "E2eScroll#2026", name: "E2E Scroll" } });
  token = (await r.json()).access_token;
  const c = await request.post(`${API}/api/conversations`, { headers: { Authorization: `Bearer ${token}` }, data: { title: "Table chat" } });
  convId = (await c.json()).id;
});

test.afterAll(async ({ request }) => {
  await request.delete(`${API}/api/auth/me?confirm=DELETE`, { headers: { Authorization: `Bearer ${token}` } });
});

// The home screen also reads this chat (for its Continue card), so a mocked call can still be in flight when a test ends
test.afterEach(async ({ page }) => { await page.unrouteAll({ behavior: "ignoreErrors" }); });

test.beforeEach(async ({ page }) => {
  await page.addInitScript((t) => localStorage.setItem("cai_token", t), token);
  await page.route(`**/api/conversations/${convId}`, async (route) => {
    if (route.request().method() !== "GET") return route.continue();
    const res = await route.fetch();
    const body = await res.json();
    body.messages = [
      { id: "m1", conversation_id: convId, role: "user", content: "compare", token_count: 2, created_at: new Date().toISOString() },
      { id: "m2", conversation_id: convId, role: "assistant", content: TABLE, token_count: 40, created_at: new Date().toISOString() },
    ];
    await route.fulfill({ response: res, json: body });
  });
});

test("a wide table fades on the side that has more, and the fade follows the scroll", async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto(`/c/${convId}`); // the chat has no messages of its own, so it is not under "Continue"
  const table = page.locator(".md-table").first();
  await expect(table).toBeVisible();
  await expect(table).toHaveAttribute("data-fade-x", "right");
  await table.evaluate((el) => { el.scrollLeft = 120; });
  await expect(table).toHaveAttribute("data-fade-x", "both");
  await table.evaluate((el) => { el.scrollLeft = el.scrollWidth; });
  await expect(table).toHaveAttribute("data-fade-x", "left");
});

test("a table that fits has no fade", async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.route(`**/api/conversations/${convId}`, async (route) => route.fallback());
  await page.goto(`/c/${convId}`); // the chat has no messages of its own, so it is not under "Continue"
  const table = page.locator(".md-table").first();
  await expect(table).toBeVisible();
  const wide = await table.evaluate((el) => el.scrollWidth > el.clientWidth + 2);
  await expect(table).toHaveAttribute("data-fade-x", wide ? /right/ : "none");
});

test("settings tab strip on a phone shows there are more tabs", async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto("/");
  await expect(page.getByRole("button", { name: /open sidebar/i })).toBeVisible(); // the app has loaded
  await page.waitForTimeout(300); // the shortcut is listened for just after the first paint
  await page.keyboard.press("Control+,");
  const nav = page.locator(".sp__nav");
  await expect(nav).toBeVisible();
  await expect(page.locator(".sp__ind[data-ready]")).toHaveCount(1); // the sheet has finished opening (it scrolls the active tab into view once)
  await page.waitForTimeout(300);
  await expect(nav).toHaveAttribute("data-fade-x", "right");
  await nav.evaluate((el) => { el.scrollLeft = el.scrollWidth; });
  await expect(nav).toHaveAttribute("data-fade-x", "left");
});
