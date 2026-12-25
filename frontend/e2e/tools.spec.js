import AxeBuilder from "@axe-core/playwright";
import { expect, test } from "@playwright/test";

// Piece C of the tool-calling phase: the browser sends its time zone, the Reason step tells what the tools did,
// and a saved answer shows a "Tools" line. Needs the backend on :8000 (throw-away account). The model stream and the saved
// messages are mocked in the page (no AI key, no cost); the loop itself is covered by backend/tests/test_tool_loop.py.
// The live test feeds the page one event at a time. The last test is a real chat with the real AI (only with E2E_REAL_AI=1).
const API = "http://localhost:8000";
let token = "";
let convId = "";
const auth = () => ({ Authorization: `Bearer ${token}` });
const sse = (events) => events.map((e) => `data: ${JSON.stringify(e)}\n\n`).join("");

test.beforeAll(async ({ request }) => {
  try {
    const r = await request.post(`${API}/api/auth/register`, { data: { email: `e2e-tools-${Date.now()}@example.com`, password: "E2eTools#2026", name: "E2E Tools" } });
    token = (await r.json()).access_token || "";
    convId = (await (await request.post(`${API}/api/conversations`, { headers: auth(), data: { persona_id: "general_assistant", memory_type: "buffer", title: "Tools chat" } })).json()).id;
  } catch {
    token = "";
  }
});
test.afterAll(async ({ request }) => {
  if (token) await request.delete(`${API}/api/auth/me?confirm=DELETE`, { headers: auth() }).catch(() => {});
});
test.beforeEach(async ({ page }) => {
  test.skip(!token, "backend not reachable on :8000");
  await page.setViewportSize({ width: 1280, height: 900 });
  await page.addInitScript((t) => localStorage.setItem("cai_token", t), token);
});

async function mockSaved(page, tools) {
  await page.route(`**/api/conversations/${convId}`, async (route) => {
    if (route.request().method() !== "GET") return route.continue();
    const real = await (await route.fetch()).json();
    const at = new Date().toISOString();
    const messages = [
      { id: "m1", conversation_id: convId, role: "user", content: "What is 12.5% of 84,000?", token_count: 5, created_at: at, attachments: [], feedback: null, sources: null, tools: null },
      { id: "m2", conversation_id: convId, role: "assistant", content: "It is 10,500.", token_count: 5, created_at: at, attachments: [], feedback: null, sources: null, tools },
    ];
    return route.fulfill({ json: { ...real, messages } });
  });
}

test("a saved answer that used tools shows a Tools line with friendly names", async ({ page }) => {
  await mockSaved(page, [{ name: "get_current_datetime", ok: true }, { name: "calculator", ok: true }]);
  await page.goto(`/c/${convId}`);
  const line = page.getByLabel("Tools used for this reply");
  await expect(line).toBeVisible();
  await expect(line).toContainText("Tools");
  await expect(line).toContainText("date and time, calculator");
});

test("a failed tool is marked as failed", async ({ page }) => {
  await mockSaved(page, [{ name: "calculator", ok: false }]);
  await page.goto(`/c/${convId}`);
  await expect(page.getByLabel("Tools used for this reply")).toContainText("calculator (failed)");
});

test("an answer without tools (or an old message) shows no Tools line", async ({ page }) => {
  await mockSaved(page, null);
  await page.goto(`/c/${convId}`);
  await expect(page.getByText("It is 10,500.")).toBeVisible();
  await expect(page.getByLabel("Tools used for this reply")).toHaveCount(0);
});

test("the Tools line has no accessibility violations and never overflows on a phone", async ({ page }) => {
  await mockSaved(page, [{ name: "calculator", ok: true }, { name: "search_memory", ok: true }, { name: "search_knowledge_base", ok: true }, { name: "get_current_datetime", ok: true }]);
  await page.setViewportSize({ width: 360, height: 800 });
  await page.goto(`/c/${convId}`);
  await expect(page.getByLabel("Tools used for this reply")).toBeVisible();
  expect(await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth)).toBeLessThanOrEqual(0);
  const result = await new AxeBuilder({ page }).include(".m-tools").analyze();
  expect(result.violations.map((v) => v.id)).toEqual([]);
});

test("sending a message includes the browser's time zone, and the Reason step says which tools were used", async ({ page }) => {
  let sent = null;
  await page.route("**/api/conversations/*/messages", async (r) => {
    if (r.request().method() !== "POST") return r.continue();
    sent = r.request().postDataJSON();
    await mockSaved(page, [{ name: "calculator", ok: true }]); // the page reloads the chat after the reply: the "server" has saved it
    const stage = (name, detail, ok = true) => ({ type: "stage", name, detail, ok });
    return r.fulfill({
      status: 200,
      contentType: "text/event-stream",
      body: sse([
        stage("message", "ok"), stage("context", "ok"), stage("lookup", "Skipped"),
        { type: "tool", name: "calculator", status: "start" }, { type: "tool", name: "calculator", status: "done", ok: true },
        stage("reason", "Looks like a calculation. Used: calculator. 364 tokens sent to the model"),
        { type: "token", token: "It is 10,500." }, stage("stream", "ok"), stage("remember", "ok"),
        { type: "done", data: {}, tools: [{ name: "calculator", ok: true }], sources: [] },
      ]),
    });
  });
  await page.goto(`/c/${convId}`);
  await page.locator("#message-input").fill("What is 12.5% of 84,000?");
  await page.keyboard.press("Enter");
  await expect(page.locator(".m-turn--ai").first()).toContainText("It is 10,500.");
  const expectedTz = await page.evaluate(() => Intl.DateTimeFormat().resolvedOptions().timeZone);
  expect(sent.timezone).toBe(expectedTz);
  const reason = page.locator('[aria-label^="Step 4 of 6, Reason"]').first();
  await expect(reason).toHaveAttribute("aria-label", /Used: calculator/);
  await reason.click();
  await expect(page.locator(".pipe__line")).toContainText("Reason: Looks like a calculation. Used: calculator");
  await expect(page.getByLabel("Tools used for this reply")).toContainText("calculator"); // and the saved reply shows its Tools line
});

test("while a tool runs the page says so, and stops saying it when the tool is done", async ({ page }) => {
  // page.route can only answer all at once, so the page's own fetch is given a stream the test writes to
  await page.addInitScript(() => {
    const real = window.fetch;
    window.fetch = (url, opts) => {
      if (opts?.method !== "POST" || !/\/conversations\/[^/]+\/messages$/.test(String(url))) return real(url, opts);
      const body = new ReadableStream({ start(c) {
        const enc = new TextEncoder();
        window.__send = (...events) => events.forEach((e) => c.enqueue(enc.encode(`data: ${JSON.stringify(e)}\n\n`)));
        window.__end = () => c.close();
      } });
      return Promise.resolve(new Response(body, { status: 200, headers: { "Content-Type": "text/event-stream" } }));
    };
  });
  const send = (...events) => page.evaluate((e) => window.__send(...e), events);
  const stage = (name, detail) => ({ type: "stage", name, detail, ok: true });
  await page.goto(`/c/${convId}`);
  await page.locator("#message-input").fill("What is 12.5% of 84,000?");
  await page.keyboard.press("Enter");
  await page.waitForFunction(() => !!window.__send);
  const line = page.locator(".pipe__line");
  await send(stage("message", "ok"), stage("context", "ok"), stage("lookup", "ok"), { type: "tool", name: "calculator", status: "start", ok: true });
  await expect(line).toHaveText("Using calculator…");
  await send({ type: "tool", name: "calculator", status: "done", ok: true });
  await expect(line).toHaveText("Reason…");
  await send(stage("reason", "Used: calculator"), { type: "token", token: "It is 10,500." });
  await expect(page.locator(".m-turn--ai").first()).toContainText("It is 10,500.");
  await send({ type: "done", data: {} });
  await page.evaluate(() => window.__end());
});

test("real AI: a question streams an answer worked out with the calculator, and it is still there after a reload", async ({ page }) => {
  test.skip(!process.env.E2E_REAL_AI, "set E2E_REAL_AI=1 to use the real Gemini (costs a little)");
  test.setTimeout(90_000);
  await page.goto(`/c/${convId}`);
  await page.locator("#message-input").fill("What is 12.5% of 84,000? Use the calculator.");
  await page.keyboard.press("Enter");
  await expect(page.locator(".m-turn--ai").last()).toContainText(/10,?500/, { timeout: 45_000 });
  await expect(page.getByLabel("Tools used for this reply")).toContainText("calculator", { timeout: 45_000 });
  await page.reload();
  await expect(page.locator(".m-turn--ai").last()).toContainText(/10,?500/);
  await expect(page.getByLabel("Tools used for this reply")).toContainText("calculator");
});
