// INP-style check: worst event duration (Event Timing API) while using the app, CPU throttled 4x (mid-range phone)
import { chromium } from "playwright";
const API = "http://localhost:8000", BASE = process.env.BASE || "http://localhost:4173";
const j = (m, p, tok, body) => fetch(API + p, { method: m, headers: { "content-type": "application/json", ...(tok ? { Authorization: `Bearer ${tok}` } : {}) }, body: body && JSON.stringify(body) }).then((r) => r.json());
const tok = (await j("POST", "/api/auth/register", null, { email: `qa-inp-${Date.now()}@example.com`, password: "QaInp#2026pw", name: "Ada" })).access_token;
for (const t of ["One", "Two", "Three"]) await j("POST", "/api/conversations", tok, { persona_id: "general_assistant", memory_type: "entity", title: t });
const b = await chromium.launch({ executablePath: "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome" });
const ctx = await b.newContext({ viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true });
const p = await ctx.newPage();
const cdp = await ctx.newCDPSession(p); await cdp.send("Emulation.setCPUThrottlingRate", { rate: 4 });
await p.addInitScript(() => { window.__ev = []; window.__cls = 0; new PerformanceObserver((l) => { for (const e of l.getEntries()) if (!e.hadRecentInput) window.__cls += e.value; }).observe({ type: "layout-shift", buffered: true }); new PerformanceObserver((l) => { for (const e of l.getEntries()) if (e.interactionId) window.__ev.push({ n: e.name, d: e.duration, t: e.target?.className?.toString?.().slice(0, 30) || e.target?.tagName }); }).observe({ type: "event", durationThreshold: 16, buffered: true }); });
await p.goto(BASE); await p.waitForSelector(".login__main"); await p.waitForTimeout(800);
await p.getByRole("tab", { name: /sign up/i }).click().catch(() => {}); await p.waitForTimeout(400);
await p.locator("input").first().click(); await p.keyboard.type("hello there", { delay: 30 });
const login = await p.evaluate(() => window.__ev.splice(0));
await p.evaluate((t) => localStorage.setItem("cai_token", t), tok); await p.reload(); await p.waitForSelector(".welcome__head"); await p.waitForTimeout(1500);
await p.locator(".wl-chip").first().click(); await p.waitForTimeout(200);
await p.locator(".mem-card").nth(1).click(); await p.waitForTimeout(300);
await p.locator("#message-input").click(); await p.keyboard.type("Typing a longer message to measure", { delay: 20 });
await p.locator(".wl-row").first().click().catch(() => {}); await p.waitForTimeout(800);
await p.getByRole("button", { name: /Open sidebar/ }).click().catch(() => {}); await p.waitForTimeout(500);
await p.keyboard.press("Escape"); await p.waitForTimeout(300);
await p.getByRole("button", { name: /memory/i }).first().click().catch(() => {}); await p.waitForTimeout(700);
const app = await p.evaluate(() => window.__ev.splice(0));
const worst = (a) => a.sort((x, y) => y.d - x.d).slice(0, 4).map((e) => `${Math.round(e.d)}ms ${e.n} ${e.t}`);
console.log("CLS (whole session incl. login and app):", (await p.evaluate(() => window.__cls)).toFixed(4));
console.log("login worst:", worst(login), "\napp worst:", worst(app), "\nevents:", login.length, app.length);
await b.close();

// Remove the throw-away QA account created above
await j("DELETE", "/api/auth/me?confirm=DELETE", tok);
