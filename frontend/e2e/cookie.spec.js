import { expect, test } from "@playwright/test";

// Login is an httpOnly cookie the page's JavaScript cannot read; the page keeps no login token. An older version's token in localStorage
// is traded for the cookie once. The server's side (CSRF header, expiry, logout, CORS) is covered by backend/tests/test_cookie_auth.py.
const API = "http://localhost:8000";
const PW = "E2eCookie#2026";
const email = `e2e-cookie-${Date.now()}-${Math.random().toString(36).slice(2, 8)}@example.com`;
let token = "";

test.beforeAll(async ({ request }) => {
  const r = await request.post(`${API}/api/auth/register`, { data: { email, password: PW, name: "E2E Cookie" } });
  token = (await r.json()).access_token;
});
test.afterAll(async ({ request }) => {
  if (token) await request.delete(`${API}/api/auth/me?confirm=DELETE`, { headers: { Authorization: `Bearer ${token}` } }).catch(() => {});
});

const sessionCookie = (context) => context.cookies(API).then((cs) => cs.find((c) => c.name === "cai_session"));
const signedIn = (page) => expect(page.locator(".sb-user")).toBeVisible();

test("logging in sets an httpOnly cookie and the page keeps no token", async ({ page, context }) => {
  await page.goto("/");
  await page.getByLabel("Email").fill(email);
  await page.getByLabel("Password", { exact: true }).fill(PW);
  await page.locator(".login__submit").click();
  await signedIn(page);

  const c = await sessionCookie(context);
  expect(c).toMatchObject({ httpOnly: true, sameSite: "Lax", path: "/" });
  expect(await page.evaluate(() => document.cookie)).not.toContain("cai_session"); // JavaScript cannot see it
  const stored = await page.evaluate(() => JSON.stringify({ ...localStorage }));
  expect(stored).not.toContain(c.value); // the token is nowhere in localStorage
  expect(stored).not.toContain("cai_token");

  await page.reload(); // the session survives a reload through the cookie
  await signedIn(page);
});

test("a token from an older version is traded for the cookie and removed from the page", async ({ page, context }) => {
  await page.addInitScript((t) => { if (!sessionStorage.getItem("seeded")) { localStorage.setItem("cai_token", t); sessionStorage.setItem("seeded", "1"); } }, token);
  await page.goto("/");
  await signedIn(page);
  expect(await page.evaluate(() => localStorage.getItem("cai_token"))).toBeNull();
  expect((await sessionCookie(context))?.httpOnly).toBe(true);
  await page.reload();
  await signedIn(page);
});

test("an old token the server refuses just signs you out and is removed", async ({ page, context }) => {
  await page.addInitScript(() => { if (!sessionStorage.getItem("seeded")) { localStorage.setItem("cai_token", "not-a-real-token"); sessionStorage.setItem("seeded", "1"); } });
  await page.goto("/");
  await expect(page.getByRole("tab", { name: "Log in" })).toBeVisible();
  expect(await page.evaluate(() => localStorage.getItem("cai_token"))).toBeNull();
  expect(await sessionCookie(context)).toBeUndefined();
});

test("log out removes the cookie on the server, and a reload stays signed out", async ({ page, context }) => {
  await page.addInitScript((t) => { if (!sessionStorage.getItem("seeded")) { localStorage.setItem("cai_token", t); sessionStorage.setItem("seeded", "1"); } }, token);
  await page.goto("/");
  await signedIn(page);
  expect(await sessionCookie(context)).toBeTruthy();
  await page.locator(".sb-user").click();
  await page.getByRole("menuitem", { name: "Log out" }).click();
  await expect(page.getByRole("tab", { name: "Log in" })).toBeVisible();
  await expect.poll(() => sessionCookie(context)).toBeUndefined();
  await page.reload();
  await expect(page.getByRole("tab", { name: "Log in" })).toBeVisible();
});

test("the server refuses to change anything with the cookie alone (another website's request)", async ({ page, context }) => {
  await page.addInitScript((t) => { if (!sessionStorage.getItem("seeded")) { localStorage.setItem("cai_token", t); sessionStorage.setItem("seeded", "1"); } }, token);
  await page.goto("/");
  await signedIn(page);
  // a request the way a foreign page's form would send it: the cookie goes along, the extra header does not
  const r = await context.request.patch(`${API}/api/auth/me`, { data: { name: "Hacked" } });
  expect(r.status()).toBe(403);
  const ok = await context.request.patch(`${API}/api/auth/me`, { data: { name: "E2E Cookie" }, headers: { "X-Requested-With": "cai" } });
  expect(ok.status()).toBe(200);
});
