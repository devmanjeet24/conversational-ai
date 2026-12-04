import { expect, test } from "@playwright/test";

// Luminance of the top-left pixels of a screenshot (decoded in a scratch page, no extra packages)
async function luminanceOf(page, browser) {
  const png = await page.screenshot({ clip: { x: 8, y: 8, width: 8, height: 8 } });
  const scratch = await browser.newPage();
  const lum = await scratch.evaluate(async (b64) => {
    const img = new Image();
    img.src = `data:image/png;base64,${b64}`;
    await img.decode();
    const c = document.createElement("canvas");
    c.width = c.height = 8;
    const ctx = c.getContext("2d");
    ctx.drawImage(img, 0, 0);
    const [r, g, b] = ctx.getImageData(4, 4, 1, 1).data;
    return 0.2126 * r + 0.7152 * g + 0.0722 * b;
  }, png.toString("base64"));
  await scratch.close();
  return lum;
}

const setStored = (value) => (v) => {
  try {
    localStorage.setItem("theme", v);
  } catch {}
};

test.describe("no white flash", () => {
  // OS is LIGHT, the user chose dark: the worst case for a flash
  test.use({ colorScheme: "light" });

  test("reloading in dark: every frame before load is already dark", async ({ page, context }) => {
    await context.addInitScript(setStored("dark"), "dark");
    await context.addInitScript(() => {
      window.__frames = [];
      const rec = () => {
        const r = document.documentElement;
        if (r) window.__frames.push({ theme: r.dataset.theme || null, scheme: r.style.colorScheme });
        if (document.readyState !== "complete") requestAnimationFrame(rec);
      };
      requestAnimationFrame(rec);
    });
    // Make the stylesheet slow, to give a flash every chance to show
    await page.route("**/*.css", async (route) => {
      await new Promise((r) => setTimeout(r, 600));
      await route.continue();
    });
    await page.goto("/styleguide");
    await page.reload();
    await page.waitForSelector(".sg-swatch");
    const frames = await page.evaluate(() => window.__frames);
    expect(frames.length).toBeGreaterThan(0);
    for (const f of frames) expect(f).toEqual({ theme: "dark", scheme: "dark" });
  });

  test("first paint with NO css and NO js is dark (inline script + critical background)", async ({ page, browser, context }) => {
    await context.addInitScript(setStored("dark"), "dark");
    await page.route(/\.(css|js)(\?.*)?$/, (route) => route.abort());
    await page.goto("/");
    expect(await page.evaluate(() => document.documentElement.dataset.theme)).toBe("dark");
    expect(await luminanceOf(page, browser)).toBeLessThan(60);
  });

  test("control: stored light gives a light first paint", async ({ page, browser, context }) => {
    await context.addInitScript(setStored("light"), "light");
    await page.route(/\.(css|js)(\?.*)?$/, (route) => route.abort());
    await page.goto("/");
    expect(await luminanceOf(page, browser)).toBeGreaterThan(200);
  });

  test("system mode follows the OS before any JS runs", async ({ page, browser }) => {
    await page.emulateMedia({ colorScheme: "dark" });
    await page.route(/\.(css|js)(\?.*)?$/, (route) => route.abort());
    await page.goto("/");
    expect(await page.evaluate(() => document.documentElement.dataset.theme)).toBe("dark");
    expect(await luminanceOf(page, browser)).toBeLessThan(60);
  });
});

test.describe("toggle, segmented control, transition", () => {
  test.use({ colorScheme: "light" });

  test("toggle cycles Light -> Dark -> System, persists, updates theme-color", async ({ page }) => {
    await page.goto("/styleguide");
    await page.evaluate(() => localStorage.removeItem("theme"));
    await page.reload();
    const toggle = page.getByRole("banner").getByRole("button", { name: /^Theme:/ }); // the header one
    await expect(toggle).toHaveAccessibleName("Theme: System");
    await toggle.click();
    await expect(toggle).toHaveAccessibleName("Theme: Light");
    expect(await page.evaluate(() => localStorage.getItem("theme"))).toBe("light");
    await toggle.click();
    await expect(toggle).toHaveAccessibleName("Theme: Dark");
    await expect.poll(() => page.evaluate(() => document.documentElement.dataset.theme)).toBe("dark");
    expect(await page.evaluate(() => document.documentElement.style.colorScheme)).toBe("dark");
    const meta = await page.evaluate(() => [...document.querySelectorAll('meta[name="theme-color"]')].map((m) => m.content));
    expect(new Set(meta).size).toBe(1);
    expect(meta[0].toLowerCase()).toBe("#141311");
    await toggle.click();
    await expect(toggle).toHaveAccessibleName("Theme: System");
    // System with a light OS resolves back to light
    await expect.poll(() => page.evaluate(() => document.documentElement.dataset.theme)).toBe("light");
  });

  test("in system mode the page follows OS changes live", async ({ page }) => {
    await page.goto("/styleguide");
    await page.evaluate(() => localStorage.removeItem("theme"));
    await page.reload();
    await page.emulateMedia({ colorScheme: "dark" });
    await expect.poll(() => page.evaluate(() => document.documentElement.dataset.theme)).toBe("dark");
    await page.emulateMedia({ colorScheme: "light" });
    await expect.poll(() => page.evaluate(() => document.documentElement.dataset.theme)).toBe("light");
  });

  test("segmented control: radiogroup semantics and arrow keys", async ({ page }) => {
    await page.goto("/styleguide");
    await page.evaluate(() => localStorage.setItem("theme", "light"));
    await page.reload();
    const group = page.getByRole("radiogroup", { name: "Theme" });
    const radios = group.getByRole("radio");
    await expect(radios).toHaveCount(3);
    await expect(radios.nth(0)).toHaveAttribute("aria-checked", "true");
    await radios.nth(0).focus();
    await page.keyboard.press("ArrowRight");
    await expect(radios.nth(1)).toHaveAttribute("aria-checked", "true");
    await expect(radios.nth(1)).toBeFocused();
    await expect.poll(() => page.evaluate(() => document.documentElement.dataset.theme)).toBe("dark");
    await page.keyboard.press("ArrowRight");
    await expect(radios.nth(2)).toHaveAttribute("aria-checked", "true");
    await page.keyboard.press("ArrowRight"); // wraps
    await expect(radios.nth(0)).toHaveAttribute("aria-checked", "true");
    await page.keyboard.press("ArrowLeft"); // wraps back
    await expect(radios.nth(2)).toHaveAttribute("aria-checked", "true");
    // exactly one tab stop (roving tabindex)
    expect(await radios.evaluateAll((els) => els.filter((e) => e.tabIndex === 0).length)).toBe(1);
    // the pill slides with transform only
    const pill = await group.locator(".ui-seg__pill").evaluate((e) => ({ t: getComputedStyle(e).transform, dur: getComputedStyle(e).transitionDuration, prop: getComputedStyle(e).transitionProperty }));
    expect(pill.prop).toBe("transform");
    expect(pill.dur).toBe("0.22s");
    expect(pill.t).not.toBe("none");
  });

  test("view transition: circle reveal from the clicked button (Chromium)", async ({ page, browserName }) => {
    test.skip(browserName !== "chromium", "checked on Chromium only here");
    await page.goto("/styleguide");
    await page.evaluate(() => localStorage.setItem("theme", "light"));
    await page.reload();
    const radio = page.getByRole("radio", { name: "Dark" });
    await radio.scrollIntoViewIfNeeded(); // measure after scrolling: the click must not move it
    const box = await radio.boundingBox();
    await radio.click();
    // the animation starts a frame or two after the click (the browser captures the old view first)
    await expect.poll(() => page.evaluate(() => document.getAnimations().some((a) => a.animationName === "theme-reveal")), { intervals: [20, 20, 50] }).toBe(true);
    const info = await page.evaluate(() => {
      const s = document.documentElement.style;
      const anims = document.getAnimations().filter((a) => a.effect?.pseudoElement);
      return {
        x: parseFloat(s.getPropertyValue("--vt-x")),
        y: parseFloat(s.getPropertyValue("--vt-y")),
        r: parseFloat(s.getPropertyValue("--vt-r")),
        names: anims.map((a) => `${a.animationName}@${a.effect.pseudoElement}`),
        dur: anims.find((a) => a.animationName === "theme-reveal")?.effect.getTiming().duration,
        vw: innerWidth,
        vh: innerHeight,
      };
    });
    expect(info.names).toContain("theme-reveal@::view-transition-new(root)");
    expect(info.dur).toBe(520);
    expect(info.x).toBeCloseTo(box.x + box.width / 2, 0);
    expect(info.y).toBeCloseTo(box.y + box.height / 2, 0);
    const farthest = Math.hypot(Math.max(info.x, info.vw - info.x), Math.max(info.y, info.vh - info.y));
    expect(info.r).toBeCloseTo(farthest, 0);
    // the old snapshot must not animate
    expect(info.names.filter((n) => n.includes("::view-transition-old(root)"))).toEqual([]);
  });

  test("reduced motion: instant switch, no transition", async ({ page }) => {
    await page.emulateMedia({ reducedMotion: "reduce" });
    await page.goto("/styleguide");
    await page.evaluate(() => localStorage.setItem("theme", "light"));
    await page.reload();
    await page.getByRole("radio", { name: "Dark" }).click();
    const anims = await page.evaluate(() => document.getAnimations().filter((a) => a.effect?.pseudoElement).length);
    expect(anims).toBe(0);
    await expect.poll(() => page.evaluate(() => document.documentElement.dataset.theme)).toBe("dark");
    // the transition-off class lasts one frame, then is removed
    await expect.poll(() => page.evaluate(() => document.documentElement.classList.contains("theme-switching"))).toBe(false);
  });

  test("no View Transitions API: falls back to an instant switch", async ({ page, context }) => {
    await context.addInitScript(() => {
      Object.defineProperty(Document.prototype, "startViewTransition", { value: undefined, configurable: true });
    });
    await page.goto("/styleguide");
    await page.evaluate(() => localStorage.setItem("theme", "light"));
    await page.reload();
    await page.getByRole("radio", { name: "Dark" }).click();
    await expect.poll(() => page.evaluate(() => document.documentElement.dataset.theme)).toBe("dark");
    // the transition-off class is removed again after one frame
    await expect.poll(() => page.evaluate(() => document.documentElement.classList.contains("theme-switching"))).toBe(false);
  });
});
