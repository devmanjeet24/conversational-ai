import { expect, test } from "@playwright/test";

// Share a chat by link. The dialog and the round trip (create the link, open it with nobody logged in, stop it) use the REAL backend;
// how a shared chat reads is checked with a mocked answer. What the link may and may not show, throttling and ownership are covered by
// backend/tests/test_share.py.
const API = "http://localhost:8000";
let token = "";
let convId = "";

test.beforeAll(async ({ request }) => {
  const r = await request.post(`${API}/api/auth/register`, { data: { email: `e2e-share-${Date.now()}-${Math.random().toString(36).slice(2, 8)}@example.com`, password: "E2eShare#2026", name: "E2E Share" } });
  token = (await r.json()).access_token;
  const c = await request.post(`${API}/api/conversations`, { headers: { Authorization: `Bearer ${token}` }, data: { title: "Trip plan" } });
  convId = (await c.json()).id;
});
test.afterAll(async ({ request }) => {
  if (token) await request.delete(`${API}/api/auth/me?confirm=DELETE`, { headers: { Authorization: `Bearer ${token}` } }).catch(() => {});
});

test.beforeEach(async ({ page }) => {
  await page.setViewportSize({ width: 1280, height: 800 });
  await page.addInitScript((t) => localStorage.setItem("cai_token", t), token);
});

const openShare = async (page) => {
  await page.goto(`/c/${convId}`);
  await expect(page.getByLabel("Chat title")).toHaveValue("Trip plan");
  await page.getByRole("button", { name: "Share chat" }).click();
  return page.getByRole("dialog", { name: "Share this chat" });
};

test("create a link, copy it, open it with nobody logged in, then stop sharing", async ({ page, browser }, info) => {
  const dlg = await openShare(page);
  await expect(dlg).toContainText("Make a link to");
  await dlg.getByRole("button", { name: "Create link" }).click();
  const box = dlg.getByLabel("Share link");
  await expect(box).toHaveValue(/\/s\/[A-Za-z0-9_-]{30,}$/);
  const link = await box.inputValue();
  await dlg.getByRole("button", { name: "Copy link" }).click();
  await expect(dlg.getByRole("button", { name: "Copied" })).toBeVisible();

  // somebody else: a fresh browser with no login
  const anon = await browser.newContext({ baseURL: info.project.use.baseURL });
  const guest = await anon.newPage();
  await guest.goto(new URL(link).pathname);
  await expect(guest.getByRole("heading", { name: "Trip plan" })).toBeVisible();
  await expect(guest.getByText("Shared, read only")).toBeVisible();
  await expect(guest.locator("#message-input")).toHaveCount(0); // nothing to write in
  await expect(guest.locator('meta[name="robots"]')).toHaveAttribute("content", /noindex/);
  await expect(guest.locator('meta[name="referrer"]')).toHaveAttribute("content", "no-referrer");

  await dlg.getByRole("button", { name: "Stop sharing" }).click();
  await expect(dlg.getByRole("button", { name: "Create link" })).toBeVisible();
  await guest.reload();
  await expect(guest.getByRole("heading", { name: "This link does not work." })).toBeVisible();
  await anon.close();
});

test("reopening the dialog shows the same link; Esc closes only the dialog", async ({ page, request }) => {
  const dlg = await openShare(page);
  await dlg.getByRole("button", { name: "Create link" }).click();
  const link = await dlg.getByLabel("Share link").inputValue();
  await page.keyboard.press("Escape");
  await expect(dlg).toHaveCount(0);
  await expect(page.getByLabel("Chat title")).toBeVisible(); // still in the chat
  await page.getByRole("button", { name: "Share chat" }).click();
  await expect(page.getByRole("dialog", { name: "Share this chat" }).getByLabel("Share link")).toHaveValue(link);
  await page.getByRole("button", { name: "Stop sharing" }).click(); // clean up
  await expect.poll(async () => (await (await request.get(`${API}/api/conversations/${convId}/share`, { headers: { Authorization: `Bearer ${token}` } })).json()).shared).toBe(false);
});

const T = "Abc123_-xyzAbc123_-xyz";
const chat = (extra = {}) => ({
  title: "Goa trip",
  persona_name: "General Assistant",
  shared_at: new Date().toISOString(),
  messages: [
    { role: "user", content: "Plan a **monsoon** trip", created_at: new Date().toISOString(), attachments: [{ filename: "budget.csv", kind: "text" }] },
    { role: "assistant", content: "Here is a **short** plan:\n\n- Rain jacket\n- Dry bag\n\n<script>window.__pwned = true</script>", created_at: new Date().toISOString(), attachments: [] },
  ],
  ...extra,
});

test("a shared chat reads like the chat: questions, formatted replies, file names", async ({ page }) => {
  await page.route(`**/api/shared/${T}`, (r) => r.fulfill({ json: chat() }));
  await page.goto(`/s/${T}`);
  await expect(page.getByRole("heading", { name: "Goa trip" })).toBeVisible();
  await expect(page.locator(".m-turn--user .m-bubble")).toHaveText("Plan a **monsoon** trip"); // what the person typed, as typed
  await expect(page.locator(".m-att--file")).toContainText("budget.csv");
  await expect(page.locator(".m-turn--ai .m-body strong")).toHaveText("short");
  await expect(page.locator(".m-turn--ai li")).toHaveCount(2);
  expect(await page.evaluate(() => window.__pwned)).toBeUndefined(); // HTML in a reply is not run
  await expect(page).toHaveTitle("Goa trip (shared)");
});

test("an unknown or stopped link says so, and a logged-in owner sees the same read-only page", async ({ page }) => {
  await page.goto(`/s/${T}`); // the real server does not know this token
  await expect(page.getByRole("alert")).toContainText("This link does not work.");
  await expect(page.locator("#message-input")).toHaveCount(0);
});

test("phone: the shared page fits the screen", async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await page.route(`**/api/shared/${T}`, (r) => r.fulfill({ json: chat({ messages: [{ role: "assistant", content: "x".repeat(400), created_at: null, attachments: [] }] }) }));
  await page.goto(`/s/${T}`);
  await expect(page.getByRole("heading", { name: "Goa trip" })).toBeVisible();
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true);
});
