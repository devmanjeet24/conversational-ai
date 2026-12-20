import { expect, test } from "@playwright/test";

// Sidebar, chat list and command palette. Needs the backend on :8000 (registers a throw-away account); skipped if it is down.
const API = "http://localhost:8000";
let token = "";
const auth = () => ({ Authorization: `Bearer ${token}` });
const TITLES = ["Alpha planning", "Bravo budget", "Charlie notes", "Delta recipes"];

test.beforeAll(async ({ request }) => {
  const email = `e2e-sidebar-${Date.now()}@example.com`;
  try {
    const r = await request.post(`${API}/api/auth/register`, { data: { email, password: "E2eSidebar#2026", name: "E2E Sidebar" } });
    token = (await r.json()).access_token || "";
    for (const title of TITLES) await request.post(`${API}/api/conversations`, { headers: auth(), data: { persona_id: "general_assistant", memory_type: "buffer", title } });
  } catch {
    token = "";
  }
});

test.beforeEach(async ({ page }) => {
  test.skip(!token, "backend not reachable on :8000");
  await page.addInitScript((t) => { if (!sessionStorage.getItem("seeded")) { localStorage.setItem("cai_token", t); sessionStorage.setItem("seeded", "1"); } }, token);
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.goto("/");
  await page.waitForSelector(".sb-row");
});

const row = (page, t) => page.locator(".sb-row", { hasText: t });
const more = (page, t) => row(page, t).getByRole("button", { name: /More actions/ });
// The actions only show on hover / focus, so hover the row first (a real user does the same)
const openMore = async (page, t) => { await row(page, t).hover(); await more(page, t).click(); };
const live = async (request, title) => ((await (await request.get(`${API}/api/conversations?archived=false`, { headers: auth() })).json()).some((c) => c.title === title));

test("header: no persona or memory dropdowns, real shortcut hint, options popover", async ({ page }) => {
  await expect(page.locator(".sb select")).toHaveCount(0);
  await expect(page.locator(".sb-new__main")).toContainText("New chat");
  await expect(page.locator(".sb-new__main .kbd")).toHaveText(/O$/);
  expect(await page.locator(".sb-new__main").evaluate((e) => e.getBoundingClientRect().height)).toBe(36);
  await page.getByRole("button", { name: /New chat options/ }).click();
  await expect(page.getByRole("menuitemradio", { name: "General Assistant" })).toBeVisible();
  await expect(page.getByRole("menuitemradio", { name: "Hybrid" })).toHaveAttribute("aria-checked", "true"); // General Assistant recommends Hybrid
  await page.keyboard.press("Escape");
  await expect(page.getByRole("menuitemradio", { name: "Hybrid" })).toBeHidden();
});

test("list: grouped with a sticky 28px label, 36px rows", async ({ page }) => {
  await expect(page.locator(".sb-group__label").first()).toHaveText("Today");
  expect(await page.locator(".sb-group__label").first().evaluate((e) => e.getBoundingClientRect().height)).toBe(28);
  expect(await row(page, "Alpha").locator(".sb-row__inner").evaluate((e) => e.getBoundingClientRect().height)).toBe(36);
  await expect(row(page, "Alpha").locator(".conv-meta")).toHaveCount(0); // the secondary line lives in the hint
  // the hint is invisible at rest (a closed popover with display:flex used to leave an empty pill on screen) and opens on hover
  await expect(page.locator(".sb-hint")).toBeHidden();
  await row(page, "Alpha").hover();
  await expect(page.locator(".sb-hint")).toBeVisible();
  await expect(page.locator(".sb-hint__meta")).toContainText("Buffer memory"); // the dot has no words of its own, so the hint names the mode
});

test("rename inline: Esc cancels, Enter saves", async ({ page, request }) => {
  await openMore(page, "Charlie");
  await page.getByRole("menuitem", { name: "Rename" }).click();
  await page.keyboard.type("nope");
  await page.keyboard.press("Escape");
  await expect(row(page, "Charlie notes")).toHaveCount(1);
  await openMore(page, "Charlie");
  await page.getByRole("menuitem", { name: "Rename" }).click();
  await page.keyboard.press("ControlOrMeta+a");
  await page.keyboard.type("Charlie renamed");
  await page.keyboard.press("Enter");
  await expect(row(page, "Charlie renamed")).toHaveCount(1);
  await expect.poll(() => live(request, "Charlie renamed")).toBe(true);
});

test("pin moves the row into the Pinned group", async ({ page }) => {
  await row(page, "Bravo").hover();
  await row(page, "Bravo").getByRole("button", { name: /^Pin / }).click();
  await expect(page.locator(".sb-group").first().locator(".sb-group__label")).toHaveText("Pinned");
  await expect(page.locator(".sb-group", { hasText: "Pinned" }).locator(".sb-row", { hasText: "Bravo" })).toHaveCount(1);
});

test("delete: no confirm, toast with Undo, request only after it expires", async ({ page, request }) => {
  await openMore(page, "Delta");
  await page.getByRole("menuitem", { name: "Delete" }).click();
  await expect(page.locator(".toast")).toContainText("Chat deleted");
  await expect(row(page, "Delta")).toHaveAttribute("data-collapsed", "true");
  expect(await live(request, "Delta recipes")).toBe(true); // still on the server
  await page.getByRole("button", { name: "Undo" }).click();
  await expect(row(page, "Delta")).not.toHaveAttribute("data-collapsed", "true");
  await page.waitForTimeout(500);
  expect(await live(request, "Delta recipes")).toBe(true);

  await openMore(page, "Delta");
  await page.getByRole("menuitem", { name: "Delete" }).click();
  await expect.poll(() => live(request, "Delta recipes"), { timeout: 12000 }).toBe(false);
  await expect(row(page, "Delta")).toHaveCount(0);
});

test("palette: Ctrl+K, search, Enter opens the chat, Esc closes", async ({ page }) => {
  await page.keyboard.press("Control+k");
  const d = page.locator("dialog.palette");
  await expect(d).toBeVisible();
  await expect(d.getByRole("combobox")).toBeFocused();
  await expect(d.locator('[role="option"]').first()).toHaveAttribute("aria-selected", "true");
  await page.keyboard.type("alpha");
  await expect(d.locator('[role="option"]').first()).toContainText("Alpha planning");
  await expect(d.locator("mark").first()).toHaveText("Alpha");
  await page.keyboard.press("Enter");
  await expect(d).toBeHidden();
  await expect(page.getByLabel("Chat title")).toHaveValue("Alpha planning");
  await page.keyboard.press("Control+k");
  await expect(d).toBeVisible();
  await expect(d.getByRole("combobox")).toBeFocused(); // the input mounts a moment after the dialog opens
  await page.keyboard.type("zzzqq");
  await expect(d.getByText("No chats or messages match your search")).toBeVisible();
  await d.getByRole("button", { name: "Clear" }).click();
  await expect(d.getByRole("combobox")).toHaveValue("");
  await page.keyboard.press("Escape");
  await expect(d).toBeHidden();
});

test("account menu opens upward and holds Settings, Theme, shortcuts, Log out", async ({ page }) => {
  await page.locator(".sb-user").click();
  const menu = page.getByRole("menu", { name: "Account" });
  await expect(menu).toBeVisible();
  for (const n of ["Settings", "Keyboard shortcuts", "Log out"]) await expect(menu.getByRole("menuitem", { name: n })).toBeVisible();
  await expect(menu.getByRole("menuitemradio")).toHaveCount(3);
  const up = await page.evaluate(() => document.querySelector('[role="menu"][aria-label="Account"]').getBoundingClientRect().bottom <= document.querySelector(".sb-user").getBoundingClientRect().top + 1);
  expect(up).toBe(true);
});

// Remove the throw-away account this file registered (and its chats), so test runs do not pile up users in the database
test.afterAll(async ({ request }) => {
  if (token) await request.delete(`${API}/api/auth/me?confirm=DELETE`, { headers: { Authorization: `Bearer ${token}` } }).catch(() => {});
});
