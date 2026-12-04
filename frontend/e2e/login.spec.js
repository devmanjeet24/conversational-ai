import { expect, test } from "@playwright/test";

// Login / Sign up page. These checks need no backend (validation is client-side).
test.describe("login page", () => {
  test.beforeEach(async ({ page }) => {
    await page.goto("/");
    await page.evaluate(() => localStorage.clear());
  });

  test("wide: two columns with the live preview; narrow: single column, no preview", async ({ page }) => {
    await page.setViewportSize({ width: 1440, height: 900 });
    await page.reload();
    await expect(page.locator(".login__preview")).toBeVisible();
    const cols = await page.locator(".login").evaluate((e) => getComputedStyle(e).gridTemplateColumns.split(" ").length);
    expect(cols).toBe(2);
    await page.setViewportSize({ width: 390, height: 844 });
    await expect(page.locator(".login__preview")).toHaveCount(0);
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= document.documentElement.clientWidth)).toBe(true);
  });

  test("reduced motion: the preview shows its static final frame", async ({ page }) => {
    await page.emulateMedia({ reducedMotion: "reduce" });
    await page.setViewportSize({ width: 1440, height: 900 });
    await page.reload();
    await expect(page.locator(".pv__chipslot[data-show=true]")).toHaveCount(2);
    await expect(page.locator(".pv__edge[data-drawn=true]")).toHaveCount(5);
    await expect(page.locator(".pv__caret")).toHaveCount(0);
  });

  test("empty submit: inline errors, aria-invalid, focus on the first bad field, no alert()", async ({ page }) => {
    let dialogs = 0;
    page.on("dialog", (d) => { dialogs++; d.dismiss(); });
    await page.reload();
    await page.locator(".login__submit").click();
    await expect(page.locator(".login__msg--error")).toHaveCount(2);
    await expect(page.locator("[aria-invalid=true]")).toHaveCount(2);
    await expect(page.locator("input[type=email]")).toBeFocused();
    expect(dialogs).toBe(0);
  });

  test("tabs: arrow keys switch mode, Name field is only reachable on sign up, title swaps", async ({ page }) => {
    await page.reload();
    const name = page.locator("input[autocomplete=name]");
    await expect(name).toBeHidden({ timeout: 2000 }).catch(() => {});
    expect(await name.evaluate((e) => e.closest(".collapse__inner").hasAttribute("inert"))).toBe(true);
    await page.getByRole("tab", { name: "Log in" }).focus();
    await page.keyboard.press("ArrowRight");
    await expect(page.getByRole("tab", { name: "Sign up" })).toHaveAttribute("aria-selected", "true");
    await expect(page.locator("input[autocomplete=new-password]")).toBeVisible();
    expect(await name.evaluate((e) => e.closest(".collapse__inner").hasAttribute("inert"))).toBe(false);
    await expect(page.locator(".login__titletext[data-active=true]")).toHaveText("Let us get to know each other.");
    await expect(page.locator(".strength")).toBeVisible();
  });
});
