import { expect, test } from "@playwright/test";

// Every screen has its own address: / (welcome), /c/<id> (a chat), /settings. Needs the backend on :8000 (registers two throw-away accounts).
const API = "http://localhost:8000";
const PASSWORD = "E2eRouting#2026";
const users = [];
const convs = {};
const auth = (u) => ({ Authorization: `Bearer ${u.token}` });

async function newUser(request, tag) {
  const email = `e2e-routing-${tag}-${Date.now()}@example.com`;
  const r = await request.post(`${API}/api/auth/register`, { data: { email, password: PASSWORD, name: `E2E ${tag}` } });
  const u = { email, token: (await r.json()).access_token };
  users.push(u);
  return u;
}
async function newChat(request, u, title) {
  const r = await request.post(`${API}/api/conversations`, { headers: auth(u), data: { title, persona_id: "general_assistant", memory_type: "buffer" } });
  return (await r.json()).id;
}

let me;
let other;
test.beforeAll(async ({ request }) => {
  me = await newUser(request, "me");
  other = await newUser(request, "other");
  convs.a = await newChat(request, me, "Route chat A");
  convs.b = await newChat(request, me, "Route chat B");
  convs.theirs = await newChat(request, other, "Not yours");
});
test.afterAll(async ({ request }) => {
  for (const u of users) await request.delete(`${API}/api/auth/me?confirm=DELETE`, { headers: auth(u) }).catch(() => {});
});

test.beforeEach(async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.addInitScript((t) => { if (!sessionStorage.getItem("__seeded")) { localStorage.setItem("cai_token", t); sessionStorage.setItem("__seeded", "1"); } }, me.token);
});

const path = (page) => new URL(page.url()).pathname;
const openRow = (page, title) => page.locator(".sb-row", { hasText: title }).locator(".sb-row__main").click();
const titleBox = (page) => page.locator(".tb-title__input");

test("opening a chat changes the address, and a reload opens the same chat", async ({ page }) => {
  await page.goto("/");
  await openRow(page, "Route chat A");
  await expect(titleBox(page)).toHaveValue("Route chat A");
  expect(path(page)).toBe(`/c/${convs.a}`);
  await openRow(page, "Route chat B");
  await expect(titleBox(page)).toHaveValue("Route chat B");
  expect(path(page)).toBe(`/c/${convs.b}`);

  await page.reload();
  await expect(titleBox(page)).toHaveValue("Route chat B");
  expect(path(page)).toBe(`/c/${convs.b}`);
});

test("a chat link opens that chat straight away, even in a fresh tab", async ({ page }) => {
  await page.goto(`/c/${convs.a}`);
  await expect(titleBox(page)).toHaveValue("Route chat A");
  expect(path(page)).toBe(`/c/${convs.a}`);
});

test("back and forward move between chats and the welcome screen", async ({ page }) => {
  await page.goto("/");
  await openRow(page, "Route chat A");
  await expect(titleBox(page)).toHaveValue("Route chat A");
  await openRow(page, "Route chat B");
  await expect(titleBox(page)).toHaveValue("Route chat B");

  await page.goBack();
  await expect(titleBox(page)).toHaveValue("Route chat A");
  expect(path(page)).toBe(`/c/${convs.a}`);
  await page.goBack();
  await expect(titleBox(page)).toHaveCount(0); // welcome screen: no open chat
  expect(path(page)).toBe("/");
  await page.goForward();
  await expect(titleBox(page)).toHaveValue("Route chat A");
  await page.goForward();
  await expect(titleBox(page)).toHaveValue("Route chat B");
});

test("Settings has an address; closing it returns to the chat and Back does not reopen it", async ({ page }) => {
  await page.goto("/");
  await openRow(page, "Route chat A");
  await expect(titleBox(page)).toHaveValue("Route chat A");
  await page.keyboard.press("Control+,");
  await expect(page.locator(".sp__nav")).toBeVisible();
  expect(path(page)).toBe("/settings");
  await page.keyboard.press("Escape");
  await expect(page.locator(".sp__nav")).toHaveCount(0);
  expect(path(page)).toBe(`/c/${convs.a}`);
  await page.goBack(); // before the chat was opened, not "Settings again"
  expect(path(page)).toBe("/");
  await expect(page.locator(".sp__nav")).toHaveCount(0);
});

test("the browser Back button closes Settings", async ({ page }) => {
  await page.goto("/");
  await openRow(page, "Route chat A");
  await expect(titleBox(page)).toHaveValue("Route chat A");
  await page.keyboard.press("Control+,");
  await expect(page.locator(".sp__nav")).toBeVisible();
  await page.goBack();
  await expect(page.locator(".sp__nav")).toHaveCount(0);
  expect(path(page)).toBe(`/c/${convs.a}`);
  await expect(titleBox(page)).toHaveValue("Route chat A");
});

test("/settings opens Settings directly, and closing it goes to the welcome screen", async ({ page }) => {
  await page.goto("/settings");
  await expect(page.locator(".sp__nav")).toBeVisible();
  await page.keyboard.press("Escape");
  await expect(page.locator(".sp__nav")).toHaveCount(0);
  expect(path(page)).toBe("/");
});

test("an unknown chat id says so and goes back to the welcome screen", async ({ page }) => {
  await page.goto("/c/does-not-exist");
  await expect(page.getByText("Chat not found")).toBeVisible();
  await expect.poll(() => path(page)).toBe("/");
  await expect(titleBox(page)).toHaveCount(0);
});

test("someone else's chat id is treated as not found", async ({ page }) => {
  await page.goto(`/c/${convs.theirs}`);
  await expect(page.getByText("Chat not found")).toBeVisible();
  await expect.poll(() => path(page)).toBe("/");
});

test("deleting the open chat returns to /", async ({ page, request }) => {
  const id = await newChat(request, me, "Route chat to delete");
  await page.goto(`/c/${id}`);
  await expect(titleBox(page)).toHaveValue("Route chat to delete");
  await request.delete(`${API}/api/conversations/${id}`, { headers: auth(me) });
  await page.reload();
  await expect(page.getByText("Chat not found")).toBeVisible();
  await expect.poll(() => path(page)).toBe("/");
});

test("other addresses are still a 404 page", async ({ page }) => {
  for (const p of ["/nope", "/c/", "/c/a/b", "/settings/profile"]) {
    await page.goto(p);
    await expect(page.getByText("This page does not exist.")).toBeVisible();
  }
});

test("signed out: a chat link shows the login screen, and signing in opens that chat", async ({ page }) => {
  await page.addInitScript(() => localStorage.removeItem("cai_token"));
  await page.goto(`/c/${convs.b}`);
  await page.getByPlaceholder("you@example.com").fill(me.email);
  await page.getByPlaceholder("Your password").fill(PASSWORD);
  await page.getByRole("button", { name: "Log in", exact: true }).last().click();
  await expect(titleBox(page)).toHaveValue("Route chat B", { timeout: 15000 });
  expect(path(page)).toBe(`/c/${convs.b}`);
});
