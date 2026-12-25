import { expect, test } from "@playwright/test";

// Editing a sent message and regenerating a reply. The chat is a small in-test "server": it remembers the messages, answers
// the send (SSE), the rewind (DELETE .../messages/from/<id>) and the reload. The real rewind and its memory clean-up are
// covered by backend/tests/test_rewind.py. Needs the backend on :8000 only for the throw-away account.
const API = "http://localhost:8000";
let token = "";
let convId = "";
let msgs;
let log;
let n;
const at = () => new Date(Date.now() - 600000 + n * 1000).toISOString();
const add = (role, content) => msgs.push({ id: `srv-${++n}`, conversation_id: convId, role, content, token_count: 3, created_at: at() });

test.beforeAll(async ({ request }) => {
  const r = await request.post(`${API}/api/auth/register`, { data: { email: `e2e-edit-${Date.now()}-${Math.random().toString(36).slice(2, 8)}@example.com`, password: "E2eEdit#2026", name: "E2E Edit" } });
  token = (await r.json()).access_token;
  const c = await request.post(`${API}/api/conversations`, { headers: { Authorization: `Bearer ${token}` }, data: { title: "Edit chat" } });
  convId = (await c.json()).id;
});
test.afterAll(async ({ request }) => {
  if (token) await request.delete(`${API}/api/auth/me?confirm=DELETE`, { headers: { Authorization: `Bearer ${token}` } }).catch(() => {});
});

test.beforeEach(async ({ page }) => {
  n = 0;
  log = [];
  msgs = [];
  add("user", "What is the capital of France?");
  add("assistant", "Paris.");
  add("user", "And of Spain?");
  add("assistant", "Madrid.");
  await page.setViewportSize({ width: 1280, height: 800 });
  await page.addInitScript((t) => localStorage.setItem("cai_token", t), token);
  await page.route(`**/api/conversations/${convId}`, async (route) => {
    if (route.request().method() !== "GET") return route.continue();
    const res = await route.fetch().catch(() => null); // null when the test has already ended
    if (!res) return;
    const body = await res.json();
    await route.fulfill({ response: res, json: { ...body, messages: msgs } });
  });
  await page.route(`**/api/conversations/${convId}/messages/from/*`, async (route) => {
    const id = route.request().url().split("/").pop();
    log.push(`rewind ${id}`);
    if (route.request().method() !== "DELETE") return route.continue();
    const i = msgs.findIndex((m) => m.id === id);
    if (i < 0) return route.fulfill({ status: 404, json: { detail: "Message not found in this conversation." } });
    const deleted = msgs.length - i;
    msgs.splice(i);
    await route.fulfill({ json: { deleted_messages: deleted, removed_triples: 0, removed_entities: 0, reverted_entities: 0, summary_reset: 0 } });
  });
  await page.route(`**/api/conversations/${convId}/messages`, async (route) => {
    if (route.request().method() !== "POST") return route.continue();
    const { content } = route.request().postDataJSON();
    log.push(`send ${content}`);
    const reply = `Answer to: ${content}`;
    add("user", content);
    add("assistant", reply);
    const ev = (o) => `data: ${JSON.stringify(o)}\n\n`;
    await route.fulfill({
      status: 200,
      headers: { "content-type": "text/event-stream" },
      body: ev({ type: "metadata", data: {} }) + ev({ type: "token", token: reply }) + ev({ type: "done", data: {} }),
    });
  });
  await page.goto("/");
  await page.locator(".sb-row", { hasText: "Edit chat" }).locator(".sb-row__main").click();
  await expect(page.locator(".m-turn")).toHaveCount(4);
});

const users = (page) => page.locator(".m-turn--user");

test("Edit opens the message in place; Cancel and Esc leave everything as it was", async ({ page }) => {
  await users(page).first().hover();
  await users(page).first().getByRole("button", { name: "Edit message" }).click();
  const box = page.getByRole("textbox", { name: "Edit your message" });
  await expect(box).toBeFocused();
  await expect(box).toHaveValue("What is the capital of France?");
  await expect(page.getByText("This replaces everything after this message")).toBeVisible();
  await expect(page.getByRole("button", { name: "Save and send" })).toBeDisabled(); // nothing changed yet
  await page.getByRole("button", { name: "Cancel" }).click();
  await expect(box).toHaveCount(0);
  await users(page).first().getByRole("button", { name: "Edit message" }).click();
  await page.keyboard.press("Escape");
  await expect(box).toHaveCount(0);
  await expect(page.locator(".m-turn")).toHaveCount(4);
  expect(log).toEqual([]);
});

test("Save and send replaces that message and everything after it with the new question and its answer", async ({ page }) => {
  await users(page).first().getByRole("button", { name: "Edit message" }).click();
  const box = page.getByRole("textbox", { name: "Edit your message" });
  await box.fill("What is the capital of Italy?");
  await page.getByRole("button", { name: "Save and send" }).click();
  await expect(page.locator(".m-turn")).toHaveCount(2); // the old turns are gone, the new turn is in
  await expect(users(page).first()).toContainText("What is the capital of Italy?");
  await expect(page.locator(".m-turn--ai").first()).toContainText("Answer to: What is the capital of Italy?");
  await expect(page.getByText("And of Spain?", { exact: true })).toHaveCount(0);
  expect(log).toEqual(["rewind srv-1", "send What is the capital of Italy?"]);
});

test("Ctrl+Enter sends; a blank or unchanged message cannot be sent", async ({ page }) => {
  await users(page).nth(1).getByRole("button", { name: "Edit message" }).click();
  const box = page.getByRole("textbox", { name: "Edit your message" });
  await box.fill("   ");
  await expect(page.getByRole("button", { name: "Save and send" })).toBeDisabled();
  await page.keyboard.press("Control+Enter");
  expect(log).toEqual([]);
  await box.fill("And of Portugal?");
  await page.keyboard.press("Control+Enter");
  await expect(page.locator(".m-turn")).toHaveCount(4); // first turn kept, second turn replaced
  await expect(users(page).nth(1)).toContainText("And of Portugal?");
  await expect(users(page).first()).toContainText("capital of France");
  expect(log).toEqual(["rewind srv-3", "send And of Portugal?"]);
});

test("Regenerate replaces the last reply instead of adding the question a second time", async ({ page }) => {
  await page.locator(".m-turn--ai").last().getByRole("button", { name: "Regenerate reply" }).click();
  await expect(page.locator(".m-turn--ai").last()).toContainText("Answer to: And of Spain?");
  await expect(page.locator(".m-turn")).toHaveCount(4); // not 6
  await expect(page.getByText("And of Spain?", { exact: true })).toHaveCount(1);
  expect(log).toEqual(["rewind srv-3", "send And of Spain?"]);
});

test("if the message is already gone on the server, nothing is sent and the user is told", async ({ page }) => {
  msgs.splice(0); // the server lost them (for example edited in another tab)
  await users(page).first().getByRole("button", { name: "Edit message" }).click();
  await page.getByRole("textbox", { name: "Edit your message" }).fill("A new question");
  await page.getByRole("button", { name: "Save and send" }).click();
  await expect(page.getByText("That message is already gone")).toBeVisible();
  expect(log).toEqual(["rewind srv-1"]);
});

test("a message that failed to send still goes back into the message box (no in-place edit)", async ({ page }) => {
  await page.route(`**/api/conversations/${convId}/messages`, (route) => (route.request().method() === "POST" ? route.fulfill({ status: 500, json: { detail: "boom" } }) : route.continue()));
  await page.locator("#message-input").fill("This will fail");
  await page.keyboard.press("Enter");
  await expect(page.getByText("The reply did not arrive")).toBeVisible();
  await page.locator("article[aria-label='You said']").last().getByRole("button", { name: "Edit message" }).click();
  await expect(page.getByRole("textbox", { name: "Edit your message" })).toHaveCount(0);
  await expect(page.locator("#message-input")).toHaveValue("This will fail");
});
