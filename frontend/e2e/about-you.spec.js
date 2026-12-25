import { expect, test } from "@playwright/test";

// "About you": the user-level memory tab in the Memory panel. Needs the backend on :8000 (throw-away account). The list of facts is
// mocked in the page (facts are only created by the AI helper while chatting), so these tests need no AI key; the server side
// (learning, replacing, limits, no leaks) is covered by backend/tests/test_user_memory.py.
const API = "http://localhost:8000";
let token = "";
const auth = () => ({ Authorization: `Bearer ${token}` });
const ids = {};

test.beforeAll(async ({ request }) => {
  try {
    const r = await request.post(`${API}/api/auth/register`, { data: { email: `e2e-about-${Date.now()}@example.com`, password: "E2eAbout#2026", name: "About Tester" } });
    token = (await r.json()).access_token || "";
    for (const [title, memory_type] of [["Buffer chat", "buffer"], ["Hybrid chat", "hybrid"], ["Graph chat", "kg"]]) {
      ids[title] = (await (await request.post(`${API}/api/conversations`, { headers: auth(), data: { persona_id: "general_assistant", memory_type, title } })).json()).id;
    }
  } catch {
    token = "";
  }
});

test.beforeEach(async ({ page }) => {
  test.skip(!token, "backend not reachable on :8000");
  await page.addInitScript((t) => { if (!sessionStorage.getItem("seeded")) { localStorage.setItem("cai_token", t); sessionStorage.setItem("seeded", "1"); } }, token);
  await page.setViewportSize({ width: 1440, height: 900 });
});

const ago = (m) => new Date(Date.now() - m * 60000).toISOString();
const fact = (id, key, value, text, status = "active", replaced_by = null, m = 5) => ({ id, key, value, text, status, replaced_by, created_at: ago(m + 1), updated_at: ago(m) });
const FACTS = () => [
  fact(1, "lives_in", "Mumbai", "Lives in Mumbai", "active", null, 3),
  fact(2, "dog_name", "Bruno", "Dog's name is Bruno", "active", null, 6),
  fact(3, "lives_in", "Delhi", "Lives in Delhi", "earlier", 1, 30),
  fact(4, "dog_name", "Tommy", "Dog's name is Tommy", "earlier", 2, 40),
];

// A stateful stand-in for /api/me/memory: GET lists, DELETE one or all removes, and every call is written down
async function mockAbout(page, { facts = FACTS(), failDelete = false } = {}) {
  const state = { facts: [...facts], calls: [] };
  await page.route("**/api/me/memory**", async (route) => {
    const req = route.request();
    const url = new URL(req.url());
    state.calls.push(`${req.method()} ${url.pathname}${url.search}`);
    if (req.method() === "GET") return route.fulfill({ json: { facts: state.facts, max_active: 100, prompt_max_facts: 12 } });
    if (failDelete) return route.fulfill({ status: 500, json: { detail: "boom" } });
    const m = url.pathname.match(/\/(\d+)$/);
    state.facts = m ? state.facts.filter((f) => f.id !== Number(m[1])) : [];
    return route.fulfill({ json: { status: "deleted" } });
  });
  return state;
}

async function openChat(page, title) {
  await page.goto("/");
  await page.waitForSelector(".sb-row");
  await page.locator(".sb-row", { hasText: title }).locator(".sb-row__main").click();
  await expect(page.locator(".mp")).toBeVisible();
}
const aboutTab = (page) => page.getByRole("tab", { name: /About you/ });
const openAbout = async (page) => { await aboutTab(page).click(); await expect(page.locator(".about-tab")).toBeVisible(); };

test("the About you tab is there in every memory type and is never greyed out", async ({ page }) => {
  await mockAbout(page, { facts: [] });
  for (const title of ["Buffer chat", "Hybrid chat", "Graph chat"]) {
    await openChat(page, title);
    await expect(aboutTab(page)).toBeVisible();
    await expect(aboutTab(page)).not.toHaveAttribute("data-dim", "true");
    await expect(aboutTab(page)).not.toHaveAttribute("aria-describedby", "mp-hint");
  }
});

test("a new account sees a helpful empty state from the real server", async ({ page }) => {
  await openChat(page, "Buffer chat"); // not mocked: the real GET /api/me/memory
  await openAbout(page);
  await expect(page.locator(".about-empty")).toContainText("my name is");
  await expect(aboutTab(page).locator(".mp-count")).toHaveCount(0);
});

test("active facts are listed with a count; earlier ones are hidden until asked for, and say what replaced them", async ({ page }) => {
  await mockAbout(page);
  await openChat(page, "Hybrid chat");
  await expect(aboutTab(page).locator(".mp-count")).toHaveText("2");
  await openAbout(page);
  await expect(page.getByRole("list", { name: "Facts about you" }).getByRole("listitem")).toHaveText([/Lives in Mumbai/, /Dog's name is Bruno/]);
  await expect(page.locator(".about-note").first()).toContainText("every chat");
  await expect(page.locator(".about-note").first()).toContainText("2 of 100 saved; the newest 12");
  await expect(page.getByText("Lives in Delhi")).toHaveCount(0); // earlier facts stay out of sight
  const toggle = page.getByRole("button", { name: "Earlier (2)" });
  await expect(toggle).toHaveAttribute("aria-expanded", "false");
  await toggle.click();
  await expect(toggle).toHaveAttribute("aria-expanded", "true");
  await expect(page.getByRole("list", { name: "Earlier facts" }).getByRole("listitem").first()).toContainText("Lives in Delhi → now: Lives in Mumbai");
  await expect(page.getByText("The AI is never told these.")).toBeVisible();
});

test("forget one fact: it goes at once and the server is asked to delete exactly that one", async ({ page }) => {
  const state = await mockAbout(page);
  await openChat(page, "Buffer chat");
  await openAbout(page);
  await page.getByRole("button", { name: "Forget: Dog's name is Bruno" }).click();
  await expect(page.getByText("Dog's name is Bruno")).toHaveCount(0);
  await expect(page.getByText("Lives in Mumbai")).toBeVisible();
  await expect.poll(() => state.calls).toContain("DELETE /api/me/memory/2");
  await expect(aboutTab(page).locator(".mp-count")).toHaveText("1");
});

test("an earlier fact can be forgotten too", async ({ page }) => {
  const state = await mockAbout(page);
  await openChat(page, "Buffer chat");
  await openAbout(page);
  await page.getByRole("button", { name: "Earlier (2)" }).click();
  await page.getByRole("button", { name: "Forget earlier: Lives in Delhi" }).click();
  await expect(page.getByText("Lives in Delhi")).toHaveCount(0);
  await expect.poll(() => state.calls).toContain("DELETE /api/me/memory/3");
  await expect(page.getByRole("button", { name: "Earlier (1)" })).toBeVisible();
});

test("if the server refuses, the fact comes back and an error says so", async ({ page }) => {
  await mockAbout(page, { failDelete: true });
  await openChat(page, "Buffer chat");
  await openAbout(page);
  await page.getByRole("button", { name: "Forget: Lives in Mumbai" }).click();
  await expect(page.getByText("Could not forget that")).toBeVisible();
  await expect(page.getByRole("list", { name: "Facts about you" }).getByText("Lives in Mumbai")).toBeVisible();
});

test("forget everything asks first, can be cancelled, then empties the list", async ({ page }) => {
  const state = await mockAbout(page);
  await openChat(page, "Buffer chat");
  await openAbout(page);
  await page.getByRole("button", { name: "Forget everything about me" }).click();
  await expect(page.getByRole("alertdialog", { name: "Forget everything about you" })).toContainText("Forget all 4 facts?");
  await page.getByRole("button", { name: "Cancel" }).click();
  expect(state.calls.filter((c) => c.startsWith("DELETE"))).toHaveLength(0);
  await page.getByRole("button", { name: "Forget everything about me" }).click();
  await page.getByRole("button", { name: "Yes, forget all" }).click();
  await expect(page.locator(".about-empty")).toBeVisible();
  await expect.poll(() => state.calls).toContain("DELETE /api/me/memory?confirm=DELETE");
  await expect(page.getByRole("button", { name: "Forget everything about me" })).toHaveCount(0);
});

test("facts about you follow the person: the same list shows in another chat", async ({ page }) => {
  await mockAbout(page);
  await openChat(page, "Buffer chat");
  await openAbout(page);
  await expect(page.getByText("Lives in Mumbai")).toBeVisible();
  await page.locator(".sb-row", { hasText: "Graph chat" }).locator(".sb-row__main").click();
  await expect(page.getByRole("tab", { name: /Graph/ })).toHaveAttribute("aria-selected", "true"); // the panel has moved to the new chat's own tab
  await openAbout(page);
  await expect(page.getByText("Lives in Mumbai")).toBeVisible();
});

test("keyboard: arrows reach the tab, and the forget button works from the keyboard", async ({ page }) => {
  const state = await mockAbout(page);
  await openChat(page, "Buffer chat");
  await page.getByRole("tab", { name: /Summary/ }).click();
  await page.getByRole("tab", { name: /Summary/ }).focus();
  await page.keyboard.press("End");
  await expect(aboutTab(page)).toBeFocused();
  await page.keyboard.press("Enter");
  const del = page.getByRole("button", { name: "Forget: Lives in Mumbai" });
  await del.focus();
  await expect(del).toHaveCSS("opacity", "1"); // shown for keyboard users, not only on hover
  await page.keyboard.press("Enter");
  await expect(page.getByText("Lives in Mumbai")).toHaveCount(0);
  await expect.poll(() => state.calls).toContain("DELETE /api/me/memory/1");
});

test("a slow About you request never holds up the chat's own memory (no skeleton, no waiting)", async ({ page }) => {
  const empty = { entities: [], graph: { nodes: [], links: [] }, summary: null, buffer: null };
  await page.route(/\/memory\/(entities|graph|summary|buffer)$/, (r) => r.fulfill({ json: empty[new URL(r.request().url()).pathname.split("/").pop()] }));
  await page.route("**/api/me/memory", async (route) => {
    await new Promise((x) => setTimeout(x, 1500)); // a slow server
    route.fulfill({ json: { facts: FACTS(), max_active: 100, prompt_max_facts: 12 } });
  });
  await openChat(page, "Graph chat");
  await expect(page.locator(".mem-empty")).toBeVisible(); // the chat's own (empty) memory is there at once
  await page.waitForTimeout(400);
  await expect(page.locator(".mem-skel")).toHaveCount(0);
  await openAbout(page);
  await expect(page.getByText("Lives in Mumbai")).toBeVisible({ timeout: 3000 }); // and About you fills in when it arrives
});
