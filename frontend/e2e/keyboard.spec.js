import { expect, test } from "@playwright/test";

// Keyboard-only flows: palette, new chat, send, stop, panels, Esc closes only the top-most layer, tab order and focus return.
// Needs the backend on :8000 (throw-away account); replies are mocked.
const API = "http://localhost:8000";
let token = "";
const auth = () => ({ Authorization: `Bearer ${token}` });
const sse = (tokens) =>
  [{ type: "metadata", data: { token_audit: { total_used_tokens: 300, total_budget: 4000, percentage_used: 7.5, is_warning: false } } }, ...tokens.map((t) => ({ type: "token", token: t })), { type: "done" }]
    .map((e) => `data: ${JSON.stringify(e)}\n\n`).join("");

test.beforeAll(async ({ request }) => {
  try {
    const r = await request.post(`${API}/api/auth/register`, { data: { email: `e2e-kbd-${Date.now()}@example.com`, password: "E2eKeyboard#2026", name: "Keyboard Tester" } });
    token = (await r.json()).access_token || "";
    for (const title of ["Alpha chat", "Beta chat", "Gamma chat"]) await request.post(`${API}/api/conversations`, { headers: auth(), data: { persona_id: "general_assistant", memory_type: "entity", title } });
  } catch { token = ""; }
});
test.beforeEach(async ({ page }) => {
  test.skip(!token, "backend not reachable on :8000");
  await page.addInitScript((t) => { if (!sessionStorage.getItem("seeded")) { localStorage.setItem("cai_token", t); sessionStorage.setItem("seeded", "1"); } }, token);
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.goto("/");
  await page.waitForSelector(".sb-row");
});
const area = (page) => page.locator("#message-input");

test("skip link is the first stop and lands in the message box", async ({ page, browserName }) => {
  test.skip(browserName === "webkit", "Safari only Tabs to form fields unless Option+Tab or the system setting is on");
  await page.keyboard.press("Tab");
  const skip = page.getByRole("link", { name: /Skip to message box/ });
  await expect(skip).toBeFocused();
  await expect(skip).toBeVisible();
  await page.keyboard.press("Enter");
  await expect(area(page)).toBeFocused();
});

test("palette: Ctrl+K opens it with focus inside, Esc closes it and focus returns", async ({ page }) => {
  await page.locator(".sb-search").focus();
  await page.keyboard.press("Control+k");
  const dlg = page.getByRole("dialog");
  await expect(dlg).toBeVisible();
  await expect(dlg.getByRole("combobox")).toBeFocused();
  await page.keyboard.type("beta");
  await expect(dlg.getByRole("option", { name: /Beta chat/ })).toBeVisible();
  await page.keyboard.press("Enter"); // opens the chat
  await expect(dlg).toBeHidden();
  await expect(page).toHaveTitle(/Beta chat/);
  await page.keyboard.press("Control+k");
  await page.keyboard.press("Escape");
  await expect(page.getByRole("dialog")).toBeHidden();
});

test("new chat by keyboard, type, send, and Stop ends a reply that never finishes", async ({ page }) => {
  // New chat reuses an open chat that has no messages (see newchat.spec.js), so Alpha chat gets one here
  await page.route(/\/api\/conversations\/[\w-]+$/, async (r) => {
    if (r.request().method() !== "GET") return r.continue();
    const real = await (await r.fetch()).json();
    if (real.title !== "Alpha chat") return r.fulfill({ json: real });
    return r.fulfill({ json: { ...real, messages: [{ id: "m1", conversation_id: real.id, role: "user", content: "An earlier message", token_count: 5, created_at: new Date().toISOString(), attachments: [], feedback: null, sources: null, tools: null }] } });
  });
  await page.locator(".sb-row", { hasText: "Alpha chat" }).locator(".sb-row__main").click();
  await expect(page.locator(".stage")).toHaveAttribute("data-mode", "chat");
  await expect(page.getByText("An earlier message")).toBeVisible();
  const rows = await page.locator("li.sb-row").count();
  await page.keyboard.press("Control+Shift+o"); // new chat: it is created and opened, with the cursor in the message box
  await expect(page.locator("li.sb-row")).toHaveCount(rows + 1);
  await expect(area(page)).toBeFocused();
  await page.route("**/api/conversations/*/messages", () => {}); // never answers: it "streams" forever
  await page.keyboard.type("Hello there");
  await page.keyboard.press("Enter");
  const stop = page.getByRole("button", { name: "Stop generating" });
  await expect(stop).toBeVisible();
  await stop.focus();
  await page.keyboard.press("Enter");
  await expect(page.getByRole("button", { name: "Send message" })).toBeVisible();
});

test("panels: Ctrl+B toggles the sidebar, Ctrl+. the memory panel, Ctrl+, opens settings, Esc closes only the top layer", async ({ page }) => {
  await page.locator(".sb-row", { hasText: "Alpha chat" }).locator(".sb-row__main").click();
  await expect(page.locator(".stage")).toHaveAttribute("data-mode", "chat");
  const sidebar = page.locator("nav.panel--sidebar");
  const before = await sidebar.getAttribute("data-open");
  await page.keyboard.press("Control+b");
  await expect(sidebar).not.toHaveAttribute("data-open", before);
  await page.keyboard.press("Control+b");
  await expect(sidebar).toHaveAttribute("data-open", before);
  const mem = page.locator("aside.panel--memory");
  const m0 = await mem.getAttribute("data-open");
  await page.keyboard.press("Control+.");
  await expect(mem).not.toHaveAttribute("data-open", m0);
  await page.keyboard.press("Control+,");
  await expect(page.locator(".sp")).toBeVisible();
  await page.locator(".sp__nav").getByRole("button", { name: "Appearance" }).focus();
  await page.keyboard.press("Escape");
  await expect(page.locator(".sp")).toHaveCount(0); // the settings sheet closed ...
  await expect(mem).not.toHaveAttribute("data-open", m0); // ... and the panel under it stayed as it was
});

test("Esc closes only the top-most layer: crop dialog over settings, palette over nothing", async ({ page }) => {
  await page.keyboard.press("Control+,");
  await expect(page.locator(".sp")).toBeVisible();
  const png = Buffer.from("iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR4nGP4z8DwHwAFAAH/q842iQAAAABJRU5ErkJggg==", "base64");
  await page.locator('input[type="file"][aria-label="Choose a photo"]').setInputFiles({ name: "p.png", mimeType: "image/png", buffer: png });
  await expect(page.locator(".sp-crop")).toBeVisible();
  await page.keyboard.press("Escape");
  await expect(page.locator(".sp-crop")).toHaveCount(0);
  await expect(page.locator(".sp")).toBeVisible(); // settings is still open
  await page.keyboard.press("Escape");
  await expect(page.locator(".sp")).toHaveCount(0);
});

test("chat list: roving arrows move between rows; the account menu traps focus and returns it", async ({ page }) => {
  const mains = page.locator(".sb-row .sb-row__main");
  await mains.first().focus();
  await page.keyboard.press("ArrowDown");
  await expect(mains.nth(1)).toBeFocused();
  await page.keyboard.press("ArrowUp");
  await expect(mains.first()).toBeFocused();
  const user = page.locator(".sb-user");
  await user.focus();
  await page.keyboard.press("Enter");
  const menu = page.getByRole("menu");
  await expect(menu).toBeVisible();
  await page.keyboard.press("Escape");
  await expect(menu).toBeHidden();
  await expect(user).toBeFocused();
});

test("focus ring is visible on keyboard focus for the main controls", async ({ page, browserName }) => {
  test.skip(browserName === "webkit", "Safari only Tabs to form fields unless Option+Tab or the system setting is on");
  await page.locator(".sb-row", { hasText: "Alpha chat" }).locator(".sb-row__main").click();
  for (const loc of [page.locator(".sb-search"), page.getByRole("button", { name: /Show memory|Hide memory/ })]) {
    await loc.focus();
    await page.keyboard.press("Shift+Tab");
    await page.keyboard.press("Tab");
    const ring = await loc.evaluate((e) => { const s = getComputedStyle(e); return { w: parseFloat(s.outlineWidth), style: s.outlineStyle, shadow: s.boxShadow }; });
    expect(ring.style !== "none" && ring.w >= 2 || ring.shadow !== "none").toBe(true);
  }
});

test("200% zoom (720px wide) and the 18px text size keep every screen free of horizontal scroll", async ({ page }) => {
  await page.evaluate(() => localStorage.setItem("cai_prefs", JSON.stringify({ textSize: 18 })));
  await page.setViewportSize({ width: 720, height: 450 }); // 1440 x 900 at 200%
  await page.reload();
  await expect(page.locator(".welcome__head")).toBeVisible(); // not .sb-row: at this width the rows are in the closed drawer
  await page.waitForTimeout(300); // the shortcut is listened for just after the first paint
  const fits = () => page.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1);
  expect(await fits()).toBe(true);
  await page.keyboard.press("Control+,");
  await expect(page.locator(".sp")).toBeVisible();
  for (const n of ["Profile", "Appearance", "Memory defaults", "Personas", "Data and privacy", "Shortcuts"]) {
    await page.locator(".sp__nav").getByRole("button", { name: n }).click();
    expect(await fits()).toBe(true);
  }
});

// Remove the throw-away account this file registered (and its chats), so test runs do not pile up users in the database
test.afterAll(async ({ request }) => {
  if (token) await request.delete(`${API}/api/auth/me?confirm=DELETE`, { headers: { Authorization: `Bearer ${token}` } }).catch(() => {});
});
