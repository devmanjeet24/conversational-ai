import { expect, test } from "@playwright/test";

// App shell. Needs the backend on :8000 (a throw-away account is registered through the API); skipped if it is down.
const API = "http://localhost:8000";
let token = "";

test.beforeAll(async ({ request }) => {
  const email = `e2e-shell-${Date.now()}@example.com`;
  try {
    const r = await request.post(`${API}/api/auth/register`, { data: { email, password: "E2eShell#2026", name: "E2E Shell" } });
    token = (await r.json()).access_token || "";
    if (token) await request.post(`${API}/api/conversations`, { headers: { Authorization: `Bearer ${token}` }, data: { persona_id: "general_assistant", memory_type: "buffer", title: "E2E chat" } });
  } catch {
    token = "";
  }
});

test.beforeEach(async ({ page }) => {
  test.skip(!token, "backend not reachable on :8000");
  await page.addInitScript((t) => { if (!sessionStorage.getItem("seeded")) { localStorage.setItem("cai_token", t); sessionStorage.setItem("seeded", "1"); } }, token);
  await page.goto("/");
  await page.evaluate(() => { for (const k of Object.keys(localStorage)) if (k.startsWith("shell:")) localStorage.removeItem(k); });
});

const openChat = async (page) => {
  await page.reload();
  await page.locator(".conv", { hasText: "E2E chat" }).first().click({ timeout: 20000 });
  await expect(page.locator("#message-input")).toBeEnabled({ timeout: 20000 });
};

test("desktop: landmarks, resize by keyboard persists, Ctrl+B collapses to a rail that persists", async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  await openChat(page);
  await expect(page.getByRole("navigation", { name: "Chats" })).toBeVisible();
  await expect(page.getByRole("main")).toBeVisible();
  await expect(page.getByRole("complementary", { name: "Memory" })).toBeVisible();
  const handle = page.getByRole("separator", { name: "Resize sidebar" });
  await handle.focus();
  await page.keyboard.press("ArrowRight");
  expect(await page.evaluate(() => localStorage.getItem("shell:sidebar-w"))).toBe("296");
  await handle.dblclick();
  expect(await page.evaluate(() => localStorage.getItem("shell:sidebar-w"))).toBe("280");
  await page.keyboard.press("Control+b");
  await expect(page.locator(".shell")).toHaveAttribute("data-rail", "true");
  await page.reload();
  await expect(page.locator(".shell")).toHaveAttribute("data-rail", "true");
  await page.getByRole("button", { name: "Expand sidebar" }).click();
  await expect(page.locator(".shell")).not.toHaveAttribute("data-rail", "true");
});

test("narrow: sidebar is a drawer, Esc closes it and focus returns to the menu button", async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await page.reload();
  const toggle = page.locator(".side-toggle");
  await expect(page.locator(".panel--sidebar")).toBeHidden();
  await toggle.click();
  await expect(page.locator(".panel--sidebar")).toBeVisible();
  expect(await page.evaluate(() => document.querySelector("main").hasAttribute("inert"))).toBe(true);
  await page.keyboard.press("Escape");
  await expect(page.locator(".panel--sidebar")).toBeHidden();
  await expect(toggle).toBeFocused();
  expect(await page.evaluate(() => document.querySelector("main").hasAttribute("inert"))).toBe(false);
});

test("mid width: memory is a sheet, Ctrl+. opens it, the scrim closes it", async ({ page }) => {
  await page.setViewportSize({ width: 1100, height: 800 }); // sidebar still a column (>= 1024), memory already a sheet (< 1200)
  await openChat(page);
  await expect(page.locator(".panel--memory")).toBeHidden();
  await page.keyboard.press("Control+.");
  await expect(page.locator(".panel--memory")).toBeVisible();
  await page.mouse.click(120, 500);
  await expect(page.locator(".panel--memory")).toBeHidden();
});

// Remove the throw-away account this file registered (and its chats), so test runs do not pile up users in the database
test.afterAll(async ({ request }) => {
  if (token) await request.delete(`${API}/api/auth/me?confirm=DELETE`, { headers: { Authorization: `Bearer ${token}` } }).catch(() => {});
});
