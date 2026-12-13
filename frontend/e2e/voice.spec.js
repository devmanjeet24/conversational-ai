import { expect, test } from "@playwright/test";

// Voice typing and Read aloud. The browser's speech tools are replaced by small fakes, so the tests do not need a microphone or a voice.
// The fakes record what the app does with them.
const API = "http://localhost:8000";
let token = "";
let convId = "";

test.beforeAll(async ({ request }) => {
  const r = await request.post(`${API}/api/auth/register`, { data: { email: `e2e-voice-${Date.now()}-${Math.random().toString(36).slice(2, 8)}@example.com`, password: "E2eVoice#2026", name: "E2E Voice" } });
  token = (await r.json()).access_token;
  const c = await request.post(`${API}/api/conversations`, { headers: { Authorization: `Bearer ${token}` }, data: { title: "Voice chat" } });
  convId = (await c.json()).id;
});
test.afterAll(async ({ request }) => {
  if (token) await request.delete(`${API}/api/auth/me?confirm=DELETE`, { headers: { Authorization: `Bearer ${token}` } }).catch(() => {});
});

const FAKES = () => {
  window.__rec = [];
  window.__spoken = [];
  window.__cancels = 0;
  window.SpeechRecognition = class {
    constructor() { window.__rec.push(this); this.started = false; this.aborted = false; }
    start() { this.started = true; }
    stop() { this.started = false; setTimeout(() => this.onend?.(), 0); }
    abort() { this.aborted = true; this.started = false; setTimeout(() => this.onend?.(), 0); }
    say(parts) { this.onresult?.({ results: parts.map((t) => [{ transcript: t }]) }); }
    fail(error) { this.onerror?.({ error }); this.onend?.(); }
  };
  window.SpeechSynthesisUtterance = class { constructor(text) { this.text = text; } };
  // speechSynthesis is a read-only property of window in Chrome: replace it with defineProperty
  Object.defineProperty(window, "speechSynthesis", {
    configurable: true,
    value: {
      speak(u) { window.__spoken.push(u); },
      cancel() { window.__cancels++; window.__spoken.forEach((u) => u.onerror?.({ error: "canceled" })); },
    },
  });
};

test.beforeEach(async ({ page }) => {
  await page.setViewportSize({ width: 1280, height: 800 });
  await page.addInitScript((t) => localStorage.setItem("cai_token", t), token);
  await page.addInitScript(FAKES);
});

const open = async (page) => {
  await page.goto(`/c/${convId}`);
  await expect(page.getByLabel("Chat title")).toHaveValue("Voice chat");
};

test("voice typing: what is said appears after what was typed, live, and stays when stopped", async ({ page }) => {
  await open(page);
  await page.locator("#message-input").fill("Plan a trip");
  const mic = page.getByRole("button", { name: "Voice typing" });
  await mic.click();
  await expect(page.getByRole("button", { name: "Stop voice typing" })).toHaveAttribute("aria-pressed", "true");
  await expect(page.getByRole("status").filter({ hasText: "Listening" })).toContainText("sends your voice to Google");
  await page.evaluate(() => window.__rec[0].say(["to Go"]));
  await expect(page.locator("#message-input")).toHaveValue("Plan a trip to Go"); // interim words show at once
  await page.evaluate(() => window.__rec[0].say(["to Goa ", "for three days"]));
  await expect(page.locator("#message-input")).toHaveValue("Plan a trip to Goa for three days");
  await page.getByRole("button", { name: "Stop voice typing" }).click();
  await expect(page.getByRole("button", { name: "Voice typing" })).toHaveAttribute("aria-pressed", "false");
  await expect(page.locator("#message-input")).toHaveValue("Plan a trip to Goa for three days");
});

test("sending while listening drops what is still on its way", async ({ page }) => {
  await page.route(`**/api/conversations/${convId}/messages`, (r) => {
    if (r.request().method() !== "POST") return r.continue();
    const ev = (o) => `data: ${JSON.stringify(o)}\n\n`;
    return r.fulfill({ status: 200, headers: { "content-type": "text/event-stream" }, body: ev({ type: "metadata", data: {} }) + ev({ type: "token", token: "ok" }) + ev({ type: "done", data: {} }) });
  });
  await open(page);
  await page.getByRole("button", { name: "Voice typing" }).click();
  await page.evaluate(() => window.__rec[0].say(["hello there"]));
  await expect(page.locator("#message-input")).toHaveValue("hello there");
  await page.keyboard.press("Enter");
  await page.evaluate(() => window.__rec[0].say(["hello there and more"])); // a late result after sending
  await expect(page.locator("#message-input")).toHaveValue("");
  expect(await page.evaluate(() => window.__rec[0].aborted)).toBe(true);
});

test("typing while listening takes over from the microphone", async ({ page }) => {
  await open(page);
  await page.getByRole("button", { name: "Voice typing" }).click();
  await page.evaluate(() => window.__rec[0].say(["hello"]));
  await expect(page.locator("#message-input")).toHaveValue("hello"); // let the box show it before typing (under load React lags a moment)
  await page.locator("#message-input").pressSequentially(" typed");
  expect(await page.evaluate(() => window.__rec[0].aborted)).toBe(true);
  await page.evaluate(() => window.__rec[0].say(["hello and a late word"]));
  await expect(page.locator("#message-input")).toHaveValue("hello typed");
  await expect(page.getByRole("button", { name: "Voice typing" })).toHaveAttribute("aria-pressed", "false");
});

test("a blocked microphone says what to do", async ({ page }) => {
  await open(page);
  await page.getByRole("button", { name: "Voice typing" }).click();
  await page.evaluate(() => window.__rec[0].fail("not-allowed"));
  await expect(page.getByRole("alert").filter({ hasText: "microphone is blocked" })).toBeVisible();
  await expect(page.getByRole("button", { name: "Voice typing" })).toHaveAttribute("aria-pressed", "false");
});

test("silence ends listening without an error", async ({ page }) => {
  await open(page);
  await page.getByRole("button", { name: "Voice typing" }).click();
  await page.evaluate(() => window.__rec[0].fail("no-speech"));
  await expect(page.getByRole("button", { name: "Voice typing" })).toHaveAttribute("aria-pressed", "false");
  await expect(page.getByRole("alert")).toHaveCount(0);
});

const seed = (page, reply) =>
  page.route(`**/api/conversations/${convId}`, async (route) => {
    if (route.request().method() !== "GET") return route.continue();
    const res = await route.fetch();
    const at = (i) => new Date(Date.now() - 60000 + i * 1000).toISOString();
    await route.fulfill({
      response: res,
      json: { ...(await res.json()), messages: [
        { id: "m1", conversation_id: convId, role: "user", content: "hi", token_count: 1, created_at: at(1), attachments: [] },
        { id: "m2", conversation_id: convId, role: "assistant", content: reply, token_count: 5, created_at: at(2), attachments: [] },
      ] },
    });
  });

test("without browser support there is no microphone button and no read aloud", async ({ page }) => {
  await page.addInitScript(() => {
    delete window.SpeechRecognition;
    delete window.webkitSpeechRecognition;
    window.SpeechSynthesisUtterance = undefined;
  });
  await seed(page, "A reply");
  await open(page);
  await expect(page.getByRole("button", { name: "Attach files" })).toBeVisible();
  await expect(page.locator(".m-turn--ai .m-actions")).toBeVisible();
  await expect(page.getByRole("button", { name: "Voice typing" })).toHaveCount(0);
  await expect(page.getByRole("button", { name: "Read aloud" })).toHaveCount(0);
});

test("Read aloud speaks the reply (without code), and the button stops it", async ({ page }) => {
  await seed(page, "Here is a **plan**:\n\n- Rain jacket\n- Dry bag\n\n```python\nprint('secret code')\n```\n\nEnjoy the trip.");
  await open(page);
  const read = page.getByRole("button", { name: "Read aloud" });
  await read.click();
  const said = await page.evaluate(() => window.__spoken.map((u) => u.text).join(" | "));
  expect(said).toContain("Here is a plan");
  expect(said).toContain("Rain jacket");
  expect(said).toContain("Code block");
  expect(said).not.toContain("secret code");
  expect(said).toContain("Enjoy the trip");
  await expect(page.getByRole("button", { name: "Stop reading" })).toHaveAttribute("aria-pressed", "true");
  await page.getByRole("button", { name: "Stop reading" }).click();
  await expect(page.getByRole("button", { name: "Read aloud" })).toHaveAttribute("aria-pressed", "false");
  expect(await page.evaluate(() => window.__cancels)).toBeGreaterThan(1);
});

test("Hindi text is read with a Hindi voice, and the button resets when the speech ends", async ({ page }) => {
  await seed(page, "नमस्ते! यह एक छोटा जवाब है।");
  await open(page);
  await page.getByRole("button", { name: "Read aloud" }).click();
  expect(await page.evaluate(() => window.__spoken[0].lang)).toBe("hi-IN");
  await page.evaluate(() => window.__spoken.at(-1).onend());
  await expect(page.getByRole("button", { name: "Read aloud" })).toHaveAttribute("aria-pressed", "false");
});

test("phone: the microphone button fits and is big enough to tap", async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await open(page);
  const box = await page.getByRole("button", { name: "Voice typing" }).boundingBox();
  expect(box.x).toBeGreaterThanOrEqual(0);
  expect(box.x + box.width).toBeLessThanOrEqual(390);
  expect(box.height).toBeGreaterThanOrEqual(28);
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true);
});
