import { expect, test } from "@playwright/test";

// Item 9: the Remember step shows real per-part status, and a memory-type switch tells you when its summary could not be made.
// Needs the backend on :8000 (throw-away account). The model/stream and the PATCH answer are mocked, so no AI key is needed;
// the server side is covered by backend/tests (test_stream, test_hybrid, test_summary_safe).
const API = "http://localhost:8000";
let token = "";
let convId = "";
const auth = () => ({ Authorization: `Bearer ${token}` });
const sse = (events) => events.map((e) => `data: ${JSON.stringify(e)}\n\n`).join("");

test.beforeAll(async ({ request }) => {
  try {
    const r = await request.post(`${API}/api/auth/register`, { data: { email: `e2e-remember-${Date.now()}@example.com`, password: "E2eRemember#2026", name: "E2E Remember" } });
    token = (await r.json()).access_token || "";
    convId = (await (await request.post(`${API}/api/conversations`, { headers: auth(), data: { persona_id: "general_assistant", memory_type: "buffer", title: "Remember chat" } })).json()).id;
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

const stages = (rememberOk, detail) =>
  ["message", "context", "lookup", "reason", "stream"].map((name) => ({ type: "stage", name, detail: `${name} ok`, ok: true }))
    .concat([{ type: "stage", name: "remember", detail, ok: rememberOk }]);

async function sendWith(page, rememberOk, detail) {
  await page.route("**/api/conversations/*/messages", (r) =>
    r.request().method() === "POST"
      ? r.fulfill({ status: 200, contentType: "text/event-stream", body: sse([...stages(rememberOk, detail).slice(0, 5), { type: "token", token: "Sure." }, stages(rememberOk, detail)[5], { type: "done", data: {} }]) })
      : r.continue());
  await page.goto(`/c/${convId}`);
  await page.locator("#message-input").fill("My dog is Bruno");
  await page.keyboard.press("Enter");
  await expect(page.locator(".m-turn--ai").first()).toContainText("Sure.");
}

test("a failed memory part turns the Remember step red and says which part", async ({ page }) => {
  await sendWith(page, false, "Graph could not be updated. Saved: 2 new entities");
  const step = page.locator('[aria-label^="Step 6 of 6, Remember"]').first();
  await expect(step).toHaveAttribute("aria-label", /did not finish\. Graph could not be updated/);
});

test("when every part was saved the Remember step stays done", async ({ page }) => {
  await sendWith(page, true, "2 new entities, 1 fact linked in the graph");
  await expect(page.locator('[aria-label^="Step 6 of 6, Remember"]').first()).toHaveAttribute("aria-label", /Remember: done\. 2 new entities/);
});

const patchMock = (page, body) =>
  page.route(`**/api/conversations/${convId}`, (r) => {
    if (r.request().method() !== "PATCH") return r.continue();
    return r.fetch().then((res) => res.json()).then((j) => r.fulfill({ status: 200, contentType: "application/json", body: JSON.stringify({ ...j, ...body }) }));
  });

async function switchTo(page, name) {
  await page.goto(`/c/${convId}`);
  await page.locator(".tb-pill--memory").click();
  await page.getByRole("listbox", { name: "Memory type" }).getByRole("option", { name: new RegExp(`^${name}`) }).click();
}

test("a failed recap on a memory switch shows a warning that says no Groq key is set", async ({ page }) => {
  await patchMock(page, { summary_failed: true, summary_failed_reason: "no_key" });
  await switchTo(page, "Entity");
  const toast = page.locator(".toast").first();
  await expect(toast).toContainText("Switched to Entity, but the summary failed");
  await expect(toast).toContainText("No Groq key is set");
  await expect(toast).toHaveAttribute("data-type", "warning");
});

test("another failed recap says the helper model did not answer", async ({ page }) => {
  await patchMock(page, { summary_failed: true, summary_failed_reason: "error" });
  await switchTo(page, "Summary");
  await expect(page.locator(".toast").first()).toContainText("The helper model did not answer");
});

test("a good switch still shows the normal success toast", async ({ page }) => {
  await switchTo(page, "Knowledge graph");
  await expect(page.locator(".toast").first()).toContainText("Memory type: Knowledge graph");
  await expect(page.locator(".toast").first()).toHaveAttribute("data-type", "success");
});
