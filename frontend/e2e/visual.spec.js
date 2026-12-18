import { expect, test } from "@playwright/test";
import { execFileSync } from "node:child_process";
import fs from "node:fs";

// Visual snapshots: login, empty state, chat (markdown + code), memory graph, settings; light and dark; 1440 and 390 wide.
// Baselines live in e2e/visual.spec.js-snapshots (one set per browser). Update them on purpose with:  npx playwright test visual --update-snapshots
// Needs the backend on :8000 and psql + DATABASE_URL (read from backend/.env) to seed fixed messages and dates.
const API = "http://localhost:8000";
const FIXED = "2026-03-10T10:00:00Z";
let token = "";
let chatId = "";
const auth = () => ({ Authorization: `Bearer ${token}` });
const dbUrl = () => fs.readFileSync(new URL("../../backend/.env", import.meta.url), "utf8").match(/^DATABASE_URL=(.*)$/m)[1];
const q = (s) => `'${s.replace(/'/g, "''")}'`;

const REPLY = "# Trip plan\n\nA **short** plan with `inline code` and a [link](https://example.com).\n\n- Rain jacket\n- Dry bag\n\n| City | Days |\n|------|------|\n| Goa | 3 |\n\n```python\ndef pack(items):\n    return sorted(items)\n```\n\nDone.";

test.beforeAll(async ({ request }) => {
  try {
    const r = await request.post(`${API}/api/auth/register`, { data: { email: `e2e-visual-${Date.now()}@example.com`, password: "E2eVisual#2026", name: "Visual Tester" } });
    token = (await r.json()).access_token || "";
    chatId = (await (await request.post(`${API}/api/conversations`, { headers: auth(), data: { persona_id: "general_assistant", memory_type: "kg", title: "Trip plan" } })).json()).id;
    await request.post(`${API}/api/conversations`, { headers: auth(), data: { persona_id: "general_assistant", memory_type: "buffer", title: "Weekly review" } });
    for (const e of [["Priya", "person"], ["Goa Trip", "event"], ["Acme Corp", "organisation"], ["Mumbai", "place"]]) await request.post(`${API}/api/conversations/${chatId}/memory/entities`, { headers: auth(), data: { name: e[0], entity_type: e[1], description: `${e[0]} appears in the trip plan.` } });
    for (const [subject, predicate, object] of [["Priya", "plans", "Goa Trip"], ["Priya", "works at", "Acme Corp"], ["Priya", "lives in", "Mumbai"]]) await request.post(`${API}/api/conversations/${chatId}/memory/graph`, { headers: auth(), data: { subject, predicate, object } });
    const row = (role, text, mins) => `insert into messages (id, conversation_id, role, content, token_count, has_entity_definition, created_at) values (gen_random_uuid()::text, '${chatId}', '${role}', ${q(text)}, 10, false, '${FIXED}'::timestamptz - interval '${mins} minutes');`;
    execFileSync("psql", [dbUrl(), "-c", [row("user", "Plan a monsoon trip to Goa", 5), row("assistant", REPLY, 4)].join("\n")], { stdio: "pipe" });
  } catch {
    token = "";
  }
});

const SHOT = { animations: "disabled", maxDiffPixelRatio: 0.02, fullPage: false };

for (const theme of ["light", "dark"]) for (const [w, h] of [[1440, 900], [390, 844]]) {
  test.describe(`${theme} ${w}`, () => {
    test.beforeEach(async ({ page }) => {
      test.skip(!token, "backend or psql not reachable");
      // the greeting depends on the hour: pin it to morning (the clock itself keeps running, the graph needs it)
      await page.addInitScript(() => { Date.prototype.getHours = () => 10; });
      await page.emulateMedia({ colorScheme: theme, reducedMotion: "reduce" });
      await page.setViewportSize({ width: w, height: h });
      await page.addInitScript(([t, th]) => { localStorage.setItem("cai_theme", th); localStorage.setItem("cai_token", t); localStorage.setItem("cai_memory_hint", "1"); }, [token, theme]);
    });
    const ready = (page) => page.evaluate(() => document.fonts.ready).then(() => page.waitForTimeout(400));
    const mask = (page) => (w > 800 ? [page.locator(".sb-user")] : []); // the signed-in email is random per run

    test("login", async ({ page, context }) => {
      await context.clearCookies();
      await page.addInitScript(() => localStorage.removeItem("cai_token"));
      await page.goto("/");
      await page.waitForSelector(".login__main");
      await ready(page);
      await expect(page).toHaveScreenshot(`login-${theme}-${w}.png`, SHOT);
    });

    test("empty state", async ({ page }) => {
      await page.goto("/");
      await page.waitForSelector(".welcome__head");
      await ready(page);
      await expect(page).toHaveScreenshot(`empty-${theme}-${w}.png`, { ...SHOT, mask: mask(page) });
    });

    test("chat with markdown and code", async ({ page }) => {
      await page.goto("/");
      if (w > 800) await page.locator(".sb-row", { hasText: "Trip plan" }).locator(".sb-row__main").click();
      else await page.locator(".wl-row", { hasText: "Trip plan" }).click();
      await page.waitForSelector(".m-turn--ai");
      await page.locator(".code").first().waitFor();
      await page.mouse.move(0, 0); // a click on the card above can leave the pointer over a reply button (its tooltip would end up in the picture)
      await ready(page);
      await expect(page).toHaveScreenshot(`chat-${theme}-${w}.png`, { ...SHOT, mask: mask(page) });
    });

    test("memory graph", async ({ page }) => {
      await page.goto("/");
      if (w > 800) await page.locator(".sb-row", { hasText: "Trip plan" }).locator(".sb-row__main").click();
      else await page.locator(".wl-row", { hasText: "Trip plan" }).click();
      await page.waitForSelector(".m-turn--ai");
      const mem = page.locator("aside.panel--memory");
      if ((await mem.getAttribute("data-open")) !== "true") await page.getByRole("button", { name: /Show memory/ }).click();
      await page.locator('[data-tab="graph"]').click();
      await page.locator(".gr canvas").first().waitFor({ timeout: 10000 });
      await page.waitForTimeout(1500);
      await ready(page);
      await expect(page).toHaveScreenshot(`graph-${theme}-${w}.png`, { ...SHOT, mask: mask(page), maxDiffPixelRatio: 0.03 });
    });

    test("settings", async ({ page }) => {
      await page.goto("/");
      await page.waitForSelector(".welcome__head");
      await page.keyboard.press("Control+,");
      await page.waitForSelector(".sp");
      await page.locator(".sp__nav").getByRole("button", { name: "Appearance" }).click();
      await ready(page);
      await expect(page).toHaveScreenshot(`settings-${theme}-${w}.png`, SHOT);
    });
  });
}

// Remove the throw-away account this file registered (and its chats), so test runs do not pile up users in the database
test.afterAll(async ({ request }) => {
  if (token) await request.delete(`${API}/api/auth/me?confirm=DELETE`, { headers: { Authorization: `Bearer ${token}` } }).catch(() => {});
});
