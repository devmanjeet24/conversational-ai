import { expect, test } from "@playwright/test";

// Password recovery screens. The API is mocked here (no account is created); the real behaviour of the two endpoints
// (one-time links, expiry, signing out old sessions) is covered by backend/tests/test_password_reset.py.
const NEW = "BrandNew#Pass9";
let calls;
test.beforeEach(async ({ page }) => {
  calls = { forgot: [], reset: [] };
  await page.setViewportSize({ width: 1280, height: 800 });
  await page.route("**/api/auth/forgot-password", async (route) => {
    calls.forgot.push(route.request().postDataJSON());
    await route.fulfill({ json: { message: "If an account exists for that email, we have sent a link to reset the password. It works for 30 minutes." } });
  });
  await page.route("**/api/auth/reset-password", async (route) => {
    const body = route.request().postDataJSON();
    calls.reset.push(body);
    if (body.token === "expired-token-1234567") return route.fulfill({ status: 400, json: { detail: "This reset link is invalid or has expired. Please ask for a new one." } });
    await route.fulfill({ json: { message: "Your password was changed. Log in with the new password." } });
  });
});

test("the login screen links to it, and only on the Log in tab", async ({ page }) => {
  await page.goto("/");
  const link = page.getByRole("link", { name: "Forgot password?" });
  await expect(link).toBeVisible();
  await page.getByRole("tab", { name: "Sign up" }).click();
  await expect(link).toHaveCount(0);
  await page.getByRole("tab", { name: "Log in" }).click();
  await link.click();
  await expect(page).toHaveURL(/\/forgot-password$/);
  await expect(page.getByRole("heading", { name: "Forgot your password?" })).toBeVisible();
});

test("forgot: checks the email, then says the link was sent (without saying whether the account exists)", async ({ page }) => {
  await page.goto("/forgot-password");
  await page.getByRole("button", { name: "Send reset link" }).click();
  await expect(page.getByText("Enter your email.")).toBeVisible();
  await expect(page.getByLabel("Email")).toBeFocused();
  await page.getByLabel("Email").fill("not-an-email");
  await page.getByRole("button", { name: "Send reset link" }).click();
  await expect(page.getByText("Enter a valid email address.")).toBeVisible();
  expect(calls.forgot).toEqual([]);

  await page.getByLabel("Email").fill("  Someone@Example.com ");
  await page.getByRole("button", { name: "Send reset link" }).click();
  await expect(page.getByRole("heading", { name: "Check your email." })).toBeVisible();
  await expect(page.getByRole("status").filter({ hasText: "we have sent a link" })).toBeVisible();
  expect(calls.forgot).toEqual([{ email: "Someone@Example.com" }]);
  await expect(page.getByLabel("Email")).toHaveCount(0);
  await expect(page.getByRole("link", { name: "Back to log in" })).toHaveAttribute("href", "/");
});

test("forgot: a server error (too many requests) is shown and the form stays usable", async ({ page }) => {
  await page.route("**/api/auth/forgot-password", (route) => route.fulfill({ status: 429, json: { detail: "Too many attempts. Try again in 59 minute(s)." } }));
  await page.goto("/forgot-password");
  await page.getByLabel("Email").fill("a@b.co");
  await page.getByRole("button", { name: "Send reset link" }).click();
  await expect(page.getByText("Too many attempts. Try again in 59 minute(s).")).toBeVisible();
  await expect(page.getByRole("button", { name: "Send reset link" })).toBeEnabled();
});

test("reset: the token leaves the address bar; the two passwords must match", async ({ page }) => {
  await page.goto("/reset-password?token=good-token-abcdefghijk");
  await expect(page.getByRole("heading", { name: "Choose a new password." })).toBeVisible();
  await expect(page).toHaveURL(/\/reset-password$/); // no ?token= left behind
  await page.getByLabel("New password", { exact: true }).fill("short");
  await page.getByRole("button", { name: "Change password" }).click();
  await expect(page.getByText("Use at least 8 characters.")).toBeVisible();
  await page.getByLabel("New password", { exact: true }).fill(NEW);
  await page.getByLabel("Repeat the new password").fill(NEW + "x");
  await page.getByRole("button", { name: "Change password" }).click();
  await expect(page.getByText("The two passwords do not match.")).toBeVisible();
  expect(calls.reset).toEqual([]);
});

test("reset: success shows Password updated and a way back to log in", async ({ page }) => {
  await page.goto("/reset-password?token=good-token-abcdefghijk");
  await page.getByLabel("New password", { exact: true }).fill(NEW);
  await page.getByLabel("Repeat the new password").fill(NEW);
  await page.getByRole("button", { name: "Change password" }).click();
  await expect(page.getByRole("heading", { name: "Password updated." })).toBeVisible();
  expect(calls.reset).toEqual([{ token: "good-token-abcdefghijk", password: NEW }]);
  const login = page.getByRole("link", { name: "Log in" });
  await expect(login).toHaveAttribute("href", "/");
  await login.click();
  await expect(page.getByRole("heading", { name: "Welcome back." })).toBeVisible();
});

test("reset: an expired or used link shows the reason and offers a new one", async ({ page }) => {
  await page.goto("/reset-password?token=expired-token-1234567");
  await page.getByLabel("New password", { exact: true }).fill(NEW);
  await page.getByLabel("Repeat the new password").fill(NEW);
  await page.getByRole("button", { name: "Change password" }).click();
  await expect(page.getByText("invalid or has expired")).toBeVisible();
  await expect(page.getByRole("link", { name: "Ask for a new link" })).toHaveAttribute("href", "/forgot-password");
});

test("reset: a link without a token explains itself and does not show the form", async ({ page }) => {
  await page.goto("/reset-password");
  await expect(page.getByRole("heading", { name: "This link is incomplete." })).toBeVisible();
  await expect(page.getByRole("button", { name: "Change password" })).toHaveCount(0);
  await expect(page.getByRole("link", { name: "Ask for a new link" })).toBeVisible();
});

test("phone: no horizontal scroll, controls are 44px tall", async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  for (const url of ["/forgot-password", "/reset-password?token=good-token-abcdefghijk"]) {
    await page.goto(url);
    await expect(page.locator("h1")).toBeVisible();
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true);
    const submit = await page.locator(".login__submit").boundingBox();
    expect(submit.height).toBeGreaterThanOrEqual(44);
  }
});
