// Touch targets on a phone: lists visible interactive elements smaller than 44px (needs backend :8000 and a preview on :4173)
import { chromium } from "playwright";
const API = "http://localhost:8000", BASE = process.env.BASE || "http://localhost:4173";
const j = (m, p, tok, body) => fetch(API + p, { method: m, headers: { "content-type": "application/json", ...(tok ? { Authorization: `Bearer ${tok}` } : {}) }, body: body && JSON.stringify(body) }).then((r) => r.json());
const tok = (await j("POST", "/api/auth/register", null, { email: `qa-touch-${Date.now()}@example.com`, password: "QaTouch#2026pw", name: "Ada" })).access_token;
for (const t of ["First chat", "Second chat"]) await j("POST", "/api/conversations", tok, { persona_id: "general_assistant", memory_type: "entity", title: t });
const b = await chromium.launch({ executablePath: "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome" });
const scan = (p) => p.evaluate(() => {
  const out = [];
  for (const el of document.querySelectorAll('button, a[href], input:not([type=hidden]), select, textarea, [role=tab], [role=radio], [role=switch], [role=menuitem], [role=option], [role=checkbox]')) {
    if (el.closest("[inert], [aria-hidden=true], .sr-only") || el.matches(".sr-only, .skip-link")) continue;
    const r = el.getBoundingClientRect(); if (!r.width || !r.height) continue;
    if (r.bottom < 0 || r.top > innerHeight || r.right < 0 || r.left > innerWidth) continue;
    // the real hit area may be a bigger label / wrapper
    const lab = el.closest("label"); const lr = lab ? lab.getBoundingClientRect() : r;
    const w = Math.max(r.width, lr.width), h = Math.max(r.height, lr.height);
    if (el.matches("a[href]") && el.closest("p, .md, li, footer, .login__foot")) continue; // inline text links
    if (w < 44 || h < 44) out.push(`${el.tagName.toLowerCase()}.${(el.className?.baseVal ?? el.className).toString().split(" ").slice(0, 2).join(".")} ${Math.round(w)}x${Math.round(h)} "${(el.getAttribute("aria-label") || el.textContent || "").trim().slice(0, 22)}"`);
  }
  return out;
});
const res = {};
const ctx = await b.newContext({ viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true });
let p = await ctx.newPage(); await p.goto(BASE); await p.waitForSelector(".login__main"); await p.waitForTimeout(800); res.login = await scan(p);
await p.evaluate((t) => localStorage.setItem("cai_token", t), tok); await p.reload(); await p.waitForSelector(".welcome__head"); await p.waitForTimeout(1500); res.welcome = await scan(p);
await p.locator(".wl-row").first().click(); await p.waitForTimeout(1200); res.chat = await scan(p);
await p.getByRole("button", { name: /open chats|menu|sidebar/i }).first().click().catch(() => {}); await p.waitForTimeout(600); res.drawer = await scan(p); await p.keyboard.press("Escape");
await p.keyboard.press("Control+,"); await p.waitForSelector(".sp"); await p.waitForTimeout(500);
for (const n of ["Profile", "Appearance", "Memory defaults", "Personas", "Data and privacy", "Shortcuts"]) { await p.locator(".sp__nav").getByRole("button", { name: n }).click(); await p.waitForTimeout(300); res["settings:" + n] = await scan(p); }
for (const [k, v] of Object.entries(res)) { console.log(`\n== ${k} (${v.length})`); for (const x of [...new Set(v)]) console.log("  " + x); }
await b.close();

// Remove the throw-away QA account created above
await j("DELETE", "/api/auth/me?confirm=DELETE", tok);
