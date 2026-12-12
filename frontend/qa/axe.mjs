// Runs axe-core over the main screens in both themes at 1440 and 390 (needs backend :8000 and a built preview on :4173)
import { chromium } from "playwright";
import AxeBuilder from "@axe-core/playwright";
import { execFileSync } from "node:child_process";
import fs from "node:fs";
const API = "http://localhost:8000", BASE = process.env.BASE || "http://localhost:4173";
const env = fs.readFileSync(new URL("../../backend/.env", import.meta.url), "utf8");
const db = env.match(/^DATABASE_URL=(.*)$/m)[1];
const j = (m, p, tok, body) => fetch(API + p, { method: m, headers: { "content-type": "application/json", ...(tok ? { Authorization: `Bearer ${tok}` } : {}) }, body: body && JSON.stringify(body) }).then((r) => r.json());
const email = `qa-axe-${Date.now()}@example.com`;
const tok = (await j("POST", "/api/auth/register", null, { email, password: "QaAxe#2026pw", name: "Ada Lovelace" })).access_token;
const c = await j("POST", "/api/conversations", tok, { persona_id: "general_assistant", memory_type: "entity", title: "Trip plan" });
const q = (s) => `'${s.replace(/'/g, "''")}'`;
const row = (role, text, m) => `insert into messages (id, conversation_id, role, content, token_count, has_entity_definition, created_at) values (gen_random_uuid()::text, '${c.id}', '${role}', ${q(text)}, 10, false, now() - interval '${m} minutes');`;
execFileSync("psql", [db, "-c", [row("user", "Plan a monsoon trip", 5), row("assistant", "# Trip plan\n\nA **short** plan with `code` and a [link](https://example.com).\n\n```python\nprint('hi')\n```\n", 4)].join("\n")], { stdio: "pipe" });
const b = await chromium.launch({ executablePath: process.env.CHROMIUM_PATH || "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome" });
const out = [];
for (const [w, h] of [[1440, 900], [390, 844]]) for (const theme of ["light", "dark"]) {
  const run = async (page, name) => {
    const r = await new AxeBuilder({ page }).withTags(["wcag2a", "wcag2aa", "wcag21aa", "wcag22aa", "best-practice"]).analyze();
    for (const v of r.violations) out.push({ screen: `${name} ${w} ${theme}`, id: v.id, impact: v.impact, n: v.nodes.length, sample: v.nodes[0].target.join(" "), html: v.nodes[0].html.slice(0, 140), why: (v.nodes[0].any[0]||{}).message || (v.nodes[0].all[0]||{}).message });
  };
  // login (logged out)
  let ctx = await b.newContext({ viewport: { width: w, height: h }, colorScheme: theme });
  await ctx.addInitScript((t) => localStorage.setItem("cai_theme", t), theme);
  let p = await ctx.newPage(); await p.goto(BASE); await p.waitForSelector(".login__main"); await p.waitForTimeout(700); await run(p, "login"); await ctx.close();
  ctx = await b.newContext({ viewport: { width: w, height: h }, colorScheme: theme });
  await ctx.addInitScript(([t, th]) => { localStorage.setItem("cai_token", t); localStorage.setItem("cai_theme", th); }, [tok, theme]);
  p = await ctx.newPage(); await p.goto(BASE); await p.waitForSelector(".welcome__head"); await p.waitForTimeout(1500); await run(p, "empty");
  await p.keyboard.press("Control+k"); await p.waitForTimeout(400); await run(p, "palette"); await p.keyboard.press("Escape"); await p.waitForTimeout(300);
  await p.locator(w > 800 ? ".sb-row .sb-row__main" : ".wl-row").first().click(); await p.waitForSelector(".m-turn--ai"); await p.waitForTimeout(900); await run(p, "chat");
  if (w > 800) { for (const t of ["entities", "graph", "summary"]) { await p.locator(`[data-tab="${t}"]`).click().catch(() => {}); await p.waitForTimeout(700); await run(p, `memory-${t}`); } }
  await p.keyboard.press("Control+,"); await p.waitForSelector(".sp"); await p.waitForTimeout(500);
  for (const n of ["Profile", "Appearance", "Memory defaults", "Personas", "Data and privacy", "Shortcuts"]) { await p.locator(".sp__nav").getByRole("button", { name: n }).click(); await p.waitForTimeout(350); await run(p, `settings-${n}`); }
  await ctx.close();
}
await b.close();
const seen = new Map();
for (const o of out) { const k = o.id + "|" + o.sample; if (!seen.has(k)) seen.set(k, { ...o, screens: [o.screen] }); else seen.get(k).screens.push(o.screen); }
for (const o of seen.values()) console.log(`${o.why}\n[${o.impact}] ${o.id} x${o.n} @ ${o.screens.length} screens (${o.screens.slice(0, 3).join("; ")})\n   ${o.sample}\n   ${o.html}`);
console.log("TOTAL distinct:", seen.size);

// Remove the throw-away QA account created above
await j("DELETE", "/api/auth/me?confirm=DELETE", tok);
