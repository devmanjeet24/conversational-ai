import { expect, test } from "@playwright/test";

// The confirm-your-email screen and link page. The API answers are mocked, because a local server does not require verification
// (it only does once real email is set up). The real rules (who is locked out, one-use links, expiry, limits) are covered by
// backend/tests/test_email_verification.py. Needs the backend on :8000 for an account that can open the app afterwards.
const API = "http://localhost:8000";
let token = "";
let email = "";
let me = {};

test.beforeAll(async ({ request }) => {
  email = `e2e-verify-${Date.now()}-${Math.random().toString(36).slice(2, 8)}@example.com`;
  const r = await request.post(`${API}/api/auth/register`, { data: { email, password: "E2eVerify#2026", name: "E2E Verify" } });
  const body = await r.json();
  token = body.access_token;
  me = body.user;
});
test.afterAll(async ({ request }) => {
  if (token) await request.delete(`${API}/api/auth/me?confirm=DELETE`, { headers: { Authorization: `Bearer ${token}` } }).catch(() => {});
});

let unverified;
let resends;
test.beforeEach(async ({ page }) => {
  unverified = true;
  resends = 0;
  await page.setViewportSize({ width: 1280, height: 800 });
  await page.addInitScript((t) => localStorage.setItem("cai_token", t), token);
  await page.route("**/api/auth/me", (route) =>
    route.request().method() === "GET"
      ? route.fulfill({ json: { ...me, email_verified: !unverified, needs_verification: unverified } })
      : route.continue(),
  );
  await page.route("**/api/auth/resend-verification", (route) => {
    resends += 1;
    return route.fulfill({ json: { message: "We sent a new link. It works for 24 hours; older links stop working." } });
  });
});

test("an unconfirmed account sees the confirm screen instead of the app", async ({ page }) => {
  await page.goto("/");
  await expect(page.getByRole("heading", { name: "Confirm your email." })).toBeVisible();
  await expect(page.getByText(`We sent a link to ${email}`)).toBeVisible();
  await expect(page.locator(".sidebar, [data-testid='sidebar']")).toHaveCount(0);
});

test("send again: a message, then a 30 second wait", async ({ page }) => {
  await page.goto("/");
  const again = page.getByRole("button", { name: /Send the email again/ });
  await again.click();
  await expect(page.getByText("We sent a new link.")).toBeVisible();
  expect(resends).toBe(1);
  await expect(page.getByRole("button", { name: /Send the email again \(\d+s\)/ })).toBeDisabled();
});

test("'I have confirmed it' says so when it is not true yet, and opens the app when it is", async ({ page }) => {
  await page.goto("/");
  await page.getByRole("button", { name: "I have confirmed it" }).click();
  await expect(page.getByText("Not confirmed yet. Open the link in the email, then try again.")).toBeVisible();
  unverified = false;
  await page.getByRole("button", { name: "I have confirmed it" }).click();
  await expect(page.getByRole("heading", { name: "Confirm your email." })).toHaveCount(0);
  await expect(page.locator("#message-input")).toBeVisible();
});

test("coming back to the tab after opening the link elsewhere unlocks the app by itself", async ({ page }) => {
  await page.goto("/");
  await expect(page.getByRole("heading", { name: "Confirm your email." })).toBeVisible();
  unverified = false;
  await page.evaluate(() => window.dispatchEvent(new Event("focus")));
  await expect(page.locator("#message-input")).toBeVisible();
});

test("log out from the confirm screen goes back to the login", async ({ page }) => {
  await page.goto("/");
  await page.getByRole("button", { name: "Log out" }).click();
  await expect(page.getByRole("tab", { name: "Log in" })).toBeVisible();
});

test("the link: confirms, removes the token from the address bar, and unlocks the app on this device", async ({ page }) => {
  let sent = null;
  await page.route("**/api/auth/verify-email", (route) => {
    sent = route.request().postDataJSON();
    unverified = false;
    return route.fulfill({ json: { message: "Your email is confirmed." } });
  });
  await page.goto("/verify-email?token=abcdefghijklmnopqrstuvwxyz0123456789");
  await expect(page.getByRole("heading", { name: "Email confirmed." })).toBeVisible();
  expect(sent).toEqual({ token: "abcdefghijklmnopqrstuvwxyz0123456789" });
  expect(new URL(page.url()).search).toBe("");
  await page.getByRole("link", { name: "Continue" }).click();
  await expect(page.locator("#message-input")).toBeVisible();
});

test("the link opened on another device (not logged in) still confirms", async ({ page }) => {
  await page.addInitScript(() => localStorage.removeItem("cai_token"));
  await page.route("**/api/auth/verify-email", (route) => route.fulfill({ json: { message: "Your email is confirmed." } }));
  await page.goto("/verify-email?token=abcdefghijklmnopqrstuvwxyz0123456789");
  await expect(page.getByRole("heading", { name: "Email confirmed." })).toBeVisible();
});

test("an old or wrong link shows the server's reason and a way forward", async ({ page }) => {
  await page.route("**/api/auth/verify-email", (route) =>
    route.fulfill({ status: 400, json: { detail: "This confirmation link is invalid or has expired. Log in and ask for a new one." } }),
  );
  await page.goto("/verify-email?token=abcdefghijklmnopqrstuvwxyz0123456789");
  await expect(page.getByRole("heading", { name: "This link did not work." })).toBeVisible();
  await expect(page.getByText("invalid or has expired")).toBeVisible();
  await expect(page.getByRole("link", { name: "Log in to ask for a new link" })).toBeVisible();
});

test("a link without a token says it is incomplete and sends nothing", async ({ page }) => {
  let called = false;
  await page.route("**/api/auth/verify-email", (route) => {
    called = true;
    return route.fulfill({ json: { message: "x" } });
  });
  await page.goto("/verify-email");
  await expect(page.getByRole("heading", { name: "This link is incomplete." })).toBeVisible();
  expect(called).toBe(false);
});

test("phone: nothing scrolls sideways on the confirm screen", async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto("/");
  await expect(page.getByRole("heading", { name: "Confirm your email." })).toBeVisible();
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true);
  for (const name of ["I have confirmed it", "Send the email again", "Log out"]) {
    const box = await page.getByRole("button", { name: new RegExp(name) }).boundingBox();
    expect(box.x).toBeGreaterThanOrEqual(0);
    expect(box.x + box.width).toBeLessThanOrEqual(390);
    expect(box.height).toBeGreaterThanOrEqual(32);
  }
});
