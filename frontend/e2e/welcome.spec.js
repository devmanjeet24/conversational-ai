import { expect, test } from "@playwright/test";

// Home screen: greeting, suggestion cards, the memory chip, Continue cards, blank chats, first-run hint. Needs the backend on :8000 (registers a throw-away account).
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

test("greeting uses the first name in italic, capitalised; no emoji", async ({ page }) => {
  await expect(page.locator(".welcome__head h2")).toHaveAttribute("aria-label", /^Good (morning|afternoon|evening), Ada\.$/);
  await expect(page.locator(".welcome__head h2 em")).toHaveText("Ada.");
  await expect(page.locator(".welcome__head")).not.toContainText("👋");
});

test("a chip fills the box and does not send", async ({ page }) => {
  await page.locator(".wl-chip").first().click();
  await expect(page.locator("#message-input")).not.toHaveValue("");
  await expect(page.locator(".stage")).toHaveAttribute("data-mode", "welcome");
});

test("memory chip: a listbox of five, arrow keys move, Enter picks, Esc closes and gives the focus back", async ({ page }) => {
  const chip = page.locator(".cmp__mem");
  await expect(chip).toContainText("Hybrid"); // General Assistant recommends Hybrid
  await chip.click();
  const list = page.getByRole("listbox", { name: "Memory type" });
  await expect(list.getByRole("option")).toHaveCount(5);
  await expect(list.locator('[aria-selected="true"]')).toHaveCount(1);
  await expect(list.getByRole("option", { name: /Hybrid/ })).toBeFocused();
  await page.keyboard.press("ArrowUp");
  await page.keyboard.press("ArrowUp");
  await expect(list.getByRole("option", { name: /Entity/ })).toBeFocused();
  await page.keyboard.press("Escape");
  await expect(list).toBeHidden();
  await expect(chip).toBeFocused();
  await expect(chip).toContainText("Hybrid"); // Esc changes nothing
  await chip.click();
  await list.getByRole("option", { name: /Knowledge graph/ }).click();
  await expect(chip).toContainText("Knowledge graph");
  await expect(page.locator(".tb-pill--memory")).toContainText("Knowledge graph"); // the top bar shows the same choice
});

test("no big memory block in the page, and the box is above the fold at 1280x720", async ({ page }) => {
  await page.setViewportSize({ width: 1280, height: 720 });
  await expect(page.locator(".mem-cards, .mem-card")).toHaveCount(0);
  await expect(page.getByText("How should I remember this chat?")).toHaveCount(0);
  const box = await page.locator(".cmp__box").boundingBox();
  expect(box.y + box.height).toBeLessThanOrEqual(720);
  // the box and the suggestions share one column (Continue cards use it too, see the next tests)
  const lefts = await page.evaluate(() => [".cmp__box", ".welcome__chips .wl-chip"].map((s) => Math.round(document.querySelector(s)?.getBoundingClientRect().left ?? -1)));
  expect(lefts, "composer and suggestions start at the same x").toEqual([lefts[0], lefts[0]]);
});

test("the header on the home screen: persona, memory, more menu", async ({ page }) => {
  await expect(page.getByText("Select or start a chat")).toHaveCount(0);
  await expect(page.locator(".tb-pill--persona")).toContainText("General Assistant");
  await expect(page.locator(".tb-pill--memory")).toBeVisible();
  await page.getByRole("button", { name: "More", exact: true }).click();
  await expect(page.getByRole("menuitem", { name: "Settings" })).toBeVisible();
});

test("suggestions: three cards in one row, each with an icon, matching the persona", async ({ page }) => {
  const cards = page.locator(".wl-chip");
  await expect(cards).toHaveCount(3);
  await expect.poll(async () => new Set(await cards.evaluateAll((els) => els.map((e) => Math.round(e.getBoundingClientRect().top)))).size).toBe(1); // after the entrance animation
  await expect(page.locator(".wl-chip .wl-chip__ic svg")).toHaveCount(3);
  await expect(cards.first()).toContainText("Remember my project details");
});

test("Continue cards: title, last message, memory badge, entity count, time; blank chats stay out", async ({ page }) => {
  await page.route("**/api/conversations?*", async (route) => {
    const res = await route.fetch();
    const list = await res.json();
    await route.fulfill({ response: res, json: list.map((c) => (c.title === "Older chat" ? { ...c, message_count: 3, memory_type: "hybrid" } : c)) });
  });
  await page.route(/\/api\/conversations\/[^/]+$/, async (route) => {
    if (route.request().method() !== "GET") return route.continue();
    const res = await route.fetch();
    const j = await res.json();
    await route.fulfill({ response: res, json: { ...j, messages: [{ id: "m1", role: "user", content: "Planning a **Goa** trip", created_at: new Date().toISOString(), attachments: [] }] } });
  });
  await page.route("**/memory/entities", (r) => r.fulfill({ json: [{ id: 1, name: "Priya", entity_type: "person", description: "x", message_count: 1 }, { id: 2, name: "Goa", entity_type: "other", description: "y", message_count: 1 }] }));
  await page.reload();
  const card = page.locator(".wl-row", { hasText: "Older chat" });
  await expect(card.locator(".wl-row__preview")).toHaveText("You: Planning a Goa trip");
  await expect(card.locator(".wl-row__mem")).toContainText("Hybrid");
  await expect(card.locator(".wl-row__count")).toHaveText("2 entities");
  await expect(card.locator(".wl-row__time")).not.toBeEmpty();
  await expect(page.locator(".wl-row", { hasText: "New Conversation" })).toHaveCount(0);
  await expect(page.getByRole("button", { name: "View all" })).toBeVisible();
});

test("blank 'New Conversation' chats are hidden in the sidebar, and one click clears them", async ({ page, request }) => {
  const live = async () => (await (await request.get(`${API}/api/conversations?archived=false`, { headers: { Authorization: `Bearer ${token}` } })).json()).filter((c) => c.title === "New Conversation").length;
  await request.post(`${API}/api/conversations`, { headers: { Authorization: `Bearer ${token}` }, data: { memory_type: "buffer" } });
  await request.post(`${API}/api/conversations`, { headers: { Authorization: `Bearer ${token}` }, data: { memory_type: "buffer" } });
  await page.reload();
  await page.waitForSelector(".sb-row");
  await expect(page.locator(".sb-row", { hasText: "New Conversation" })).toHaveCount(0);
  await expect(page.locator(".sb-blanks")).toContainText("2 empty chats");
  await page.getByRole("button", { name: "Clear empty chats" }).click();
  await expect(page.locator(".sb-blanks")).toHaveCount(0);
  expect(await live()).toBe(0);
  await expect(page.locator(".sb-row", { hasText: "Older chat" })).toHaveCount(1); // a chat with its own name stays
});

test("a chat with messages can be opened from its Continue card", async ({ page }) => {
  await page.route("**/api/conversations?*", async (route) => {
    const res = await route.fetch();
    await route.fulfill({ response: res, json: (await res.json()).map((c) => (c.title === "Older chat" ? { ...c, message_count: 2 } : c)) });
  });
  await page.reload();
  await page.locator(".wl-row", { hasText: "Older chat" }).click();
  await expect(page.locator(".stage")).toHaveAttribute("data-mode", "chat");
  await page.unrouteAll({ behavior: "ignoreErrors" });
});

test("first-run hint shows beside the memory toggle once, and stays dismissed", async ({ page }) => {
  await page.locator(".sb-row", { hasText: "Older chat" }).locator(".sb-row__main").click();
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
  await expect(page.locator(".welcome__chips")).toHaveCSS("grid-template-columns", /^\d+(\.\d+)?px$/);
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
});

// Remove the throw-away account this file registered (and its chats), so test runs do not pile up users in the database
test.afterAll(async ({ request }) => {
  if (token) await request.delete(`${API}/api/auth/me?confirm=DELETE`, { headers: { Authorization: `Bearer ${token}` } }).catch(() => {});
});
