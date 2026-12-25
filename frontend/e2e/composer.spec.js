import { expect, test } from "@playwright/test";

// Composer, token meter, Stop, drafts, welcome -> chat. Needs the backend on :8000 (registers a throw-away account); replies are mocked.
const API = "http://localhost:8000";
let token = "";
const auth = () => ({ Authorization: `Bearer ${token}` });
const ids = {};

const sse = (tokens) =>
  [{ type: "metadata", data: { token_audit: { total_used_tokens: 300, total_budget: 4000, percentage_used: 7.5, is_warning: false } } }, ...tokens.map((t) => ({ type: "token", token: t })), { type: "done", data: {} }]
    .map((e) => `data: ${JSON.stringify(e)}\n\n`)
    .join("");

test.beforeAll(async ({ request }) => {
  try {
    const r = await request.post(`${API}/api/auth/register`, { data: { email: `e2e-composer-${Date.now()}@example.com`, password: "E2eComposer#2026", name: "E2E Composer" } });
    token = (await r.json()).access_token || "";
    for (const title of ["Chat one", "Chat two"]) {
      const c = await (await request.post(`${API}/api/conversations`, { headers: auth(), data: { persona_id: "general_assistant", memory_type: "buffer", title } })).json();
      ids[title] = c.id;
    }
  } catch {
    token = "";
  }
});

test.beforeEach(async ({ page }) => {
  test.skip(!token, "backend not reachable on :8000");
  await page.addInitScript((t) => { if (!sessionStorage.getItem("seeded")) { localStorage.setItem("cai_token", t); sessionStorage.setItem("seeded", "1"); } }, token);
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.goto("/");
  await page.waitForSelector(".sb-row");
});

const openChat = async (page, title) => {
  await page.locator(".sb-row", { hasText: title }).locator(".sb-row__main").click();
  await expect(page.locator(".stage")).toHaveAttribute("data-mode", "chat");
  await expect(page.locator("#message-input")).toBeEnabled();
};
const area = (page) => page.locator("#message-input");
const recordAnimations = (page) =>
  page.evaluate(() => {
    window.__anims = [];
    const orig = Element.prototype.animate;
    Element.prototype.animate = function (keyframes, opts) {
      window.__anims.push({ cls: String(this.className).slice(0, 20), kf: JSON.stringify(keyframes), dur: opts && opts.duration });
      return orig.call(this, keyframes, opts);
    };
  });


test("the box: 16px radius, raised surface, 720px max, borderless 16px textarea, 32px round send", async ({ page }) => {
  await openChat(page, "Chat one");
  const r = await page.evaluate(() => {
    const b = document.querySelector(".cmp__box"), a = document.querySelector("#message-input"), s = document.querySelector(".ui-cmp-send");
    const cb = getComputedStyle(b), ca = getComputedStyle(a), cs = getComputedStyle(s);
    return { radius: cb.borderRadius, border: cb.borderTopWidth, bg: cb.backgroundColor, raised: getComputedStyle(document.documentElement).getPropertyValue("--raised").trim(), w: Math.round(b.getBoundingClientRect().width), aFs: ca.fontSize, aLh: ca.lineHeight, aBorder: ca.borderTopWidth, sW: s.getBoundingClientRect().width, sR: cs.borderRadius, shadow: cb.boxShadow !== "none" };
  });
  expect(r.radius).toBe("16px");
  expect(r.border).toBe("1px");
  expect(r.w).toBeLessThanOrEqual(720);
  expect(r.aFs).toBe("16px");
  expect(r.aLh).toBe("24px");
  expect(r.aBorder).toBe("0px");
  expect(r.sW).toBe(32);
  expect(r.shadow).toBe(true);
});

test("send is disabled when empty; the placeholder names the persona", async ({ page }) => {
  await openChat(page, "Chat one");
  await expect(page.getByRole("button", { name: "Send message" })).toBeDisabled();
  await expect(page.locator(".cmp__ph")).toContainText("Message General Assistant");
  await area(page).fill("hi");
  await expect(page.getByRole("button", { name: "Send message" })).toBeEnabled();
  await expect(page.locator(".cmp__ph")).toHaveCount(0);
});

test("grows up to 8 lines, then scrolls", async ({ page }) => {
  await openChat(page, "Chat one");
  const h = () => area(page).evaluate((e) => e.getBoundingClientRect().height);
  const one = await h();
  await area(page).fill(Array.from({ length: 5 }, (_, i) => `line ${i}`).join("\n"));
  expect(await h()).toBeGreaterThan(one + 60);
  await area(page).fill(Array.from({ length: 20 }, (_, i) => `line ${i}`).join("\n"));
  const big = await h();
  expect(big).toBeLessThanOrEqual(8 * 24 + 1);
  expect(await area(page).evaluate((e) => e.scrollHeight > e.clientHeight)).toBe(true);
});

test("Enter sends, Shift+Enter adds a line, Enter during IME composition does nothing, Esc blurs", async ({ page }) => {
  await openChat(page, "Chat one");
  let posts = 0;
  await page.route("**/api/conversations/*/messages", (r) => { if (r.request().method() === "POST") { posts++; return r.fulfill({ status: 200, contentType: "text/event-stream", body: sse(["Hello ", "there."]) }); } return r.continue(); });
  await area(page).fill("first");
  await page.keyboard.press("Shift+Enter");
  await page.keyboard.type("second");
  expect(await area(page).inputValue()).toBe("first\nsecond");
  expect(posts).toBe(0);
  await area(page).evaluate((e) => e.dispatchEvent(new KeyboardEvent("keydown", { key: "Enter", isComposing: true, keyCode: 229, bubbles: true, cancelable: true })));
  await page.waitForTimeout(200);
  expect(posts).toBe(0);
  await recordAnimations(page);
  await page.keyboard.press("Enter");
  await expect.poll(() => posts).toBe(1);
  const compress = await page.evaluate(() => window.__anims.find((a) => a.kf.includes("scaleY(.985)")));
  expect(compress && compress.dur).toBe(160); // the one-frame press
  await expect(area(page)).toHaveValue("");
  await area(page).focus();
  await page.keyboard.press("Escape");
  await expect(area(page)).not.toBeFocused();
});

test("focus ring: accent border and a 3px ring on the box", async ({ page }) => {
  await openChat(page, "Chat one");
  await area(page).focus();
  await page.waitForTimeout(300);
  const s = await page.evaluate(() => { const c = getComputedStyle(document.querySelector(".cmp__box")); return { border: c.borderTopColor, shadow: c.boxShadow }; });
  expect(s.shadow).toMatch(/0px 0px 0px 3px/);
  expect(s.border).not.toBe("rgb(227, 223, 214)");
});

test("drafts persist per chat and clear on send", async ({ page }) => {
  await openChat(page, "Chat one");
  await area(page).fill("draft for one");
  await openChat(page, "Chat two");
  await expect(area(page)).toHaveValue("");
  await area(page).fill("draft for two");
  await openChat(page, "Chat one");
  await expect(area(page)).toHaveValue("draft for one");
  expect(await page.evaluate((id) => localStorage.getItem(`draft:${id}`), ids["Chat one"])).toBe("draft for one");
  await page.reload();
  await page.waitForSelector(".sb-row");
  await openChat(page, "Chat two");
  await expect(area(page)).toHaveValue("draft for two");
  await page.route("**/api/conversations/*/messages", (r) => (r.request().method() === "POST" ? r.fulfill({ status: 200, contentType: "text/event-stream", body: sse(["ok"]) }) : r.continue()));
  await area(page).focus();
  await page.keyboard.press("Enter");
  await expect.poll(() => page.evaluate((id) => localStorage.getItem(`draft:${id}`), ids["Chat two"])).toBeNull();
});

test("token meter: progressbar semantics, thresholds change the colour, tooltip text", async ({ page }) => {
  let used = 800;
  await page.route("**/memory/tokens", (r) => r.fulfill({ json: { total_used_tokens: used, total_budget: 4000, percentage_used: used / 40, is_warning: used >= 3200 } }));
  await openChat(page, "Chat one");
  const bar = page.getByRole("progressbar", { name: "Tokens used in this chat" });
  await expect(bar).toHaveAttribute("aria-valuenow", "800");
  await expect(bar).toHaveAttribute("aria-valuemax", "4000");
  await expect(page.locator(".meter__text")).toContainText("800 / 4,000");
  const color = () => page.evaluate(() => getComputedStyle(document.querySelector(".meter__bar")).stroke);
  const neutral = await color();
  used = 3000; // 75%
  await openChat(page, "Chat two");
  await openChat(page, "Chat one");
  await expect(page.locator(".meter")).toHaveAttribute("data-level", "1");
  expect(await color()).not.toBe(neutral);
  used = 3800; // 95%
  await openChat(page, "Chat two");
  await openChat(page, "Chat one");
  await expect(page.locator(".meter")).toHaveAttribute("data-level", "2");
  await bar.hover(); // opens after the 400ms delay (keyboard focus opens it too)
  const tip = page.locator(".meter .ui-tooltip");
  await expect(tip).toHaveAttribute("data-open", "true");
  await expect(tip).toContainText("Tokens used in this chat: 3,800 of 4,000");
  await expect(tip).toContainText("Older messages from the middle");
});

test("over the limit: Send disables and the meter says by how much", async ({ page }) => {
  await page.route("**/memory/tokens", (r) => r.fulfill({ json: { total_used_tokens: 3000, total_budget: 4000, percentage_used: 75, is_warning: false } }));
  await openChat(page, "Chat one");
  await area(page).fill("x".repeat(4400)); // ~1100 tokens
  await expect(page.locator(".meter__over")).toContainText("Over limit by 100");
  await expect(page.getByRole("button", { name: "Send message" })).toBeDisabled();
  await area(page).fill("x".repeat(3800)); // ~950 tokens, fits
  await expect(page.locator(".meter__over")).toHaveCount(0);
  await expect(page.getByRole("button", { name: "Send message" })).toBeEnabled();
});

test("Stop: Send becomes Stop while the reply streams; stopping before the first word returns the text", async ({ page }) => {
  await openChat(page, "Chat one");
  // never answer a POST: the reply "streams" forever, so Stop is what ends it
  await page.route("**/api/conversations/*/messages", (r) => (r.request().method() === "POST" ? undefined : r.continue()));
  await area(page).fill("please answer slowly");
  await page.keyboard.press("Enter");
  const stop = page.getByRole("button", { name: "Stop generating" });
  await expect(stop).toBeVisible();
  await expect(stop).toHaveAttribute("aria-busy", "true");
  await expect(page.locator(".cmp__box")).toHaveAttribute("aria-busy", "true");
  await stop.click();
  await expect(page.getByRole("button", { name: "Send message" })).toBeVisible();
  await expect(area(page)).toHaveValue("please answer slowly");
});

test("welcome: the box sits under the greeting; the first send opens a chat and the box moves down", async ({ page }) => {
  await expect(page.locator(".stage")).toHaveAttribute("data-mode", "welcome");
  const head = await page.locator(".welcome__head").boundingBox();
  const box = await page.locator(".cmp__box").boundingBox();
  expect(box.y).toBeGreaterThan(head.y + head.height - 1); // below the greeting
  expect(box.y).toBeLessThan(600); // roughly centred, not at the bottom
  await expect(page.locator(".cmp__hints")).not.toHaveAttribute("data-done", /.*/);
  let sent = false;
  await page.route("**/api/conversations/*/messages", (r) => (r.request().method() === "POST" ? (sent = true, r.fulfill({ status: 200, contentType: "text/event-stream", body: sse(["Hello from the mock."]) })) : r.continue()));
  // The app reloads the chat after a reply. The mocked reply was never saved, so the reload must be mocked too (else the message vanishes again)
  await page.route(/\/api\/conversations\/[\w-]+$/, async (r) => {
    if (r.request().method() !== "GET") return r.continue();
    const real = await (await r.fetch()).json();
    const msg = (id, role, content) => ({ id, conversation_id: real.id, role, content, token_count: 5, created_at: new Date().toISOString(), attachments: [], feedback: null, sources: null, tools: null });
    return r.fulfill({ json: { ...real, messages: sent ? [msg("m1", "user", "Hi from the welcome screen"), msg("m2", "assistant", "Hello from the mock.")] : real.messages } });
  });
  await area(page).fill("Hi from the welcome screen");
  await recordAnimations(page);
  await page.keyboard.press("Enter");
  await expect(page.locator(".stage")).toHaveAttribute("data-mode", "chat");
  await expect(page.locator(".welcome__head")).toHaveAttribute("data-state", "gone", { timeout: 3000 });
  await expect(page.locator(".m-turn--user .m-bubble").first()).toHaveText("Hi from the welcome screen");
  await expect.poll(async () => (await page.locator(".cmp__box").boundingBox()).y).toBeGreaterThan(700);
  await expect(page.locator(".cmp__hints")).toHaveAttribute("data-done", "true"); // the hints leave after the first send
  const flip = await page.evaluate(() => window.__anims.find((a) => a.cls.startsWith("cmp") && a.kf.includes("translate(")));
  expect(flip).toBeTruthy(); // the box travelled (FLIP, transform only)
  expect(flip.kf).not.toMatch(/top|left|width|height/);
});

test("reduced motion: the box does not travel when the first send opens a chat", async ({ page }) => {
  await page.emulateMedia({ reducedMotion: "reduce" });
  await page.route("**/api/conversations/*/messages", (r) => (r.request().method() === "POST" ? r.fulfill({ status: 200, contentType: "text/event-stream", body: sse(["ok"]) }) : r.continue()));
  await expect(page.locator(".stage")).toHaveAttribute("data-mode", "welcome");
  await recordAnimations(page);
  await area(page).fill("hello");
  await page.keyboard.press("Enter");
  await expect(page.locator(".stage")).toHaveAttribute("data-mode", "chat");
  expect(await page.evaluate(() => window.__anims.filter((a) => a.kf.includes("translate(") || a.kf.includes("scaleY")).length)).toBe(0);
});

test("the ring pulses once when usage crosses 70%, and not when a chat just opens at 75%", async ({ page }) => {
  let used = 2000;
  await page.route("**/memory/tokens", (r) => r.fulfill({ json: { total_used_tokens: used, total_budget: 4000, percentage_used: used / 40, is_warning: false } }));
  await page.route("**/api/conversations/*/messages", (r) => {
    if (r.request().method() !== "POST") return r.continue();
    used = 3000;
    const body = [{ type: "metadata", data: { token_audit: { total_used_tokens: 3000, total_budget: 4000, percentage_used: 75, is_warning: false } } }, { type: "token", token: "ok" }, { type: "done", data: {} }].map((e) => `data: ${JSON.stringify(e)}\n\n`).join("");
    return r.fulfill({ status: 200, contentType: "text/event-stream", body });
  });
  await openChat(page, "Chat one");
  await expect(page.locator(".meter__ring")).not.toHaveAttribute("data-pulse", /.*/);
  await area(page).fill("go");
  await page.keyboard.press("Enter");
  await expect(page.locator(".meter")).toHaveAttribute("data-level", "1");
  await expect(page.locator(".meter__ring")).toHaveAttribute("data-pulse", "true");
  expect(await page.locator(".meter__ring").evaluate((e) => getComputedStyle(e).animationName)).toBe("meter-pulse");
  // opening a chat that is already at 75% does not pulse
  await openChat(page, "Chat two");
  await openChat(page, "Chat one");
  await expect(page.locator(".meter")).toHaveAttribute("data-level", "1");
  await expect(page.locator(".meter__ring")).not.toHaveAttribute("data-pulse", /.*/);
});

test("reduced motion: no pulse, shake or roll animations", async ({ page }) => {
  await page.emulateMedia({ reducedMotion: "reduce" });
  await openChat(page, "Chat one");
  const r = await page.evaluate(() => {
    const probe = (cls, parent) => { const e = document.createElement("span"); e.className = cls; e.setAttribute("data-pulse", ""); e.setAttribute("data-shake", ""); (parent || document.body).appendChild(e); const n = getComputedStyle(e).animationName; e.remove(); return n; };
    return { roll: probe("roll__new"), over: probe("meter__over") };
  });
  expect(r.roll).toBe("none");
  expect(r.over).toBe("none");
});

// Remove the throw-away account this file registered (and its chats), so test runs do not pile up users in the database
test.afterAll(async ({ request }) => {
  if (token) await request.delete(`${API}/api/auth/me?confirm=DELETE`, { headers: { Authorization: `Bearer ${token}` } }).catch(() => {});
});
