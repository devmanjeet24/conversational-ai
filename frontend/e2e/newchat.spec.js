import { expect, test } from "@playwright/test";

// "New chat" must not pile up empty chats: an open chat with no messages is reused, and only a chat with something in it gets a new one.
// Needs the backend on :8000 (registers a throw-away account). No AI call is made: chats with messages are faked in the page.
const API = "http://localhost:8000";
let token = "";
let emptyId = "";
let busyId = "";
const auth = () => ({ Authorization: `Bearer ${token}` });
const isCreate = (r) => r.method() === "POST" && new URL(r.url()).pathname === "/api/conversations";

test.beforeAll(async ({ request }) => {
  const r = await request.post(`${API}/api/auth/register`, { data: { email: `e2e-newchat-${Date.now()}-${Math.random().toString(36).slice(2, 8)}@example.com`, password: "E2eNewChat#2026", name: "E2E NewChat" } });
  token = (await r.json()).access_token;
  emptyId = (await (await request.post(`${API}/api/conversations`, { headers: auth(), data: { title: "Empty one", memory_type: "buffer" } })).json()).id;
  busyId = (await (await request.post(`${API}/api/conversations`, { headers: auth(), data: { title: "Busy one", memory_type: "buffer" } })).json()).id;
});
test.afterAll(async ({ request }) => {
  if (token) await request.delete(`${API}/api/auth/me?confirm=DELETE`, { headers: auth() }).catch(() => {});
});

test.beforeEach(async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.addInitScript((t) => localStorage.setItem("cai_token", t), token);
});

const count = async (request) => (await (await request.get(`${API}/api/conversations?archived=false`, { headers: auth() })).json()).length;
const newChatBtn = (page) => page.locator(".sb-new__main");

// Pretend the chat has a saved exchange, so it counts as used
const fakeMessages = (page, id) =>
  page.route(`**/api/conversations/${id}`, async (route) => {
    if (route.request().method() !== "GET") return route.continue();
    const res = await route.fetch();
    const at = (i) => new Date(Date.now() - 60000 + i * 1000).toISOString();
    await route.fulfill({
      response: res,
      json: { ...(await res.json()), messages: [
        { id: "m1", conversation_id: id, role: "user", content: "hi", token_count: 1, created_at: at(1), attachments: [] },
        { id: "m2", conversation_id: id, role: "assistant", content: "Hello!", token_count: 2, created_at: at(2), attachments: [] },
      ] },
    });
  });

test("on the welcome screen New chat creates nothing and puts the cursor in the message box", async ({ page, request }) => {
  const before = await count(request);
  const posts = [];
  page.on("request", (r) => isCreate(r) && posts.push(r.url()));
  await page.goto("/");
  await page.waitForSelector(".sb-row");
  for (let i = 0; i < 3; i++) await newChatBtn(page).click();
  await expect(page.locator("#message-input")).toBeFocused();
  expect(posts).toHaveLength(0);
  expect(await count(request)).toBe(before);
});

test("an open chat with no messages is reused however often New chat is pressed", async ({ page, request }) => {
  const before = await count(request);
  const posts = [];
  page.on("request", (r) => isCreate(r) && posts.push(r.url()));
  await page.goto(`/c/${emptyId}`);
  await expect(page.getByLabel("Chat title")).toHaveValue("Empty one");
  for (let i = 0; i < 3; i++) await newChatBtn(page).click();
  await page.keyboard.press("Control+Shift+O");
  await page.keyboard.press("Meta+Shift+O");
  await expect(page.locator("#message-input")).toBeFocused();
  expect(posts).toHaveLength(0);
  expect(new URL(page.url()).pathname).toBe(`/c/${emptyId}`);
  expect(await count(request)).toBe(before);
});

test("a chat with messages gets exactly one new chat, and pressing again reuses that one", async ({ page, request }) => {
  const before = await count(request);
  const posts = [];
  page.on("request", (r) => isCreate(r) && posts.push(r.url()));
  await fakeMessages(page, busyId);
  await page.goto(`/c/${busyId}`);
  await expect(page.getByLabel("Chat title")).toHaveValue("Busy one");
  await expect(page.locator(".m-turn")).toHaveCount(2);
  await newChatBtn(page).click();
  await expect.poll(() => new URL(page.url()).pathname).not.toBe(`/c/${busyId}`);
  await expect(page.locator(".m-turn")).toHaveCount(0);
  await newChatBtn(page).click();
  await newChatBtn(page).click();
  expect(posts).toHaveLength(1);
  expect(await count(request)).toBe(before + 1);
});

test("two quick clicks on a chat with messages still make only one chat", async ({ page, request }) => {
  const before = await count(request);
  const posts = [];
  page.on("request", (r) => isCreate(r) && posts.push(r.url()));
  await fakeMessages(page, busyId);
  await page.goto(`/c/${busyId}`);
  await expect(page.locator(".m-turn")).toHaveCount(2);
  await newChatBtn(page).dblclick();
  await expect.poll(() => new URL(page.url()).pathname).not.toBe(`/c/${busyId}`);
  await page.waitForTimeout(500);
  expect(posts).toHaveLength(1);
  expect(await count(request)).toBe(before + 1);
});

test("the empty chat takes the memory picked for new chats", async ({ page, request }) => {
  const posts = [];
  page.on("request", (r) => isCreate(r) && posts.push(r.url()));
  await page.goto(`/c/${emptyId}`);
  await expect(page.getByLabel("Chat title")).toHaveValue("Empty one");
  await page.getByRole("button", { name: /New chat options/ }).click();
  await page.getByRole("menuitemradio", { name: "Entity" }).click();
  await page.keyboard.press("Escape");
  await newChatBtn(page).click();
  await expect.poll(async () => (await (await request.get(`${API}/api/conversations/${emptyId}`, { headers: auth() })).json()).memory_type).toBe("entity");
  expect(posts).toHaveLength(0);
});
