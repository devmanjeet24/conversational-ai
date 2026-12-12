import { expect, test } from "@playwright/test";

// Empty state: greeting, chips, memory cards, recent chats, first-run hint. Needs the backend on :8000 (registers a throw-away account).
const API = "http://localhost:8000";
let token = "";

test.beforeAll(async ({ request }) => {
  try {
    const r = await request.post(`${API}/api/auth/register`, { data: { email: `e2e-welcome-${Date.now()}@example.com`, password: "E2eWelcome#2026", name: "Ada Lovelace" } });
    token = (await r.json()).access_token || "";
    await request.post(`${API}/api/conversations`, { headers: { Authorization: `Bearer ${token}` }, data: { persona_id: "general_assistant", memory_type: "buffer", title: "Older chat" } });
  } catch {
    token = "";
  }
});

test.beforeEach(async ({ page }) => {
  test.skip(!token, "backend not reachable on :8000");
  await page.addInitScript((t) => { if (!sessionStorage.getItem("seeded")) { localStorage.setItem("cai_token", t); sessionStorage.setItem("seeded", "1"); } }, token);
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.goto("/");
  await page.waitForSelector(".welcome__head");
});

test("greeting uses the first name in italic; no emoji", async ({ page }) => {
  await expect(page.locator(".welcome__head h2")).toHaveAttribute("aria-label", /^Good (morning|afternoon|evening), Ada\.$/);
  await expect(page.locator(".welcome__head h2 em")).toHaveText("Ada.");
  await expect(page.locator(".welcome__head")).not.toContainText("👋");
});

test("a chip fills the box and does not send", async ({ page }) => {
  await page.locator(".wl-chip").first().click();
  await expect(page.locator("#message-input")).not.toHaveValue("");
  await expect(page.locator(".stage")).toHaveAttribute("data-mode", "welcome");
});

test("memory cards: one selected, the ring follows, arrow keys move it", async ({ page }) => {
  const kg = page.locator('.mem-card[data-id="kg"]');
  await expect(page.locator('.mem-card[aria-checked="true"]')).toHaveCount(1);
  await kg.click();
  await expect(kg).toHaveAttribute("aria-checked", "true");
  const left = await kg.evaluate((el) => el.offsetLeft);
  await expect.poll(() => page.locator(".mem-ring").evaluate((el) => el.style.transform)).toContain(`${left}px`);
  await kg.press("ArrowLeft");
  await expect(page.locator('.mem-card[data-id="entity"]')).toHaveAttribute("aria-checked", "true");
});

test("recent chats are listed and open the chat", async ({ page }) => {
  await page.locator(".wl-row", { hasText: "Older chat" }).click();
  await expect(page.locator(".stage")).toHaveAttribute("data-mode", "chat");
});

test("first-run hint shows beside the memory toggle once, and stays dismissed", async ({ page }) => {
  await page.locator(".wl-row", { hasText: "Older chat" }).click();
  await expect(page.locator(".tb-hint")).toHaveText(/Memory lives here\./);
  await page.getByRole("button", { name: "Dismiss hint" }).click();
  await expect(page.locator(".tb-hint")).toHaveCount(0);
  await page.reload();
  await page.locator(".sb-row .sb-row__main").first().click();
  await expect(page.locator(".stage")).toHaveAttribute("data-mode", "chat");
  await expect(page.locator(".tb-hint")).toHaveCount(0);
});

test("390px: single column, no horizontal scroll", async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await expect(page.locator(".mem-cards")).toHaveCSS("grid-template-columns", /^\d+(\.\d+)?px$/);
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
});

// Remove the throw-away account this file registered (and its chats), so test runs do not pile up users in the database
test.afterAll(async ({ request }) => {
  if (token) await request.delete(`${API}/api/auth/me?confirm=DELETE`, { headers: { Authorization: `Bearer ${token}` } }).catch(() => {});
});
