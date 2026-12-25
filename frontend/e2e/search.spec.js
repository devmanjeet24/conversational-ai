import { expect, test } from "@playwright/test";

// Searching inside messages from the command palette (Ctrl+K). Needs the backend on :8000 (throw-away account).
// Messages can only be created by a real AI turn, so the chat's messages and the /api/search answer are mocked here;
// the real search (scoping, wildcards, limits) is covered by backend/tests/test_search.py.
const API = "http://localhost:8000";
let token = "";
let convId = "";
const NOW = new Date().toISOString();
const msg = (i, content) => ({ id: `m-${i}`, conversation_id: convId, role: i % 2 ? "user" : "assistant", content, token_count: 5, created_at: NOW });
const hit = (i, snippet) => ({ message_id: `m-${i}`, conversation_id: convId, conversation_title: "Falcon chat", is_archived: false, role: "user", snippet, created_at: NOW });

test.beforeAll(async ({ request }) => {
  const r = await request.post(`${API}/api/auth/register`, { data: { email: `e2e-search-${Date.now()}-${Math.random().toString(36).slice(2, 8)}@example.com`, password: "E2eSearch#2026", name: "E2E Search" } });
  token = (await r.json()).access_token;
  const c = await request.post(`${API}/api/conversations`, { headers: { Authorization: `Bearer ${token}` }, data: { title: "Falcon chat" } });
  convId = (await c.json()).id;
});
test.afterAll(async ({ request }) => {
  if (token) await request.delete(`${API}/api/auth/me?confirm=DELETE`, { headers: { Authorization: `Bearer ${token}` } }).catch(() => {});
});

let searchCalls = [];
test.beforeEach(async ({ page }) => {
  searchCalls = [];
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.addInitScript((t) => localStorage.setItem("cai_token", t), token);
  // 40 messages; the one we search for is near the top, so opening the chat (which sits at the bottom) does not show it
  await page.route(`**/api/conversations/${convId}`, async (route) => {
    if (route.request().method() !== "GET") return route.continue();
    const res = await route.fetch();
    const body = await res.json();
    body.messages = Array.from({ length: 40 }, (_, i) => msg(i + 1, i === 2 ? "The Falcon launch plan is ready for review." : `Filler message number ${i + 1}, nothing to see here.`));
    await route.fulfill({ response: res, json: body });
  });
  await page.route("**/api/search?*", async (route) => {
    const q = new URL(route.request().url()).searchParams.get("q") || "";
    searchCalls.push(q);
    const hits = q.toLowerCase().includes("falcon") ? [hit(3, "...The Falcon launch plan is ready for review.")] : [];
    await route.fulfill({ json: hits });
  });
});

const palette = (page) => page.locator("dialog.palette");
async function openPaletteAndType(page, text) {
  await page.goto("/");
  await expect(page.locator(".sb-row", { hasText: "Falcon chat" })).toBeVisible();
  await page.keyboard.press("Control+k");
  await expect(palette(page).getByRole("combobox")).toBeFocused();
  await page.keyboard.type(text);
}

test("a message that matches shows under Messages with the words highlighted and the chat it is in", async ({ page }) => {
  await openPaletteAndType(page, "falcon");
  const group = palette(page).getByRole("group", { name: "Messages" });
  await expect(group).toBeVisible();
  const row = group.getByRole("option").first();
  await expect(row).toContainText("The Falcon launch plan is ready for review.");
  await expect(row).toContainText("Falcon chat");
  await expect(row.locator("mark").first()).toHaveText("Falcon");
  // chat titles still match too
  await expect(palette(page).getByRole("group", { name: "Chats" })).toBeVisible();
});

test("picking a message opens its chat, scrolls to the message and highlights it", async ({ page }) => {
  await openPaletteAndType(page, "falcon");
  await palette(page).getByRole("group", { name: "Messages" }).getByRole("option").first().click();
  await expect(page.getByLabel("Chat title")).toHaveValue("Falcon chat");
  expect(new URL(page.url()).pathname).toBe(`/c/${convId}`);
  const target = page.locator('[data-message-id="m-3"]');
  await expect(target).toHaveAttribute("data-found", "");
  await expect(target).toBeInViewport();
  await expect(page.locator('[data-message-id="m-40"]')).not.toBeInViewport(); // it did not just stay at the bottom
  await expect(target).not.toHaveAttribute("data-found", "", { timeout: 6000 }); // the highlight fades away
});

test("picking a message of the chat that is already open scrolls to it", async ({ page }) => {
  await page.goto("/");
  await page.locator(".sb-row", { hasText: "Falcon chat" }).locator(".sb-row__main").click();
  await expect(page.getByLabel("Chat title")).toHaveValue("Falcon chat");
  await expect(page.locator('[data-message-id="m-40"]')).toBeInViewport();
  await page.keyboard.press("Control+k");
  await expect(palette(page).getByRole("combobox")).toBeFocused();
  await page.keyboard.type("falcon");
  await palette(page).getByRole("group", { name: "Messages" }).getByRole("option").first().click();
  await expect(page.locator('[data-message-id="m-3"]')).toBeInViewport();
  await expect(page.locator('[data-message-id="m-3"]')).toHaveAttribute("data-found", "");
});

test("one letter does not search messages; nothing found says so", async ({ page }) => {
  await openPaletteAndType(page, "f");
  await page.waitForTimeout(500);
  expect(searchCalls).toEqual([]);
  await page.keyboard.type("zzzqq");
  await expect(palette(page).getByText("No chats or messages match your search")).toBeVisible();
  expect(searchCalls).toEqual(["fzzzqq"]);
});

test("if message search fails, chat results still show", async ({ page }) => {
  await page.route("**/api/search?*", (route) => route.abort());
  await openPaletteAndType(page, "falcon");
  await expect(palette(page).getByRole("group", { name: "Chats" })).toBeVisible();
  await expect(palette(page).getByRole("group", { name: "Messages" })).toHaveCount(0);
});

test("keyboard: arrows reach the message and Enter opens it", async ({ page }) => {
  await openPaletteAndType(page, "falcon");
  const options = palette(page).getByRole("option");
  await expect(options).toHaveCount(2); // the chat, then the message
  await page.keyboard.press("ArrowDown");
  await expect(options.nth(1)).toHaveAttribute("aria-selected", "true");
  await page.keyboard.press("Enter");
  await expect(page.locator('[data-message-id="m-3"]')).toHaveAttribute("data-found", "");
});
