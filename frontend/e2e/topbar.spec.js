import { expect, test } from "@playwright/test";

// Chat top bar and its popovers. Needs the backend on :8000 (registers a throw-away account); skipped if it is down.
const API = "http://localhost:8000";
let token = "";
const auth = () => ({ Authorization: `Bearer ${token}` });

test.beforeAll(async ({ request }) => {
  try {
    const r = await request.post(`${API}/api/auth/register`, { data: { email: `e2e-topbar-${Date.now()}@example.com`, password: "E2eTopbar#2026", name: "E2E Topbar" } });
    token = (await r.json()).access_token || "";
    await request.post(`${API}/api/conversations`, { headers: auth(), data: { persona_id: "general_assistant", memory_type: "buffer", title: "Trip notes" } });
  } catch {
    token = "";
  }
});

test.beforeEach(async ({ page }) => {
  test.skip(!token, "backend not reachable on :8000");
  await page.addInitScript((t) => { if (!sessionStorage.getItem("seeded")) { localStorage.setItem("cai_token", t); sessionStorage.setItem("seeded", "1"); } }, token);
  await page.setViewportSize({ width: 1600, height: 900 });
  await page.goto("/");
  await page.locator(".sb-row", { hasText: "Trip notes" }).locator(".sb-row__main").click();
  await page.waitForSelector(".tb-title__input");
});

const bar = (page) => page.locator(".topbar");

test("bar: 52px, no border at rest, hairline fades in over the first 24px of scroll", async ({ page }) => {
  expect(await bar(page).evaluate((e) => e.getBoundingClientRect().height)).toBe(52);
  expect(await bar(page).evaluate((e) => getComputedStyle(e).borderBottomWidth)).toBe("0px");
  const hair = () => bar(page).evaluate((e) => getComputedStyle(e, "::after").opacity);
  expect(await hair()).toBe("0");
  await page.evaluate(() => { const m = document.querySelector(".messages"); const f = document.createElement("div"); f.style.cssText = "height:2000px;flex:none"; m.appendChild(f); m.scrollTop = 4; });
  await page.waitForTimeout(400);
  // scroll-linked (Chromium 116+): partway through the 24px; otherwise the 8px flag keeps it at 0 until it flips
  expect(Number(await hair())).toBeLessThan(0.5);
  await page.evaluate(() => { document.querySelector(".messages").scrollTop = 40; });
  await expect.poll(hair).toBe("1");
});

test("title: Enter saves, Esc reverts", async ({ page, request }) => {
  const input = page.getByLabel("Chat title");
  await input.click();
  await page.keyboard.type("Goa plan");
  await page.keyboard.press("Enter");
  await expect(input).toHaveValue("Goa plan");
  await expect(page.getByRole("status", { name: "Title saved" })).toBeVisible();
  await expect.poll(async () => (await (await request.get(`${API}/api/conversations?archived=false`, { headers: auth() })).json()).some((c) => c.title === "Goa plan")).toBe(true);
  await input.click();
  await page.keyboard.type("nope");
  await page.keyboard.press("Escape");
  await expect(input).toHaveValue("Goa plan");
  // give the shared chat its name back, the other tests look it up by title
  const list = await (await request.get(`${API}/api/conversations?archived=false`, { headers: auth() })).json();
  await request.patch(`${API}/api/conversations/${list.find((c) => c.title === "Goa plan").id}`, { headers: auth(), data: { title: "Trip notes" } });
});

test("persona listbox: roles, typeahead, Esc returns focus, selecting saves", async ({ page, request }) => {
  const pill = page.getByRole("button", { name: /^Persona:/ });
  await expect(pill).toHaveAttribute("aria-haspopup", "listbox");
  await pill.click();
  const list = page.getByRole("listbox", { name: "Persona" });
  await expect(list).toBeVisible();
  await expect(pill).toHaveAttribute("aria-expanded", "true");
  await expect(list.getByRole("option", { name: /General Assistant/ })).toHaveAttribute("aria-selected", "true");
  await page.keyboard.type("st");
  await expect(list.getByRole("option", { name: /Study Buddy/ })).toBeFocused();
  await page.keyboard.press("Escape");
  await expect(list).toBeHidden();
  await expect(pill).toBeFocused();
  await pill.click();
  await list.getByRole("option", { name: /Study Buddy/ }).click();
  await expect(pill).toHaveAccessibleName("Persona: Study Buddy");
  await expect.poll(async () => (await (await request.get(`${API}/api/conversations?archived=false`, { headers: auth() })).json())[0].persona_id).toBe("study_buddy");
});

test("memory type: five rows with notes, toast on confirm", async ({ page }) => {
  await bar(page).getByRole("button", { name: /^Memory type:/ }).click();
  const list = page.getByRole("listbox", { name: "Memory type" });
  await expect(list.getByRole("option")).toHaveCount(5); // Buffer, Summary, Entity, Knowledge graph, Hybrid
  await expect(list).toContainText("Applies from your next message.");
  await list.getByRole("option", { name: /^Entity/ }).click();
  await expect(page.locator(".toast")).toContainText("Memory type: Entity");
  await expect(bar(page).getByRole("button", { name: /^Memory type:/ })).toHaveAccessibleName("Memory type: Entity");
});

test("export: Markdown, JSON, Plain text, with a toast naming the file", async ({ page }) => {
  await page.getByRole("button", { name: "Export chat" }).click();
  const menu = page.getByRole("menu", { name: "Export" });
  await expect(menu.getByRole("menuitem")).toHaveText(["Markdown", "JSON", "Plain text", "Memory (JSON)", "Entities (CSV)", "Facts (CSV)"]);
  const [dl] = await Promise.all([page.waitForEvent("download"), menu.getByRole("menuitem", { name: "Markdown" }).click()]);
  expect(dl.suggestedFilename()).toBe("Trip_notes.md");
  await expect(page.locator(".toast")).toContainText("Exported Trip_notes.md");
});

test("memory toggle: pressed state and tooltip", async ({ page }) => {
  const t = page.locator(".tb-memory");
  await expect(t).toHaveAttribute("aria-pressed", "true");
  await t.hover();
  await expect(page.getByRole("tooltip").filter({ hasText: "Hide memory" })).toBeVisible();
  await t.click();
  await expect(t).toHaveAttribute("aria-pressed", "false");
});

test("under 900px the two pills merge into one Chat settings button", async ({ page }) => {
  await page.setViewportSize({ width: 860, height: 800 });
  await expect(page.locator(".tb-pill--persona")).toBeHidden();
  await page.getByRole("button", { name: "Chat settings" }).click();
  const menu = page.getByRole("menu", { name: "Chat settings" });
  await expect(menu.getByRole("menuitemradio")).toHaveCount(10); // the personas + the five memory types
});

// Remove the throw-away account this file registered (and its chats), so test runs do not pile up users in the database
test.afterAll(async ({ request }) => {
  if (token) await request.delete(`${API}/api/auth/me?confirm=DELETE`, { headers: { Authorization: `Bearer ${token}` } }).catch(() => {});
});
