import { expect, test } from "@playwright/test";

// "Remembered" chips under a reply. The chat and the memory answers are mocked (the real queries and the forget rules are
// covered by backend/tests/test_learned.py). Needs the backend on :8000 only for the throw-away account.
const API = "http://localhost:8000";
let token = "";
let convId = "";
let items;
let calls;
let failForget;
const msg = (i, role, content) => ({ id: `srv-${i}`, conversation_id: convId, role, content, token_count: 3, created_at: new Date(Date.now() - 600000 + i * 1000).toISOString() });
const MESSAGES = [
  msg(1, "user", "My manager Alice works at Acme."),
  msg(2, "assistant", "Nice, noted."),
  msg(3, "user", "Hello again"),
  msg(4, "assistant", "Hi!"),
  msg(5, "user", "Alice also leads Falcon, with Zed."),
  msg(6, "assistant", "Got it."),
];

test.beforeAll(async ({ request }) => {
  const r = await request.post(`${API}/api/auth/register`, { data: { email: `e2e-learned-${Date.now()}-${Math.random().toString(36).slice(2, 8)}@example.com`, password: "E2eLearned#2026", name: "E2E Learned" } });
  token = (await r.json()).access_token;
  const c = await request.post(`${API}/api/conversations`, { headers: { Authorization: `Bearer ${token}` }, data: { title: "Learned chat", memory_type: "kg" } });
  convId = (await c.json()).id;
});
test.afterAll(async ({ request }) => {
  if (token) await request.delete(`${API}/api/auth/me?confirm=DELETE`, { headers: { Authorization: `Bearer ${token}` } }).catch(() => {});
});

test.beforeEach(async ({ page }) => {
  calls = [];
  failForget = null;
  items = [
    { message_id: "srv-1", kind: "fact", id: 11, text: "Alice works at Acme", note: null, removable: true },
    { message_id: "srv-1", kind: "entity", id: 21, text: "Alice", note: "new", removable: true },
    { message_id: "srv-5", kind: "fact", id: 12, text: "Alice leads Falcon", note: null, removable: true },
    { message_id: "srv-5", kind: "entity", id: 22, text: "Alice", note: "updated", removable: false },
    { message_id: "srv-5", kind: "entity", id: 23, text: "Zed", note: "new", removable: true },
  ];
  await page.setViewportSize({ width: 1280, height: 800 });
  await page.addInitScript((t) => localStorage.setItem("cai_token", t), token);
  await page.route(`**/api/conversations/${convId}`, async (route) => {
    if (route.request().method() !== "GET") return route.continue();
    const res = await route.fetch().catch(() => null);
    if (!res) return;
    await route.fulfill({ response: res, json: { ...(await res.json()), messages: MESSAGES } });
  });
  await page.route(`**/api/conversations/${convId}/memory/learned`, (route) => route.fulfill({ json: items }));
  await page.route(`**/api/conversations/${convId}/memory/graph/*`, async (route) => {
    if (route.request().method() !== "DELETE") return route.continue();
    const id = Number(route.request().url().split("/").pop());
    calls.push(`fact ${id}`);
    items = items.filter((i) => !(i.kind === "fact" && i.id === id));
    await route.fulfill({ json: { status: "deleted" } });
  });
  await page.route(`**/api/conversations/${convId}/memory/learned/entity/*`, async (route) => {
    const id = Number(route.request().url().split("/").pop());
    calls.push(`entity ${id}`);
    if (failForget) return route.fulfill({ status: 409, json: { detail: failForget } });
    items = items.filter((i) => !(i.kind === "entity" && i.id === id));
    await route.fulfill({ json: { status: "forgotten" } });
  });
  await page.goto("/");
  await page.locator(".sb-row", { hasText: "Learned chat" }).locator(".sb-row__main").click();
  await expect(page.locator(".m-turn")).toHaveCount(6);
});

const reply = (page, n) => page.locator(".m-turn--ai").nth(n);
const chips = (page, n) => reply(page, n).locator(".m-learned__chip");

test("each reply shows what was learned from the message above it, and nothing when nothing was", async ({ page }) => {
  await expect(chips(page, 0)).toHaveText(["Alice works at Acme", "Alice"]);
  await expect(reply(page, 1).locator(".m-learned")).toHaveCount(0); // "Hello again" taught nothing
  await expect(chips(page, 2)).toHaveText(["Alice leads Falcon", "Alice updated", "Zed"]);
  await expect(reply(page, 0).getByRole("group", { name: "Remembered from your message" })).toBeVisible();
});

test("only items that can be taken back have an X", async ({ page }) => {
  await expect(chips(page, 2).nth(0).getByRole("button")).toHaveCount(1);
  await expect(chips(page, 2).nth(1).getByRole("button")).toHaveCount(0); // the update that later versions depend on
  await expect(chips(page, 2).nth(2).getByRole("button")).toHaveCount(1);
  // The old global button style (padding, border, fill) must not turn the X into a pill: it stays a small bare icon
  const look = await chips(page, 0).nth(0).getByRole("button").evaluate((b) => {
    const cs = getComputedStyle(b);
    return { w: b.getBoundingClientRect().width, border: cs.borderTopWidth, bg: cs.backgroundColor, icon: b.querySelector("svg").getBoundingClientRect().width };
  });
  expect(look).toEqual({ w: 16, border: "0px", bg: "rgba(0, 0, 0, 0)", icon: 12 });
});

test("X on a fact removes it (graph delete), X on an entity removes it (learned/entity delete)", async ({ page }) => {
  await reply(page, 0).getByRole("button", { name: "Forget: Alice works at Acme" }).click();
  await expect(chips(page, 0)).toHaveText(["Alice"]);
  await expect(page.getByText("Forgotten").first()).toBeVisible();
  await reply(page, 2).getByRole("button", { name: "Forget: Zed" }).click();
  await expect(chips(page, 2)).toHaveText(["Alice leads Falcon", "Alice updated"]);
  expect(calls).toEqual(["fact 11", "entity 23"]);
});

test("if the server refuses, the chip comes back and the reason is shown", async ({ page }) => {
  failForget = "Later messages added to this entry, so it cannot be taken back on its own.";
  await reply(page, 2).getByRole("button", { name: "Forget: Zed" }).click();
  await expect(page.getByText("Later messages added to this entry")).toBeVisible();
  await expect(chips(page, 2)).toHaveText(["Alice leads Falcon", "Alice updated", "Zed"]); // refetched: still there
});

test("keyboard: the X is a real button that Enter activates", async ({ page }) => {
  const x = reply(page, 0).getByRole("button", { name: "Forget: Alice works at Acme" });
  await x.focus();
  await page.keyboard.press("Enter");
  await expect(chips(page, 0)).toHaveText(["Alice"]);
});

test("a long list folds into +N more", async ({ page }) => {
  items = Array.from({ length: 9 }, (_, i) => ({ message_id: "srv-1", kind: "fact", id: 100 + i, text: `Fact number ${i}`, note: null, removable: true }));
  await page.reload();
  await page.locator(".sb-row", { hasText: "Learned chat" }).locator(".sb-row__main").click().catch(() => {});
  await expect(chips(page, 0)).toHaveCount(6);
  await reply(page, 0).getByRole("button", { name: "+3 more" }).click();
  await expect(chips(page, 0)).toHaveCount(9);
});

test("phone: the chips wrap inside the screen (no sideways scroll)", async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await page.reload();
  await expect(chips(page, 0).first()).toBeVisible();
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true);
  const box = await reply(page, 0).locator(".m-learned").boundingBox();
  expect(box.x + box.width).toBeLessThanOrEqual(390);
});
