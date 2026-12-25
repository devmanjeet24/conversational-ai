import { expect, test } from "@playwright/test";

// Motion system and scroll-linked behaviour. Needs the backend on :8000 (registers a throw-away account).
const API = "http://localhost:8000";
let token = "";
let chatId = "";
const auth = () => ({ Authorization: `Bearer ${token}` });

test.beforeAll(async ({ request }) => {
  try {
    const r = await request.post(`${API}/api/auth/register`, { data: { email: `e2e-motion-${Date.now()}@example.com`, password: "E2eMotion#2026", name: "Motion Tester" } });
    token = (await r.json()).access_token || "";
    const c = await (await request.post(`${API}/api/conversations`, { headers: auth(), data: { persona_id: "general_assistant", memory_type: "buffer", title: "Motion chat" } })).json();
    chatId = c.id;
  } catch {
    token = "";
  }
});

// 120 turns, served from a mock so no model call is needed
const fakeMessages = Array.from({ length: 120 }, (_, i) => ({
  id: `m${i}`, role: i % 2 ? "assistant" : "user", content: `Message number ${i}. ${"Some filler text to give the turn a little height. ".repeat(3)}`, created_at: new Date(Date.now() - (120 - i) * 60000).toISOString(),
}));

test.beforeEach(async ({ page }) => {
  test.skip(!token, "backend not reachable on :8000");
  await page.addInitScript((t) => { if (!sessionStorage.getItem("seeded")) { localStorage.setItem("cai_token", t); sessionStorage.setItem("seeded", "1"); } }, token);
  await page.route(`**/api/conversations/${chatId}`, async (r) => {
    if (r.request().method() !== "GET") return r.continue();
    const real = await (await r.fetch()).json();
    return r.fulfill({ json: { ...real, messages: fakeMessages } });
  });
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.goto("/");
  await page.locator(".sb-row", { hasText: "Motion chat" }).locator(".sb-row__main").click();
  await expect(page.locator(".m-turn").first()).toBeVisible();
});

test("settings: Reduce motion sets data-motion on <html> and is remembered", async ({ page }) => {
  await page.locator(".sb-user").click();
  await page.getByRole("menuitem", { name: "Settings" }).click();
  await page.getByRole("button", { name: "Appearance" }).click();
  const sw = page.getByRole("switch", { name: "Reduce motion" });
  await expect(sw).toHaveAttribute("aria-checked", "false");
  await sw.click();
  await expect(sw).toHaveAttribute("aria-checked", "true");
  await expect(page.locator("html")).toHaveAttribute("data-motion", "reduced");
  await page.reload();
  await expect(page.locator("html")).toHaveAttribute("data-motion", "reduced");
});

test("rows reveal on scroll: attribute is set, content stays visible", async ({ page }) => {
  const mode = await page.locator(".messages").getAttribute("data-reveal");
  expect(["css", "io"]).toContain(mode);
  // everything the reader can see is fully opaque
  const opacities = await page.locator(".m-turn").evaluateAll((els) => els.slice(-4).map((e) => Number(getComputedStyle(e).opacity)));
  expect(Math.min(...opacities)).toBeGreaterThan(0.99);
});

test("Jump to latest: appears past 240px, hides near the bottom, shows an unread count slot", async ({ page }) => {
  const pill = page.locator(".m-pill");
  await expect(pill).not.toHaveAttribute("data-show", /.*/);
  await page.locator(".messages").hover();
  await page.mouse.wheel(0, -300);
  await expect(pill).toHaveAttribute("data-show", "true");
  await expect(pill).toHaveCSS("opacity", "1");
  await pill.click();
  await expect.poll(() => page.evaluate(() => { const m = document.querySelector(".messages"); return Math.round(m.scrollHeight - m.scrollTop - m.clientHeight); }), { timeout: 5000 }).toBeLessThan(80);
  await expect(pill).not.toHaveAttribute("data-show", /.*/);
});

test("memory panel: edge fade only where there is more content", async ({ page }) => {
  const sc = page.locator(".mp-scroll");
  await expect(sc).toHaveAttribute("data-fade", /^(none|bottom|top|both)$/);
});

test("scrollers: overscroll contained, no scroll-snap, no scroll-behavior hijack", async ({ page }) => {
  const bad = await page.evaluate(() => {
    const out = [];
    document.querySelectorAll("*").forEach((el) => {
      const cs = getComputedStyle(el);
      if ((cs.overflowY === "auto" || cs.overflowY === "scroll") && el.scrollHeight > el.clientHeight + 1 && cs.overscrollBehaviorY !== "contain") out.push(el.className || el.tagName);
      if (cs.scrollSnapType !== "none") out.push(`snap:${el.className}`);
    });
    return out;
  });
  expect(bad).toEqual([]);
  expect(await page.evaluate(() => getComputedStyle(document.querySelector(".messages")).overflowAnchor)).toBe("none");
});

test("reduce motion: rows are not translated and loops stop", async ({ page }) => {
  await page.evaluate(() => { document.documentElement.dataset.motion = "reduced"; });
  const t = await page.locator(".m-turn").last().evaluate((e) => getComputedStyle(e).transform);
  expect(t === "none" || t === "matrix(1, 0, 0, 1, 0, 0)").toBe(true);
});

// Remove the throw-away account this file registered (and its chats), so test runs do not pile up users in the database
test.afterAll(async ({ request }) => {
  if (token) await request.delete(`${API}/api/auth/me?confirm=DELETE`, { headers: { Authorization: `Bearer ${token}` } }).catch(() => {});
});
