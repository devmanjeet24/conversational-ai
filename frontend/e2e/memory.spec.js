import { expect, test } from "@playwright/test";

// Memory panel + knowledge graph. Needs the backend on :8000 (registers a throw-away account, seeds entities and triples through the real API).
// Summary and buffer data (they need an LLM / real turns) and chat replies are mocked.
const API = "http://localhost:8000";
let token = "";
const auth = () => ({ Authorization: `Bearer ${token}` });
const ids = {};

const sse = (tokens) =>
  [{ type: "metadata", data: { token_audit: { total_used_tokens: 300, total_budget: 4000, percentage_used: 7.5, is_warning: false } } }, ...tokens.map((t) => ({ type: "token", token: t })), { type: "done" }]
    .map((e) => `data: ${JSON.stringify(e)}\n\n`)
    .join("");

const ENTITIES = [
  { name: "Priya", entity_type: "person", description: "A friend who is planning a trip and likes slow mornings by the sea." },
  { name: "Goa Trip", entity_type: "event", description: "A five day trip in March." },
  { name: "Acme Corp", entity_type: "organisation", description: "Priya's employer." },
  { name: "React", entity_type: "technology", description: "The UI library Acme Corp builds with." },
  { name: "Mumbai", entity_type: "place", description: "Where Priya lives." },
];
const TRIPLES = [
  ["Priya", "plans", "Goa Trip"],
  ["Priya", "works at", "Acme Corp"],
  ["Acme Corp", "uses", "React"],
  ["Priya", "lives in", "Mumbai"],
];

test.beforeAll(async ({ request }) => {
  try {
    const r = await request.post(`${API}/api/auth/register`, { data: { email: `e2e-memory-${Date.now()}@example.com`, password: "E2eMemory#2026", name: "E2E Memory" } });
    token = (await r.json()).access_token || "";
    const make = async (title, memory_type) => (ids[title] = (await (await request.post(`${API}/api/conversations`, { headers: auth(), data: { persona_id: "general_assistant", memory_type, title } })).json()).id);
    const rich = await make("Graph chat", "kg");
    await make("Empty chat", "kg");
    await make("Entity chat", "entity");
    await make("Summary chat", "summary");
    await make("Buffer chat", "buffer");
    for (const e of ENTITIES) await request.post(`${API}/api/conversations/${rich}/memory/entities`, { headers: auth(), data: e });
    for (const [subject, predicate, object] of TRIPLES) await request.post(`${API}/api/conversations/${rich}/memory/graph`, { headers: auth(), data: { subject, predicate, object } });
  } catch {
    token = "";
  }
});

test.beforeEach(async ({ page }) => {
  test.skip(!token, "backend not reachable on :8000");
  await page.addInitScript((t) => { if (!sessionStorage.getItem("seeded")) { localStorage.setItem("cai_token", t); localStorage.setItem("theme", "system"); sessionStorage.setItem("seeded", "1"); } }, token);
  await page.emulateMedia({ colorScheme: "light" });
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.goto("/");
  await page.waitForSelector(".sb-row");
});

const openChat = async (page, title) => {
  await page.locator(".sb-row", { hasText: title }).locator(".sb-row__main").click();
  await expect(page.locator(".stage")).toHaveAttribute("data-mode", "chat");
  await expect(page.locator(".mp")).toBeVisible();
};
const entRow = (page, name) => page.locator(".ent").filter({ has: page.locator(".ent__name", { hasText: new RegExp(`^${name}$`) }) });
const tab = (page, name) => page.getByRole("tab", { name });
const rgbOf = (page, v) => page.evaluate((n) => { const d = document.createElement("i"); d.style.color = `var(${n})`; document.body.appendChild(d); const c = getComputedStyle(d).color; d.remove(); return c; }, v);

const SUMMARY = (text, at = new Date(Date.now() - 2 * 60000).toISOString()) => ({ conversation_id: "x", pre_switch_summary: null, running_summary: text, updated_at: at, tokens: 148 });

test("header: 20px serif title, memory type chip, tabs with counts", async ({ page }) => {
  await openChat(page, "Graph chat");
  await expect(page.locator(".mp-count")).toHaveCount(2);
  const r = await page.evaluate(() => {
    const t = getComputedStyle(document.querySelector(".mp-title"));
    const c = document.querySelector(".ui-mem-chip");
    return { font: t.fontFamily, size: t.fontSize, chip: c.textContent.trim(), tabs: [...document.querySelectorAll(".ui-mp-tab")].map((b) => b.textContent.replace(/\s+/g, " ").trim()) };
  });
  expect(r.font).toContain("Instrument Serif");
  expect(r.size).toBe("20px");
  expect(r.chip).toContain("Knowledge graph");
  expect(r.tabs).toEqual(["Entities5", "Graph4", "Summary", "About you"]);
  await expect(page.locator(".mp-bar")).toHaveAttribute("data-ready", "true");
});

test("the underline slides: a 2px bar moved with translateX and stretched with scaleX", async ({ page }) => {
  await openChat(page, "Graph chat");
  const grab = () => page.evaluate(() => { const b = document.querySelector(".mp-bar"); const cs = getComputedStyle(b); return { h: cs.height, tf: cs.transform, tr: cs.transitionProperty, dur: cs.transitionDuration }; });
  const a = await grab();
  expect(a.h).toBe("2px");
  expect(a.tr).toBe("transform");
  expect(a.dur).toBe("0.24s");
  await tab(page, /Summary/).click();
  await page.waitForTimeout(500);
  const b = await grab();
  expect(b.tf).not.toBe(a.tf);
  const geo = await page.evaluate(() => { const bar = document.querySelector(".mp-bar").getBoundingClientRect(); const t = document.querySelector('.ui-mp-tab[aria-selected="true"]').getBoundingClientRect(); return { dx: Math.abs(bar.left - t.left), dw: Math.abs(bar.width - t.width) }; });
  expect(geo.dx).toBeLessThan(1.5);
  expect(geo.dw).toBeLessThan(1.5);
});

test("tabs that this memory type does not fill are dimmed, explain why, and still open", async ({ page }) => {
  await openChat(page, "Graph chat");
  await expect(tab(page, /Entities/)).toHaveAttribute("data-dim", "true");
  await expect(tab(page, /Graph/)).not.toHaveAttribute("data-dim", "true");
  await tab(page, /Summary/).hover();
  await expect(page.locator('.ui-tooltip[data-open="true"]')).toHaveText("Not used by Knowledge graph memory");
  await tab(page, /Summary/).click();
  await expect(page.locator(".mem-empty")).toContainText("No summary yet");
  await page.keyboard.press("ArrowLeft");
  await expect(tab(page, /Graph/)).toHaveAttribute("aria-selected", "true");
});

test("tab change: the body slides 8px in the direction of the tab and fades (160ms)", async ({ page }) => {
  await openChat(page, "Graph chat");
  await tab(page, /Entities/).click();
  const fwd = await page.evaluate(() => { const b = document.querySelector(".mp-body"); return { dir: b.dataset.dir, name: getComputedStyle(b).animationName, dur: getComputedStyle(b).animationDuration }; });
  expect(fwd.dir).toBe("-1");
  expect(fwd.name).toBe("tab-from-left");
  expect(fwd.dur).toBe("0.16s");
  await tab(page, /Summary/).click();
  expect(await page.evaluate(() => getComputedStyle(document.querySelector(".mp-body")).animationName)).toBe("tab-from-right");
});

test("entities: grouped by type with sticky labels, search, type filters, expandable rows", async ({ page }) => {
  await openChat(page, "Graph chat");
  await tab(page, /Entities/).click();
  await expect(page.locator(".ent").first()).toBeVisible();
  const labels = await page.locator(".mem-label").allTextContents();
  expect(labels).toEqual(["event", "organisation", "person", "place", "technology"]);
  const lab = await page.evaluate(() => { const l = document.querySelector(".mem-label"); const cs = getComputedStyle(l); return { pos: cs.position, h: l.getBoundingClientRect().height, fs: cs.fontSize, tt: cs.textTransform }; });
  expect(lab).toMatchObject({ pos: "sticky", h: 28, fs: "11px", tt: "uppercase" });
  const dot = await page.evaluate(() => { const row = [...document.querySelectorAll(".ent")].find((e) => e.querySelector(".ent__name").textContent === "Priya"); return { w: row.querySelector(".mem-dot").getBoundingClientRect().width, bg: getComputedStyle(row.querySelector(".mem-dot")).backgroundColor }; });
  expect(dot.w).toBe(8);
  expect(dot.bg).toBe(await rgbOf(page, "--ent-1"));
  const typo = await page.evaluate(() => { const r = document.querySelector(".ent"); const n = getComputedStyle(r.querySelector(".ent__name")); const d = getComputedStyle(r.querySelector(".ent__desc")); return { n: [n.fontSize, n.fontWeight], d: [d.fontSize, d.webkitLineClamp] }; });
  expect(typo).toEqual({ n: ["14px", "500"], d: ["13px", "2"] });
  await page.getByLabel("Search entities").fill("acme");
  await expect(page.locator(".ent")).toHaveCount(2); // Acme Corp (name) and React (its description mentions Acme Corp)
  await page.getByLabel("Search entities").fill("");
  await page.getByRole("button", { name: "person", exact: true }).click();
  await expect(entRow(page, "Priya")).toHaveCount(0);
  await page.getByRole("button", { name: "person", exact: true }).click();
  await expect(entRow(page, "Priya")).toHaveCount(1);
  const row = entRow(page, "Priya");
  expect(await row.locator(".ent__more").evaluate((e) => getComputedStyle(e).gridTemplateRows)).toBe("0px");
  await row.locator(".ui-ent-head").click();
  expect(await row.locator(".ent__more").evaluate((e) => getComputedStyle(e).transitionProperty)).toContain("grid-template-rows");
  await expect(row.locator(".ent__meta")).toContainText(/mentioned \d+ times? · updated /);
  await expect(row.getByRole("button", { name: "Show in graph" })).toBeVisible();
  await expect(row.locator(".ui-ent-head")).toHaveAttribute("aria-expanded", "true");
});

test("Show in graph opens the graph on that node with a details sheet", async ({ page }) => {
  await openChat(page, "Graph chat");
  await tab(page, /Entities/).click();
  const row = entRow(page, "Acme Corp");
  await row.locator(".ui-ent-head").click();
  await row.getByRole("button", { name: "Show in graph" }).click();
  await expect(tab(page, /Graph/)).toHaveAttribute("aria-selected", "true");
  const sheet = page.locator(".gr-sheet");
  await expect(sheet).toBeVisible();
  await expect(sheet.locator(".gr-sheet__name")).toContainText("Acme Corp");
  await expect(sheet.locator(".gr-sheet__type")).toHaveText("organisation");
  await expect(sheet.locator(".gr-sheet__rels li")).toHaveCount(2);
  await expect(sheet.locator(".gr-sheet__rels li").first()).toContainText("works at");
  const box = await page.locator(".gr-stage").boundingBox();
  await page.mouse.click(box.x + 6, box.y + 6);
  await expect(sheet).toHaveCount(0);
});

test("graph: a real canvas, toolbar, legend, and a clean List view of the triples", async ({ page }) => {
  await openChat(page, "Graph chat");
  const canvas = page.locator(".gr-stage canvas").first();
  await expect(canvas).toBeVisible();
  const dims = await page.evaluate(() => { const c = document.querySelector(".gr-stage canvas"); const s = document.querySelector(".gr-stage"); return { cw: c.width, ch: c.height, dpr: window.devicePixelRatio, sw: s.clientWidth, sh: s.clientHeight }; });
  expect(dims.cw).toBe(Math.round(dims.sw * dims.dpr));
  expect(dims.ch).toBe(Math.round(dims.sh * dims.dpr));
  for (const l of ["Fit to view", "Zoom in", "Zoom out", "Full screen"]) await expect(page.getByRole("button", { name: l })).toBeVisible();
  expect(await page.locator(".gr-legend .ui-mem-filter").allTextContents()).toEqual(expect.arrayContaining(["person 1", "event 1"]));
  await page.getByRole("button", { name: "List", exact: true }).click();
  await expect(page.locator(".gl__row")).toHaveCount(4);
  const first = page.locator(".gl__row").first();
  await expect(first.locator(".ui-mem-node").first()).toContainText("Priya");
  await expect(first.locator(".gl__rel")).toContainText("plans");
  await expect(first.locator(".ui-mem-node").nth(1)).toContainText("Goa Trip");
  await page.getByRole("button", { name: "Graph", exact: true }).click();
  await expect(page.locator(".gr-stage canvas").first()).toBeVisible();
});

test("graph draws with theme colours read at draw time, and redraws when the theme changes", async ({ page }) => {
  await openChat(page, "Graph chat");
  await page.waitForTimeout(2200);
  const sample = () => page.evaluate(() => {
    const c = document.querySelector(".gr-stage canvas");
    const d = c.getContext("2d").getImageData(0, 0, c.width, c.height).data;
    const seen = new Set();
    for (let i = 0; i < d.length; i += 4) if (d[i + 3] === 255) seen.add(`rgb(${d[i]}, ${d[i + 1]}, ${d[i + 2]})`);
    return [...seen];
  });
  const hits = async (colors) => {
    let n = 0;
    for (const v of ["--ent-1", "--ent-2", "--ent-3", "--ent-4", "--ent-5"]) if (colors.includes(await rgbOf(page, v))) n++;
    return n;
  };
  const light = await sample();
  expect(await hits(light)).toBeGreaterThanOrEqual(3);
  await page.emulateMedia({ colorScheme: "dark" }); // theme is "system": follows the OS live
  await expect.poll(() => page.evaluate(() => document.documentElement.dataset.theme)).toBe("dark");
  await page.waitForTimeout(1200);
  const dark = await sample();
  expect(await hits(dark)).toBeGreaterThanOrEqual(3);
  expect(dark.join()).not.toBe(light.join());
});

test("reduced motion: the layout is computed once and drawn static", async ({ browser }) => {
  const ctx = await browser.newContext({ reducedMotion: "reduce", viewport: { width: 1440, height: 900 } });
  const page = await ctx.newPage();
  await page.addInitScript((t) => localStorage.setItem("cai_token", t), token);
  await page.goto("http://localhost:4173/");
  await page.waitForSelector(".sb-row");
  await page.locator(".sb-row", { hasText: "Graph chat" }).locator(".sb-row__main").click();
  await expect(page.locator(".gr-stage canvas").first()).toBeVisible();
  await page.waitForTimeout(2500);
  const snap = () => page.evaluate(() => { const c = document.querySelector(".gr-stage canvas"); const d = c.getContext("2d").getImageData(0, 0, c.width, c.height).data; let h = 0; for (let i = 0; i < d.length; i += 97) h = (h * 31 + d[i]) | 0; return h; });
  await snap(); // the first read switches the canvas from GPU to CPU pixels (antialiasing differs): ignore it
  await page.waitForTimeout(300);
  const a = await snap();
  await page.waitForTimeout(1500);
  expect(await snap()).toBe(a);
  expect(await page.evaluate(() => getComputedStyle(document.querySelector(".mp-body")).animationName)).not.toBe("tab-from-right");
  await ctx.close();
});

test("full screen: a fixed overlay with a scrim, Esc closes it", async ({ page }) => {
  await openChat(page, "Graph chat");
  await page.getByRole("button", { name: "Full screen" }).click();
  const gr = page.locator(".gr[data-full]");
  await expect(gr).toBeVisible();
  const r = await gr.evaluate((e) => { const cs = getComputedStyle(e); const b = e.getBoundingClientRect(); return { pos: cs.position, parent: e.parentElement.tagName, w: Math.round(b.width) }; });
  expect(r.pos).toBe("fixed");
  expect(r.parent).toBe("BODY");
  expect(r.w).toBeGreaterThan(1000);
  await expect(page.locator(".gr-scrim")).toBeVisible();
  await expect(page.locator(".gr[data-full] canvas").first()).toBeVisible();
  await page.keyboard.press("Escape");
  await expect(page.locator(".gr[data-full]")).toHaveCount(0);
  await expect(page.locator(".gr-stage canvas").first()).toBeVisible();
});

test("empty graph: a faint ghost graph and the hint", async ({ page }) => {
  await openChat(page, "Empty chat");
  await expect(page.locator(".gr-ghost circle")).toHaveCount(3);
  await expect(page.locator(".gr-empty")).toContainText("Entities and relations will appear as you chat.");
});

test("summary: serif text straight on the panel, meta row, earlier versions disclosure", async ({ page }) => {
  await page.route("**/memory/summary", (r) => r.fulfill({ json: { ...SUMMARY("Priya is planning a five day trip to Goa. She prefers a quiet beach."), pre_switch_summary: "Earlier the chat was about work." } }));
  await openChat(page, "Summary chat");
  await expect(page.locator(".sum__text").first()).toContainText("Priya is planning");
  const r = await page.evaluate(() => { const t = getComputedStyle(document.querySelector(".sum__text")); const m = document.querySelector(".sum__meta"); return { font: t.fontFamily, size: t.fontSize, lh: t.lineHeight, bg: t.backgroundColor, border: t.borderTopWidth, meta: m.textContent.trim() }; });
  expect(r.font).toContain("Instrument Serif");
  expect(r.size).toBe("16px");
  expect(r.lh).toBe("25.6px");
  expect(r.border).toBe("0px");
  expect(r.bg).toBe("rgba(0, 0, 0, 0)");
  expect(r.meta).toMatch(/^Updated 2 min ago · 148 tokens$/);
  const disc = page.getByRole("button", { name: /Earlier versions/ });
  await expect(disc).toHaveAttribute("aria-expanded", "false");
  await disc.click();
  await expect(page.locator(".sum__ver").first()).toContainText("Earlier the chat was about work.");
  await expect(disc).toHaveAttribute("aria-expanded", "true");
});

test("summary updates: the old text fades out, the new fades in, new sentences are highlighted", async ({ page }) => {
  let n = 0;
  await page.route("**/memory/summary", (r) => r.fulfill({ json: SUMMARY(n++ === 0 ? "Priya plans a trip." : "Priya plans a trip. The budget is fifty thousand rupees.") }));
  await page.route("**/api/conversations/*/messages", (r) => (r.request().method() === "POST" ? r.fulfill({ status: 200, contentType: "text/event-stream", body: sse(["Noted."]) }) : r.continue()));
  await openChat(page, "Summary chat");
  await expect(page.locator(".sum__text")).toContainText("Priya plans a trip.");
  await page.locator("#message-input").fill("The budget is fifty thousand rupees");
  await page.keyboard.press("Enter");
  await expect(page.locator(".sum__changed")).toContainText("The budget is fifty thousand rupees.");
  await expect(page.locator(".sum__changed")).toHaveCount(1);
  await expect(page.locator(".sum__text--old")).toHaveCount(0, { timeout: 2000 });
  await expect(page.getByRole("button", { name: /Earlier versions \(1\)/ })).toBeVisible();
});

test("buffer: the retained window as a bar and a list, with the next message to drop marked", async ({ page }) => {
  const messages = [
    ["user", "An old message", 8, false, false], ["assistant", "An older reply", 6, false, false],
    ["user", "Hi, I am planning a trip", 8, true, false], ["assistant", "Great, where to?", 6, true, false],
    ["user", "Maybe somewhere sunny", 9, true, true], ["assistant", "How about Goa?", 7, true, false],
    ["user", "Yes", 3, true, false], ["assistant", "Nice choice", 5, true, false], ["user", "Book it", 4, true, false],
  ].map(([role, preview, tokens, retained, next_drop], i) => ({ id: `m${i}`, role, preview, tokens, retained, next_drop, protected: i === 2 || i === 3 || i > 6 }));
  await page.route("**/memory/buffer", (r) => r.fulfill({ json: { conversation_id: "x", budget: 1500, used_tokens: 42, dropped_count: 2, was_truncated: true, messages } }));
  await openChat(page, "Buffer chat");
  await expect(page.getByRole("tab", { name: "Buffer" })).toHaveAttribute("aria-selected", "true");
  await expect(page.locator(".buf__sum")).toContainText("42 of 1,500 tokens in the window");
  await expect(page.locator(".buf__seg")).toHaveCount(7);
  await expect(page.locator(".buf__row")).toHaveCount(9);
  await expect(page.locator('.buf__row[data-retained="false"] .buf__tok').first()).toHaveText("left out");
  await expect(page.locator(".buf__seg[data-next]")).toHaveCount(1);
  await expect(page.locator(".buf__row[data-next]")).toContainText("Maybe somewhere sunny");
  await expect(page.locator(".buf__row[data-next] .buf__tok")).toHaveText("drops next");
  await expect(page.locator(".buf__note")).toContainText("2 older messages were already left out");
  expect(await page.locator(".buf__bar").getAttribute("aria-label")).toContain("7 messages in the window");
});

test("loading: skeleton rows appear only when loading takes more than 150ms", async ({ page }) => {
  const empty = { entities: [], graph: { nodes: [], links: [] }, summary: null, buffer: null };
  let delay = 0;
  await page.route(/\/memory\/(entities|graph|summary|buffer)$/, async (r) => {
    if (delay) await new Promise((x) => setTimeout(x, delay));
    r.fulfill({ json: empty[new URL(r.request().url()).pathname.split("/").pop()] });
  });
  await openChat(page, "Entity chat");
  await expect(page.locator(".mem-empty")).toBeVisible();
  await page.evaluate(() => { window.__sk = 0; new MutationObserver(() => { if (document.querySelector(".mem-skel")) window.__sk++; }).observe(document.body, { childList: true, subtree: true }); });
  await page.locator(".sb-row", { hasText: "Summary chat" }).locator(".sb-row__main").click();
  await page.waitForTimeout(500);
  expect(await page.evaluate(() => window.__sk)).toBe(0);
  delay = 1200;
  await page.locator(".sb-row", { hasText: "Entity chat" }).locator(".sb-row__main").click();
  await page.waitForTimeout(60);
  expect(await page.locator(".mem-skel").count()).toBe(0);
  await expect(page.locator(".mem-skel")).toBeVisible({ timeout: 900 });
  await expect(page.locator(".mem-skel")).toHaveCount(0, { timeout: 4000 });
});

test("on open the content staggers in: 40ms steps, at most 8 items", async ({ page }) => {
  await openChat(page, "Graph chat");
  await tab(page, /Entities/).click();
  await expect(page.locator(".ent").first()).toBeVisible();
  const r = await page.evaluate(() => [...document.querySelectorAll(".mp-body .mem-stagger")].map((e) => ({ i: Number(e.style.getPropertyValue("--i")), delay: getComputedStyle(e).animationDelay, name: getComputedStyle(e).animationName })));
  expect(r.length).toBeGreaterThan(5);
  expect(Math.max(...r.map((x) => x.i))).toBeLessThanOrEqual(8);
  const row = r.find((x) => x.i === 3);
  expect(row.delay).toBe("0.12s");
  expect(row.name).toBe("mem-in");
});

test("names the memory knows get a dotted underline in replies, and hovering links chat, row and graph", async ({ page }) => {
  await openChat(page, "Graph chat");
  // the app reloads the saved messages after a reply: serve the turn from the mock too
  const reply = "Priya is planning a trip, and `Priya` in code is skipped.";
  await page.route("**/api/conversations/*/messages", (r) => (r.request().method() === "POST" ? r.fulfill({ status: 200, contentType: "text/event-stream", body: sse(["Priya is ", "planning a trip, ", "and `Priya` in code is skipped."]) }) : r.continue()));
  await page.route(/\/api\/conversations\/[^/]+$/, async (r) => {
    if (r.request().method() !== "GET") return r.continue();
    const j = await (await r.fetch()).json();
    const now = new Date().toISOString();
    j.messages = [{ id: "u1", conversation_id: j.id, role: "user", content: "tell me", token_count: 3, created_at: now }, { id: "a1", conversation_id: j.id, role: "assistant", content: reply, token_count: 12, created_at: now }];
    return r.fulfill({ json: j });
  });
  await page.locator("#message-input").fill("tell me");
  await page.keyboard.press("Enter");
  // The saved reply (a1) takes the place of the streamed one: look at that one, not at a row that is about to be replaced
  const ref = page.locator('[data-message-id="a1"] .ent-ref').first();
  await expect(ref).toBeVisible();
  const st = await ref.evaluate((e) => { const cs = getComputedStyle(e); return { line: cs.textDecorationLine, style: cs.textDecorationStyle, ent: e.dataset.ent }; });
  expect(st).toEqual({ line: "underline", style: "dotted", ent: "priya" });
  expect(await page.locator(".m-turn--ai code .ent-ref").count()).toBe(0);
  await tab(page, /Entities/).click();
  await ref.hover();
  await expect(entRow(page, "Priya")).toHaveAttribute("data-hover", "true");
  expect(await ref.evaluate((e) => getComputedStyle(e).textDecorationStyle)).toBe("solid");
  await page.mouse.move(5, 5);
  await expect(page.locator(".ent[data-hover]")).toHaveCount(0);
  await entRow(page, "Priya").hover();
  await expect(ref).toHaveAttribute("data-hot", "");
});

test("memory type chip opens the picker", async ({ page }) => {
  await openChat(page, "Graph chat");
  await page.locator(".ui-mem-chip").click();
  await expect(page.getByRole("listbox", { name: "Memory type" })).toBeVisible();
  await page.keyboard.press("Escape");
});

// Remove the throw-away account this file registered (and its chats), so test runs do not pile up users in the database
test.afterAll(async ({ request }) => {
  if (token) await request.delete(`${API}/api/auth/me?confirm=DELETE`, { headers: { Authorization: `Bearer ${token}` } }).catch(() => {});
});
