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
    await expect(page.locator(".pv__chipslot[data-show=true]")).toHaveCount(4);
    // the chips are the labelled graph nodes except "You", in the same order, and all 5 edges are drawn
    const cv = page.locator(".login__constellation");
    await expect(cv).toHaveAttribute("data-nodes", "4");
    await expect(cv).toHaveAttribute("data-edges", "5");
    const chips = await page.locator(".pv__chipslot .ui-chip").evaluateAll((els) => els.map((e) => e.firstChild.textContent.trim()));
    expect(await cv.getAttribute("data-labels")).toBe(chips.join(","));
    await expect(page.locator(".pv__caret")).toHaveCount(0);
    // no tilt, no moving orbs, no fake message box
    await page.mouse.move(100, 100); await page.mouse.move(1300, 800);
    expect(await page.locator(".pv__tilt").evaluate((e) => getComputedStyle(e).transform)).toBe("none");
    expect(await page.locator(".login__orb--1").evaluate((e) => getComputedStyle(e).animationName)).toBe("none");
    await expect(page.locator(".pv__composer")).toHaveCount(0);
  });

  test("the chip count always equals the labelled graph nodes while the loop runs", async ({ page }) => {
    await page.setViewportSize({ width: 1440, height: 900 });
    await page.reload();
    const cv = page.locator(".login__constellation");
    const seen = new Set();
    for (let i = 0; i < 40; i++) {
      const [nodes, chips] = await Promise.all([cv.getAttribute("data-nodes"), page.locator(".pv__chipslot[data-show=true]").count()]);
      if (Number(nodes) !== chips) throw new Error(`nodes ${nodes} != chips ${chips}`);
      seen.add(chips);
      await page.waitForTimeout(300);
    }
    expect(seen.has(4)).toBe(true);
  });

  test("the card tilts a little towards the pointer (max 4deg), and has no fake input", async ({ page }) => {
    await page.setViewportSize({ width: 1440, height: 900 });
    await page.reload();
    await expect(page.locator(".pv__tilt")).toBeVisible();
    await expect.poll(async () => { await page.mouse.move(1380, 110); await page.mouse.move(1400, 100); return page.locator(".pv__tilt").evaluate((e) => e.style.getPropertyValue("--ry")); }).not.toBe("");
    const [rx, ry] = await page.locator(".pv__tilt").evaluate((e) => [parseFloat(e.style.getPropertyValue("--rx")), parseFloat(e.style.getPropertyValue("--ry"))]);
    expect(Math.abs(rx)).toBeLessThanOrEqual(4);
    expect(Math.abs(ry)).toBeLessThanOrEqual(4);
    await expect(page.locator(".pv__composer")).toHaveCount(0);
    await expect(page.locator(".pv__live")).toContainText("Live preview");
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
    await expect(page.locator(".login__titletext[data-active=true]")).toHaveText("Create your account.");
    await expect(page.locator(".strength")).toBeVisible();
  });
});
