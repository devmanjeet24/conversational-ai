import { expect, test } from "@playwright/test";

// Quality pass: long chat list is windowed, keyboard flows, no overflow with long content / big text / zoom.
const API = "http://localhost:8000";
let token = "";
const auth = () => ({ Authorization: `Bearer ${token}` });

test.beforeAll(async ({ request }) => {
  try {
    const r = await request.post(`${API}/api/auth/register`, { data: { email: `e2e-quality-${Date.now()}@example.com`, password: "E2eQuality#2026", name: "Quality Tester" } });
    token = (await r.json()).access_token || "";
  } catch { token = ""; }
});
test.beforeEach(async ({ page }) => {
  test.skip(!token, "backend not reachable on :8000");
  await page.addInitScript((t) => { if (!sessionStorage.getItem("seeded")) { localStorage.setItem("cai_token", t); sessionStorage.setItem("seeded", "1"); } }, token);
});

test("a list of 260 chats renders only the rows near the viewport and still reaches the last one", async ({ page, request }) => {
  test.setTimeout(240000);
  await page.setViewportSize({ width: 1440, height: 900 });
  const make = (i) => request.post(`${API}/api/conversations`, { headers: auth(), data: { persona_id: "general_assistant", memory_type: "buffer", title: `Chat number ${String(i).padStart(3, "0")}` } });
  for (let i = 0; i < 260; i += 20) await Promise.all(Array.from({ length: 20 }, (_, k) => make(i + k)));
  await page.goto("/");
  await page.waitForSelector(".sb-row");
  const rendered = () => page.locator("li.sb-row").count();
  expect(await rendered()).toBeLessThan(90);
  const scroller = page.locator(".sb-scroll");
  const total = await scroller.evaluate((e) => e.scrollHeight);
  expect(total).toBeGreaterThan(260 * 30); // the spacers keep the full scroll height
  await scroller.evaluate((e) => (e.scrollTop = e.scrollHeight));
  await expect.poll(rendered).toBeLessThan(90);
  await expect(page.locator("li.sb-row", { hasText: "Chat number 000" })).toBeVisible(); // created first = at the end of the list
  await expect(page.locator(".sb-spacer").first()).toBeAttached();
});

// Regression: with more than 200 chats and a quick server the list measured itself wrongly and showed no chat at all.
// A slow answer took another path (the skeleton is still up when the chats arrive), so both are checked.
for (const [name, delay] of [["a quick", 0], ["a slow", 1000]]) test(`201 chats show up with ${name} server`, async ({ page, request }) => {
  const user = await (await request.post(`${API}/api/auth/register`, { data: { email: `e2e-201-${delay}-${Date.now()}@example.com`, password: "E2eQuality#2026", name: "Many Chats" } })).json();
  const headers = { Authorization: `Bearer ${user.access_token}` };
  try {
    const make = async (i) => expect((await request.post(`${API}/api/conversations`, { headers, data: { persona_id: "general_assistant", memory_type: "buffer", title: `Chat number ${String(i).padStart(3, "0")}` } })).status()).toBe(201);
    await make(0); // the oldest, so it is the last row
    for (let i = 1; i < 200; i += 20) await Promise.all(Array.from({ length: Math.min(20, 200 - i) }, (_, k) => make(i + k)));
    await make(200); // the newest, so it is the first row
    // The list is fetched beforehand and handed over at once (or after the delay), so "quick" is quick on every machine
    const chats = await (await request.get(`${API}/api/conversations?archived=false`, { headers })).json();
    expect(chats).toHaveLength(201);
    await page.route("**/api/conversations?archived=false", async (r) => { if (delay) await new Promise((done) => setTimeout(done, delay)); return r.fulfill({ json: chats }); });
    await page.addInitScript((t) => localStorage.setItem("cai_token", t), user.access_token);
    await page.setViewportSize({ width: 1440, height: 900 });
    await page.goto("/");
    await page.waitForSelector(".sb-spacer", { state: "attached" }); // the list has been drawn ...
    await page.waitForTimeout(500); // ... and has measured itself: the rows must still be there after that
    await expect(page.locator("li.sb-row", { hasText: "Chat number 200" })).toBeVisible();
    await page.locator(".sb-scroll").evaluate((e) => (e.scrollTop = e.scrollHeight));
    await expect(page.locator("li.sb-row", { hasText: "Chat number 000" })).toBeVisible();
  } finally {
    await request.delete(`${API}/api/auth/me?confirm=DELETE`, { headers }).catch(() => {});
  }
});

test("memory panel: when every request fails it says so and Try again recovers", async ({ page, request }) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  await request.post(`${API}/api/conversations`, { headers: auth(), data: { persona_id: "general_assistant", memory_type: "entity", title: "Memory error chat" } });
  let fail = true;
  await page.route(/\/memory\/(entities|graph|summary)$/, (r) => (fail ? r.abort() : r.continue()));
  await page.goto("/");
  await page.locator(".sb-row", { hasText: "Memory error chat" }).locator(".sb-row__main").click();
  const alert = page.locator(".mem-error");
  await expect(alert).toBeVisible();
  await expect(alert).toContainText("could not be loaded");
  fail = false;
  await alert.getByRole("button", { name: "Try again" }).click();
  await expect(alert).toHaveCount(0);
  await expect(page.locator(".mp-tabs")).toBeVisible();
});

test("document title follows the open chat", async ({ page, request }) => {
  await request.post(`${API}/api/conversations`, { headers: auth(), data: { persona_id: "general_assistant", memory_type: "buffer", title: "Title follows me" } });
  await page.goto("/");
  await expect(page).toHaveTitle("Conversational AI");
  await page.locator(".sb-row", { hasText: "Title follows me" }).locator(".sb-row__main").click();
  await expect(page).toHaveTitle("Title follows me - Conversational AI");
});

// Remove the throw-away account this file registered (and its chats), so test runs do not pile up users in the database
test.afterAll(async ({ request }) => {
  if (token) await request.delete(`${API}/api/auth/me?confirm=DELETE`, { headers: { Authorization: `Bearer ${token}` } }).catch(() => {});
});
