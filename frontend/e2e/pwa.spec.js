import { expect, test } from "@playwright/test";

// Installable app: manifest, icons and the tiny service worker. This is the only spec that lets the service worker run.
test.use({ serviceWorkers: "allow" });

test("the manifest is complete and every icon in it exists", async ({ page, request }) => {
  await page.goto("/");
  const href = await page.locator('link[rel="manifest"]').getAttribute("href");
  const m = await (await request.get(new URL(href, page.url()).href)).json();
  expect(m).toMatchObject({ name: "Conversational AI", start_url: "/", display: "standalone", id: "/" });
  expect(m.icons.some((i) => i.sizes === "192x192" && i.purpose === "any")).toBe(true);
  expect(m.icons.some((i) => i.sizes === "512x512" && i.purpose === "maskable")).toBe(true);
  for (const i of m.icons) {
    const r = await request.get(new URL(i.src, page.url()).href);
    expect(r.status(), i.src).toBe(200);
    expect(r.headers()["content-type"], i.src).toMatch(/image\//);
  }
});

test("the service worker registers, keeps only the offline page, and shows it when the network is gone", async ({ page, context }) => {
  await page.goto("/");
  await page.evaluate(() => navigator.serviceWorker.ready);
  await page.reload(); // the first load is not controlled yet: after a reload the worker is in charge
  await expect.poll(() => page.evaluate(() => !!navigator.serviceWorker.controller)).toBe(true);

  // it cached the offline page and nothing else (no app files, no API answers)
  const cached = await page.evaluate(async () => {
    const out = {};
    for (const k of await caches.keys()) out[k] = (await (await caches.open(k)).keys()).map((r) => new URL(r.url).pathname);
    return out;
  });
  expect(cached).toEqual({ "offline-v1": ["/offline.html"] });

  await context.setOffline(true);
  await page.goto("/", { waitUntil: "domcontentloaded" }).catch(() => {});
  await expect(page.getByRole("heading", { name: "You are offline" })).toBeVisible();
  await expect(page.getByRole("button", { name: "Try again" })).toBeVisible();
  await context.setOffline(false);
  await page.getByRole("button", { name: "Try again" }).click();
  await expect(page.getByRole("heading", { name: "You are offline" })).toHaveCount(0);
});

test("the worker leaves everything but page loads alone", async ({ request }) => {
  const sw = await (await request.get("/sw.js")).text();
  expect(sw).toContain('req.mode !== "navigate"');
  expect(sw).not.toMatch(/\/api/); // never looks at API calls
});
