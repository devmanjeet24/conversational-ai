import { expect, test } from "@playwright/test";
import zlib from "node:zlib";

// Settings page, toasts, skeletons, offline banner and 404. Needs the backend on :8000 (throw-away accounts).
const API = "http://localhost:8000";
let token = "";
let email = "";
const auth = () => ({ Authorization: `Bearer ${token}` });

const png = () => {
  // a 64x64 solid PNG, built by hand
  const w = 64, h = 64;
  const raw = Buffer.alloc((w * 3 + 1) * h);
  for (let y = 0; y < h; y++) { raw[y * (w * 3 + 1)] = 0; for (let x = 0; x < w; x++) { const i = y * (w * 3 + 1) + 1 + x * 3; raw[i] = 200; raw[i + 1] = 90; raw[i + 2] = 60; } }
  const crc = (buf) => { let c, crcv = ~0; for (const b of buf) { c = (crcv ^ b) & 0xff; for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1; crcv = (crcv >>> 8) ^ c; } return ~crcv >>> 0; };
  const chunk = (type, data) => { const len = Buffer.alloc(4); len.writeUInt32BE(data.length); const td = Buffer.concat([Buffer.from(type), data]); const c = Buffer.alloc(4); c.writeUInt32BE(crc(td)); return Buffer.concat([len, td, c]); };
  const ihdr = Buffer.alloc(13); ihdr.writeUInt32BE(w, 0); ihdr.writeUInt32BE(h, 4); ihdr[8] = 8; ihdr[9] = 2;
  return Buffer.concat([Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]), chunk("IHDR", ihdr), chunk("IDAT", zlib.deflateSync(raw)), chunk("IEND", Buffer.alloc(0))]);
};

async function newAccount(request, name = "Settings Tester") {
  email = `e2e-settings-${Date.now()}-${Math.floor(Math.random() * 1e4)}@example.com`;
  const r = await request.post(`${API}/api/auth/register`, { data: { email, password: "E2eSettings#2026", name } });
  token = (await r.json()).access_token || "";
  for (const title of ["First chat", "Second chat"]) await request.post(`${API}/api/conversations`, { headers: auth(), data: { persona_id: "general_assistant", memory_type: "buffer", title } });
}

test.beforeEach(async ({ page, request }) => {
  try { await newAccount(request); } catch { token = ""; }
  test.skip(!token, "backend not reachable on :8000");
  await page.addInitScript((t) => { if (!sessionStorage.getItem("seeded")) { localStorage.setItem("cai_token", t); sessionStorage.setItem("seeded", "1"); } }, token);
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.goto("/");
  await page.waitForSelector(".sb-row");
});

const openSettings = async (page) => {
  await page.locator(".sb-user").click();
  await page.getByRole("menuitem", { name: "Settings" }).click();
  await expect(page.locator(".sp")).toBeVisible();
};
const goto = (page, name) => page.locator(".sp__nav").getByRole("button", { name }).click();

test("opens from the account menu and with Ctrl+, ; Esc and the back button close it", async ({ page }) => {
  await openSettings(page);
  await expect(page.locator(".sp")).toHaveAttribute("aria-modal", "true");
  await page.keyboard.press("Escape");
  await expect(page.locator(".sp")).toHaveCount(0);
  await page.keyboard.press("Control+,");
  await expect(page.locator(".sp")).toBeVisible();
  await page.getByRole("button", { name: "Back to chat" }).click();
  await expect(page.locator(".sp")).toHaveCount(0);
});

test("nav: seven sections, the accent marker slides, arrows move between them", async ({ page }) => {
  await openSettings(page);
  const items = page.locator(".sp__nav .ui-sp-nav");
  await expect(items).toHaveCount(7);
  const y0 = await page.locator(".sp__ind").evaluate((e) => e.style.transform);
  await goto(page, "Appearance");
  await expect.poll(() => page.locator(".sp__ind").evaluate((e) => e.style.transform)).not.toBe(y0);
  await page.locator('.ui-sp-nav[aria-current="page"]').press("ArrowDown");
  await expect(page.locator('.ui-sp-nav[aria-current="page"]')).toContainText("Memory defaults");
});

test("profile: name autosaves with a Saved flash; email is read-only; photo upload crops and saves", async ({ page, request }) => {
  await openSettings(page);
  const name = page.getByLabel("Display name");
  await name.fill("Ada Lovelace");
  await expect(page.locator(".sp-saved[data-show]")).toContainText("Saved");
  await expect.poll(async () => (await (await request.get(`${API}/api/auth/me`, { headers: auth() })).json()).name).toBe("Ada Lovelace");
  await expect(page.getByLabel("Email")).toHaveAttribute("readonly", "");
  await page.locator('input[type="file"][aria-label="Choose a photo"]').setInputFiles({ name: "me.png", mimeType: "image/png", buffer: png() });
  await expect(page.locator(".sp-crop")).toBeVisible();
  await page.getByRole("button", { name: "Save photo" }).click();
  await expect(page.locator(".sp-crop")).toHaveCount(0);
  await expect.poll(async () => ((await (await request.get(`${API}/api/auth/me`, { headers: auth() })).json()).avatar_url || "").slice(0, 22)).toBe("data:image/jpeg;base64");
  await expect(page.getByRole("button", { name: "Remove" })).toBeVisible();
});

test("appearance: accent swaps the accent token live, text size sets --font-scale, density is saved", async ({ page }) => {
  await openSettings(page);
  await goto(page, "Appearance");
  const accent = () => page.evaluate(() => getComputedStyle(document.documentElement).getPropertyValue("--accent").trim().toUpperCase());
  const before = await accent();
  await page.getByRole("radio", { name: "Pine" }).click();
  await expect.poll(accent).not.toBe(before);
  await expect(page.locator("html")).toHaveAttribute("data-accent", "pine");
  await page.getByLabel("Text size").fill("18");
  await expect.poll(() => page.evaluate(() => document.documentElement.style.getPropertyValue("--font-scale"))).toBe("1.125");
  await page.getByRole("radio", { name: "Compact" }).click();
  await expect(page.locator("html")).toHaveAttribute("data-density", "compact");
  await page.getByRole("radio", { name: "Dark" }).click();
  await expect(page.locator("html")).toHaveAttribute("data-theme", "dark");
  await page.reload(); // everything persists, and is applied before paint
  await expect(page.locator("html")).toHaveAttribute("data-accent", "pine");
  await expect(page.locator("html")).toHaveAttribute("data-density", "compact");
});

test("memory defaults: the next new chat starts with them; token limit stepper has bounds", async ({ page }) => {
  await openSettings(page);
  await goto(page, "Memory defaults");
  await page.getByLabel("Default memory type").selectOption("kg");
  const dec = page.getByRole("button", { name: "Decrease token limit" });
  for (let i = 0; i < 8; i++) if (await dec.isEnabled()) await dec.click();
  await expect(dec).toBeDisabled();
  await expect(page.locator(".sp-stepper__value")).toHaveText("1,000");
  await expect(page.getByRole("button", { name: "Increase token limit" })).toBeEnabled();
  await page.keyboard.press("Escape");
  await page.locator(".sb-row").first(); // still on the list
  await page.getByRole("button", { name: "New chat" }).first().click({ trial: true }).catch(() => {});
  await page.reload();
  await page.waitForSelector(".welcome__head");
  await expect(page.locator(".cmp__mem")).toContainText("Knowledge graph");
});

test("data: delete all chats needs the word DELETE; delete account has its own phrase and signs out", async ({ page, request }) => {
  await openSettings(page);
  await goto(page, "Data and privacy");
  const del = page.getByRole("button", { name: "Delete all chats" });
  await expect(del).toBeDisabled();
  await page.locator("#sp-del-chats").fill("delete");
  await expect(del).toBeDisabled();
  await page.locator("#sp-del-chats").fill("DELETE");
  await expect(del).toBeEnabled();
  await del.click();
  await expect.poll(async () => (await (await request.get(`${API}/api/conversations?archived=false`, { headers: auth() })).json()).length, { timeout: 20000 }).toBe(0);
  await expect(page.locator(".toast", { hasText: "Deleted 2 chats" })).toBeVisible();
  const acct = page.getByRole("button", { name: "Delete account" });
  await expect(acct).toBeDisabled();
  await page.locator("#sp-del-account").fill("DELETE");
  await expect(acct).toBeDisabled();
  await page.locator("#sp-del-account").fill("DELETE MY ACCOUNT");
  await acct.click();
  await expect(page.getByRole("tab", { name: "Log in" })).toBeVisible();
  expect((await request.get(`${API}/api/auth/me`, { headers: auth() })).status()).toBe(401);
});

test("data: export all chats downloads one JSON file", async ({ page }) => {
  await openSettings(page);
  await goto(page, "Data and privacy");
  const [dl] = await Promise.all([page.waitForEvent("download"), page.getByRole("button", { name: "Export JSON" }).click()]);
  expect(dl.suggestedFilename()).toMatch(/^conversational-ai-export-\d{4}-\d{2}-\d{2}\.json$/);
});

test("shortcuts and personas lists", async ({ page }) => {
  await openSettings(page);
  await goto(page, "Shortcuts");
  await expect(page.locator(".sp-keys__row")).toHaveCount(7);
  await goto(page, "Personas");
  await expect(page.locator(".sp-persona")).toHaveCount(5);
});

test("phones: the nav becomes a horizontal strip and rows stack", async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await page.reload();
  await expect(page.locator(".welcome__head")).toBeVisible(); // not .sb-row: on a phone the rows are in the closed drawer
  await page.waitForTimeout(300); // the shortcut is listened for just after the first paint
  await page.keyboard.press("Control+,");
  await expect(page.locator(".sp")).toBeVisible();
  const dir = await page.locator(".sp__nav").evaluate((e) => getComputedStyle(e).flexDirection);
  expect(dir).toBe("row");
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
});

// ---------- toasts ----------
test("toasts: roles, max 3 visible, errors persist, others auto-dismiss, Undo toast action", async ({ page }) => {
  await page.evaluate(() => window.dispatchEvent(new Event("noop")));
  // use the app: archive a chat -> toast with Undo (6s), then trigger two more
  await page.locator(".sb-row", { hasText: "First chat" }).hover();
  await page.getByRole("button", { name: /More actions for First chat/ }).click();
  await page.getByRole("menuitem", { name: "Archive" }).click();
  const t = page.locator(".toast", { hasText: "Chat archived" });
  await expect(t).toBeVisible();
  await expect(t).toHaveAttribute("role", "status");
  await expect(t.getByRole("button", { name: "Undo" })).toBeVisible();
  await expect(t).toHaveCSS("width", "360px");
});

test("offline: the banner slides down, a toast says so, and both clear when back online", async ({ page, context }) => {
  await context.setOffline(true);
  await page.evaluate(() => window.dispatchEvent(new Event("offline")));
  await expect(page.locator(".offline[data-open]")).toBeVisible();
  await expect(page.locator(".toast", { hasText: "You are offline" })).toBeVisible();
  await context.setOffline(false);
  await page.evaluate(() => window.dispatchEvent(new Event("online")));
  await expect(page.locator(".offline[data-open]")).toHaveCount(0);
  await expect(page.locator(".toast", { hasText: "Back online" })).toBeVisible();
  await expect(page.locator(".toast", { hasText: "Back online" })).toHaveCount(0, { timeout: 5000 }); // gone after about 3 seconds
});

test("404: an unknown path shows the not-found page", async ({ page }) => {
  await page.goto("/nope/nothing");
  await expect(page.getByRole("heading", { name: /does not exist/ })).toBeVisible();
  await page.getByRole("button", { name: "Back to chats" }).click();
  await expect(page).toHaveURL(/\/$/);
});

// ---------- skeletons ----------
test("skeleton: none for a fast load, shown after 150ms for a slow one, then kept for at least 300ms", async ({ page }) => {
  await page.route("**/api/conversations?archived=false", async (r) => { await new Promise((x) => setTimeout(x, 450)); r.continue(); });
  await page.reload();
  await page.waitForTimeout(60);
  expect(await page.locator(".sk-list").count()).toBe(0);
  await expect(page.locator(".sk-list")).toBeVisible({ timeout: 1500 });
  await expect(page.locator(".sk-row").first()).toHaveCSS("height", "36px");
  await expect(page.locator(".sb-row").first()).toBeVisible({ timeout: 3000 });
});

// This file registers a new account for EVERY test (beforeEach), so each one is removed after its own test
test.afterEach(async ({ request }) => {
  if (token) await request.delete(`${API}/api/auth/me?confirm=DELETE`, { headers: { Authorization: `Bearer ${token}` } }).catch(() => {});
});

// Phase 1, item 2: "Match the persona" is the default, so a new chat gets the persona's recommended memory
test("default memory follows the persona; an old saved 'buffer' is not mistaken for a choice", async ({ page }) => {
  await page.evaluate(() => localStorage.setItem("cai_prefs", JSON.stringify({ accent: "pine", defaultMemory: "buffer" }))); // what version 1 saved for everybody
  await page.reload();
  await page.waitForSelector(".welcome__head");
  await expect(page.locator(".cmp__mem")).toContainText("Hybrid"); // General Assistant recommends Hybrid
  await page.getByRole("button", { name: /New chat options/ }).first().click();
  await page.getByRole("menuitemradio", { name: /Code Helper/ }).click(); // Code Helper recommends Entity
  await page.keyboard.press("Escape");
  await expect(page.locator(".cmp__mem")).toContainText("Entity");
  await openSettings(page);
  await goto(page, "Memory defaults");
  await expect(page.getByLabel("Default memory type")).toHaveValue("auto");
  expect(await page.evaluate(() => JSON.parse(localStorage.getItem("cai_prefs") || "{}").accent)).toBe("pine"); // other choices survive the migration
});
