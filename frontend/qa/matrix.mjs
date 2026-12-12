// Responsive matrix: screenshots + overflow checks in light and dark, with deliberately awkward content
import * as pw from "playwright";
const BROWSER = process.env.BROWSER || "chromium";
import { execFileSync } from "node:child_process";
import fs from "node:fs";
const API = "http://localhost:8000", BASE = process.env.BASE || "http://localhost:4173", OUT = process.argv[2] || "qa/shots"; fs.mkdirSync(OUT, { recursive: true });
const env = fs.readFileSync(new URL("../../backend/.env", import.meta.url), "utf8");
const db = env.match(/^DATABASE_URL=(.*)$/m)[1];
const j = (m, p, tok, body) => fetch(API + p, { method: m, headers: { "content-type": "application/json", ...(tok ? { Authorization: `Bearer ${tok}` } : {}) }, body: body && JSON.stringify(body) }).then((r) => r.json());
const long = "a".repeat(40);
const email = `qa-matrix-${long}-${Date.now()}@very-long-example-domain-name.example.com`;
const tok = (await j("POST", "/api/auth/register", null, { email, password: "QaMatrix#2026pw", name: "Wolfeschlegelsteinhausenbergerdorff Montgomery" })).access_token;
const LT = "Averyveryverylongunbrokenchattitlewithnospacesatalltoseehowtheslotsbehave" + long;
const c = await j("POST", "/api/conversations", tok, { persona_id: "general_assistant", memory_type: "entity", title: LT });
await j("POST", "/api/conversations", tok, { persona_id: "general_assistant", memory_type: "buffer", title: "Short one" });
const q = (s) => `'${s.replace(/'/g, "''")}'`;
const code = "const reallyLongLine = " + Array.from({ length: 40 }, (_, i) => `"segment_${i}"`).join(" + ") + ";";
const reply = `# Heading with a long unbroken token ${"x".repeat(60)}\n\nSee https://example.com/${"path/".repeat(25)} for more.\n\n| A | B | C | D | E | F | G | H |\n|---|---|---|---|---|---|---|---|\n| ${"wide ".repeat(8)} | 2 | 3 | 4 | 5 | 6 | 7 | 8 |\n\n\`\`\`js\n${code}\n\`\`\`\n\nDone.`;
const row = (role, text, m) => `insert into messages (id, conversation_id, role, content, token_count, has_entity_definition, created_at) values (gen_random_uuid()::text, '${c.id}', '${role}', ${q(text)}, 10, false, now() - interval '${m} minutes');`;
execFileSync("psql", [db, "-c", [row("user", "Show me the long things " + "w".repeat(80), 5), row("assistant", reply, 4)].join("\n")], { stdio: "pipe" });
const ALL = [["360x740", 360, 740], ["390x844", 390, 844], ["768x1024", 768, 1024], ["1024x768", 1024, 768], ["1280x800", 1280, 800], ["1440x900", 1440, 900], ["1920x1080", 1920, 1080], ["landscape-844x390", 844, 390]];
const VPS = process.env.QUICK ? ALL.filter((v) => ["390x844", "1440x900"].includes(v[0])) : ALL;
const b = await pw[BROWSER].launch(BROWSER === "chromium" ? { executablePath: process.env.CHROMIUM_PATH || "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome" } : {});
const bad = [];
for (const [name, w, h] of VPS) for (const theme of ["light", "dark"]) {
  const ctx = await b.newContext({ viewport: { width: w, height: h }, colorScheme: theme, hasTouch: w < 800, ...(BROWSER === "firefox" ? {} : { isMobile: w < 800 && w < h }) });
  await ctx.addInitScript(([t, th]) => { localStorage.setItem("cai_token", t); localStorage.setItem("cai_theme", th); }, [tok, theme]);
  const p = await ctx.newPage(); const errs = []; p.on("pageerror", (e) => errs.push(String(e))); p.on("console", (m) => m.type() === "error" && errs.push("console: " + m.text().slice(0, 120)));
  const tag = `${name}-${theme}`;
  const overflow = (where) => p.evaluate(() => {
    const out = [];
    const de = document.documentElement;
    if (de.scrollWidth > innerWidth + 1) out.push(`document ${de.scrollWidth}>${innerWidth}`);
    for (const el of document.querySelectorAll(".messages, .sb-scroll, .mp-scroll, .shell__main, .topbar, .stage")) if (el.scrollWidth > el.clientWidth + 1 && getComputedStyle(el).overflowX !== "auto" && getComputedStyle(el).overflowX !== "scroll") out.push(`${el.className.toString().split(" ")[0]} ${el.scrollWidth}>${el.clientWidth}`);
    return out;
  }).then((o) => o.length && bad.push(`${where} ${tag}: ${o.join("; ")}`));
  if (!globalThis.__feat) { globalThis.__feat = 1; console.log(BROWSER, JSON.stringify(await p.evaluate(() => ({ animationTimeline: CSS.supports("animation-timeline: view()"), has: CSS.supports("selector(:has(a))"), fieldSizing: CSS.supports("field-sizing: content"), colorMix: CSS.supports("color: color-mix(in srgb, red 50%, blue)"), viewTransitions: !!document.startViewTransition, dvh: CSS.supports("height: 100dvh"), containerQ: CSS.supports("container-type: inline-size"), maskImage: CSS.supports("mask-image: linear-gradient(black, transparent)") || CSS.supports("-webkit-mask-image: linear-gradient(black, transparent)") })))); }
  await p.goto(BASE); await p.waitForSelector(".welcome__head"); await p.waitForTimeout(1400);
  await overflow("welcome"); await p.screenshot({ path: `${OUT}/welcome-${tag}.png` });
  // open the long chat
  const wide = w > 800;
  if (wide) await p.locator(".sb-row", { hasText: "Averyvery" }).locator(".sb-row__main").click(); else await p.locator(".wl-row", { hasText: "Averyvery" }).click();
  await p.waitForSelector(".m-turn--ai"); await p.waitForTimeout(1000);
  await overflow("chat"); await p.screenshot({ path: `${OUT}/chat-${tag}.png` });
  if (process.env.DEBUG_OVERFLOW && name === "1280x800") console.log(await p.evaluate(() => { const m = document.querySelector(".stage"); const res = [m.scrollWidth + " base"]; for (const el of [...m.querySelectorAll("*")]) { const d = el.style.display; el.style.display = "none"; const w = m.scrollWidth; el.style.display = d; if (w < m.scrollWidth - 5) res.push(el.tagName + "." + String(el.className).slice(0, 50) + " -> " + w); } return res.slice(0, 12).join("\n"); }));
  if (w >= 1024) { await p.getByRole("button", { name: /memory/i }).first().click().catch(() => {}); await p.waitForTimeout(700); await overflow("chat+memory"); await p.screenshot({ path: `${OUT}/memory-${tag}.png` }); }
  await p.keyboard.press("Control+,"); await p.waitForSelector(".sp"); await p.waitForTimeout(500); await overflow("settings"); await p.screenshot({ path: `${OUT}/settings-${tag}.png` });
  if (errs.length) bad.push(`${tag}: page errors ${errs.slice(0, 2)}`);
  await ctx.close();
}
await b.close();
console.log(bad.length ? "PROBLEMS:\n" + bad.join("\n") : "no overflow, no page errors");

// Remove the throw-away QA account created above
await j("DELETE", "/api/auth/me?confirm=DELETE", tok);
