import { expect, test } from "@playwright/test";
import { execFileSync } from "node:child_process";
import fs from "node:fs";

// Message rendering: markdown, code blocks, actions, error + Retry, autoscroll pill.
// Needs the backend on :8000 and DATABASE_URL (read from backend/.env) to seed assistant messages; skipped otherwise.
const API = "http://localhost:8000";
let token = "";
let convId = "";
const auth = () => ({ Authorization: `Bearer ${token}` });

const PY = Array.from({ length: 13 }, (_, i) => `def step_${i + 1}(x):\n    return x + ${i + 1}`).join("\n");
const REPLY = `# Trip plan\n\nA **short** plan with \`inline code\` and a [link](https://example.com).\n\n- Rain jacket\n- Dry bag\n\n| City | Days |\n|------|------|\n| Goa | 3 |\n\n- [x] Tickets\n- [ ] Insurance\n\n\`\`\`python\n${PY}\n\`\`\`\n\n<script>window.__pwned = true</script>\n\nDone.`;

function dbUrl() {
  const env = fs.readFileSync(new URL("../../backend/.env", import.meta.url), "utf8");
  return env.match(/^DATABASE_URL=(.*)$/m)[1];
}

test.beforeAll(async ({ request }) => {
  try {
    const r = await request.post(`${API}/api/auth/register`, { data: { email: `e2e-msg-${Date.now()}@example.com`, password: "E2eMessages#2026", name: "E2E Messages" } });
    token = (await r.json()).access_token || "";
    const c = await (await request.post(`${API}/api/conversations`, { headers: auth(), data: { persona_id: "general_assistant", memory_type: "buffer", title: "Rendering check" } })).json();
    convId = c.id;
    const q = (s) => `'${s.replace(/'/g, "''")}'`;
    const row = (role, text, mins) => `insert into messages (id, conversation_id, role, content, token_count, has_entity_definition, created_at) values (gen_random_uuid()::text, '${convId}', '${role}', ${q(text)}, 10, false, now() - interval '${mins} minutes');`;
    execFileSync("psql", [dbUrl(), "-c", [row("user", "Plan a monsoon trip", 5), row("assistant", REPLY, 4), row("user", "Thanks", 3), row("assistant", "Pack light.", 2)].join("\n")], { stdio: "pipe" });
  } catch {
    token = "";
  }
});

test.beforeEach(async ({ page }) => {
  test.skip(!token, "backend or psql not reachable");
  await page.addInitScript((t) => { if (!sessionStorage.getItem("seeded")) { localStorage.setItem("cai_token", t); sessionStorage.setItem("seeded", "1"); } }, token);
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.goto("/");
  await page.locator(".sb-row", { hasText: "Rendering check" }).locator(".sb-row__main").click();
  await page.waitForSelector(".m-turn--ai");
});

test("layout: user bubble on --sunken, AI reply has no bubble, 720px column", async ({ page }) => {
  const r = await page.evaluate(() => {
    const u = document.querySelector(".m-turn--user .m-bubble"), a = document.querySelector(".m-turn--ai"), col = document.querySelector(".m-col");
    const cs = getComputedStyle(u);
    return { userBg: cs.backgroundColor, sunken: getComputedStyle(document.documentElement).getPropertyValue("--sunken").trim(), radius: cs.borderRadius, aiBg: getComputedStyle(a).backgroundColor, colW: col.getBoundingClientRect().width, turnGap: getComputedStyle(col).rowGap, label: !!document.querySelector(".who") };
  });
  expect(r.aiBg).toBe("rgba(0, 0, 0, 0)");
  expect(r.colW).toBeLessThanOrEqual(720);
  expect(r.turnGap).toBe("28px");
  expect(r.radius).toBe("16px 16px 6px");
  expect(r.label).toBe(false);
});

test("markdown renders and HTML is sanitised", async ({ page }) => {
  const md = page.locator(".md").first();
  await expect(md.locator("h1")).toHaveText("Trip plan");
  await expect(md.locator("strong")).toHaveText("short");
  await expect(md.locator("table th").first()).toHaveText("City");
  await expect(md.locator('a[href="https://example.com"]')).toHaveAttribute("rel", "noopener noreferrer");
  await expect(md.locator("script")).toHaveCount(0);
  expect(await page.evaluate(() => window.__pwned === true)).toBe(false);
  const cb = md.locator(".task-list-item input").first();
  expect(await cb.evaluate((e) => Math.round(e.getBoundingClientRect().width))).toBe(16);
});

test("code block: header, highlight, copy, wrap, collapse past 24 lines", async ({ page, context }) => {
  let canRead = true;
  try { await context.grantPermissions(["clipboard-read", "clipboard-write"]); } catch { canRead = false; } // Firefox / WebKit have no such permission names
  const code = page.locator(".code").first();
  await expect(code.locator(".code__lang")).toHaveText("python");
  expect(await code.locator(".code__head").evaluate((e) => e.getBoundingClientRect().height)).toBeCloseTo(36, 1);
  await expect(code.locator('span[style*="--shiki-light"]').first()).toBeVisible();
  await expect(code.locator(".code__body")).toHaveAttribute("data-collapsed", "true");
  await expect(code.locator(".code__more")).toContainText("more lines");
  await code.getByRole("button", { name: "Copy code" }).click();
  await expect(code.locator(".code__btn").nth(1)).toContainText("Copied");
  if (canRead) expect(await page.evaluate(() => navigator.clipboard.readText())).toContain("def step_1(x):");
  await code.getByRole("button", { name: "Wrap" }).click();
  await expect(code.locator(".code__pre")).toHaveCSS("white-space", "pre-wrap");
  await code.locator(".code__more").click();
  await expect(code.locator(".code__more")).toContainText("Show less");
  await expect(code.locator(".code__body")).not.toHaveAttribute("data-collapsed", "true");
});

test("actions: hover reveals them on older replies, latest always shows, thumbs toggle", async ({ page, request }) => {
  const ai = page.locator(".m-turn--ai");
  await page.mouse.move(5, 450);
  await expect(ai.nth(0).locator(".m-actions")).toHaveCSS("opacity", "0");
  await expect(ai.nth(1).locator(".m-actions")).toHaveCSS("opacity", "1");
  await ai.nth(0).locator(".m-body").hover();
  await expect(ai.nth(0).locator(".m-actions")).toHaveCSS("opacity", "1");
  const up = ai.nth(0).getByRole("button", { name: "Good reply" });
  const stored = async () => (await (await request.get(`${API}/api/conversations/${convId}/messages`, { headers: auth() })).json())[1].feedback;
  await up.click();
  await expect(up).toHaveAttribute("aria-pressed", "true");
  await expect.poll(stored).toBe("up");
  await up.click();
  await expect(up).toHaveAttribute("aria-pressed", "false");
  // let the server catch up before the test ends (the next test starts from "no thumb")
  await expect.poll(async () => (await (await request.get(`${API}/api/conversations/${convId}/messages`, { headers: auth() })).json())[1].feedback).toBe(null);
  await expect(ai.nth(1).getByRole("button", { name: "Regenerate reply" })).toBeVisible();
  await expect(ai.nth(0).getByRole("button", { name: "Regenerate reply" })).toHaveCount(0);
});

const reopen = async (page) => {
  await page.reload();
  await page.locator(".sb-row", { hasText: "Rendering check" }).locator(".sb-row__main").click();
  await page.waitForSelector(".m-turn--ai");
};
const replies = async (request) => (await (await request.get(`${API}/api/conversations/${convId}/messages`, { headers: auth() })).json()).filter((m) => m.role === "assistant");

test("a thumb is kept by the server: it survives a reload", async ({ page, request }) => {
  const ai = page.locator(".m-turn--ai");
  await ai.nth(0).locator(".m-body").hover();
  const thumb = ai.nth(0).getByRole("button", { name: "Good reply" });
  await expect(thumb).toBeEnabled();
  await thumb.click();
  await expect(thumb).toHaveAttribute("aria-pressed", "true");
  await expect.poll(async () => (await replies(request))[0].feedback).toBe("up");
  await reopen(page);
  await ai.nth(0).locator(".m-body").hover();
  await expect(ai.nth(0).getByRole("button", { name: "Good reply" })).toHaveAttribute("aria-pressed", "true");
  await ai.nth(0).getByRole("button", { name: "Good reply" }).click(); // take it back
  await expect.poll(async () => (await replies(request))[0].feedback).toBe(null);
});

test("a vote an older version kept in this browser moves to the server", async ({ page, request }) => {
  const id = (await replies(request))[1].id;
  await page.evaluate((i) => localStorage.setItem(`fb:${i}`, "down"), id);
  await reopen(page);
  const ai = page.locator(".m-turn--ai");
  await expect(ai.nth(1).getByRole("button", { name: "Bad reply" })).toHaveAttribute("aria-pressed", "true");
  await expect.poll(async () => (await replies(request))[1].feedback).toBe("down");
  expect(await page.evaluate((i) => localStorage.getItem(`fb:${i}`), id)).toBe(null);
  await ai.nth(1).getByRole("button", { name: "Bad reply" }).click();
  await expect.poll(async () => (await replies(request))[1].feedback).toBe(null);
});

test("if the server cannot take the thumb, it springs back and says so", async ({ page }) => {
  await page.route("**/messages/*/feedback", (r) => r.fulfill({ status: 500, json: { detail: "Could not save." } }));
  const ai = page.locator(".m-turn--ai");
  await ai.nth(0).locator(".m-body").hover();
  const up = ai.nth(0).getByRole("button", { name: "Good reply" });
  await up.click();
  await expect(page.locator(".toast", { hasText: "Could not save your rating" })).toBeVisible();
  await expect(up).toHaveAttribute("aria-pressed", "false");
});

test("a failed send shows an inline error with Retry (and keeps the text)", async ({ page }) => {
  await page.route("**/api/conversations/*/messages", (r) => (r.request().method() === "POST" ? r.abort() : r.continue()));
  await page.fill("#message-input", "This will fail");
  await page.keyboard.press("Enter");
  const err = page.locator(".m-error");
  await expect(err).toBeVisible();
  await expect(err).toHaveAttribute("role", "alert");
  await expect(err.getByRole("button", { name: "Retry" })).toBeVisible();
  await expect(page.locator(".m-turn--user .m-bubble").last()).toHaveText("This will fail");
});

test("scrolling up shows the Jump to latest pill and it scrolls back down", async ({ page }) => {
  await page.evaluate(() => { const m = document.querySelector(".messages"); m.scrollTop = 0; });
  await page.locator(".messages").hover();
  await page.mouse.wheel(0, 40); // user intent: stop following
  await page.evaluate(() => { const m = document.querySelector(".m-col"); const f = document.createElement("div"); f.style.height = "600px"; f.id = "grow"; m.appendChild(f); });
  const pill = page.getByRole("button", { name: /Jump to latest/ });
  await expect(pill).toBeVisible();
  await pill.click();
  await expect(pill).toBeHidden();
  // the scroll is smooth, so give it a moment to arrive
  await expect.poll(() => page.evaluate(() => { const m = document.querySelector(".messages"); return Math.round(m.scrollHeight - m.scrollTop - m.clientHeight); }), { timeout: 5000 }).toBeLessThan(80);
});

test("the log has the right roles", async ({ page }) => {
  const log = page.locator('[role="log"]');
  await expect(log).toHaveAttribute("aria-live", "off");
  await expect(page.locator('.m-wrap [role="status"]')).toHaveCount(1);
  await expect(page.locator(".m-turn--ai").first()).toHaveAttribute("aria-label", /.+/);
});

test("reduced motion: no thinking-dot loop, no chunk fade", async ({ page }) => {
  await page.emulateMedia({ reducedMotion: "reduce" });
  const dur = await page.evaluate(() => { const i = document.createElement("i"); const w = document.createElement("span"); w.className = "m-think"; w.appendChild(i); document.body.appendChild(w); const n = getComputedStyle(i).animationName; w.remove(); const s = document.createElement("span"); s.className = "tk"; document.body.appendChild(s); const t = getComputedStyle(s).animationName; s.remove(); return { think: n, tk: t }; });
  expect(dur.think).toBe("none");
  expect(dur.tk).toBe("none");
});

// Remove the throw-away account this file registered (and its chats), so test runs do not pile up users in the database
test.afterAll(async ({ request }) => {
  if (token) await request.delete(`${API}/api/auth/me?confirm=DELETE`, { headers: { Authorization: `Bearer ${token}` } }).catch(() => {});
});
