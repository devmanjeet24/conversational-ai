import { expect, test } from "@playwright/test";

// What the screen does when a turn fails. The answer to the send is a fixed stream, so the test is the same every time.
const API = "http://localhost:8000";
let token;
let convId;

test.beforeAll(async ({ request }) => {
  const reg = await request.post(`${API}/api/auth/register`, { data: { email: `e2e-fail-${Date.now()}@example.com`, password: "E2e#Passw0rd", name: "Ada" } });
  token = (await reg.json()).access_token;
  const conv = await request.post(`${API}/api/conversations`, { headers: { Authorization: `Bearer ${token}` }, data: { title: "Failing chat" } });
  convId = (await conv.json()).id;
});

test.beforeEach(async ({ context }) => {
  await context.addCookies([{ name: "cai_session", value: token, url: API, httpOnly: true, sameSite: "Lax" }]);
  await context.addInitScript(() => localStorage.setItem("cai_session", "1"));
});

const sse = (events) => events.map((e) => `data: ${JSON.stringify(e)}\n\n`).join("");
const stage = (name) => ({ type: "stage", name, detail: "ok", ok: true });

async function send(page, events) {
  let calls = 0;
  await page.route("**/api/conversations/*/messages", (r) => {
    if (r.request().method() !== "POST") return r.continue();
    calls += 1;
    return r.fulfill({ status: 200, contentType: "text/event-stream", body: sse(events) });
  });
  await page.goto(`/c/${convId}`);
  await page.locator("#message-input").fill("What did I say?");
  await page.keyboard.press("Enter");
  return () => calls;
}

test("a Context step failure is shown with its step, keeps the text, and Retry sends it again", async ({ page }) => {
  const calls = await send(page, [stage("message"), { type: "error", error: "Could not prepare the answer (Context step). Please try again." }]);
  const alert = page.getByRole("alert").filter({ hasText: "The reply did not arrive" });
  await expect(alert).toContainText("Could not prepare the answer (Context step)");
  await expect(page.locator(".m-turn").filter({ hasText: "What did I say?" })).toHaveCount(1); // shown once, after the chat has reloaded
  await alert.getByRole("button", { name: "Retry" }).click();
  await expect.poll(calls).toBe(2);
});

test("a stream that just stops is a failure with Retry, not a silent success", async ({ page }) => {
  await send(page, [stage("message"), { type: "token", token: "Half an answer" }]);
  const alert = page.getByRole("alert").filter({ hasText: "The reply did not arrive" });
  await expect(alert).toContainText("The connection ended before the answer was finished.");
  await expect(alert.getByRole("button", { name: "Retry" })).toBeVisible();
});

test("a reply that could not be saved says exactly that", async ({ page }) => {
  await send(page, [stage("message"), { type: "token", token: "An answer" }, stage("stream"), { type: "error", error: "Your answer could not be saved. Please try again." }]);
  await expect(page.getByRole("alert").filter({ hasText: "Your answer could not be saved" })).toBeVisible();
});
