import { expect, test } from "@playwright/test";

// Hybrid memory in the UI (the memory logic itself is covered by backend/tests/test_hybrid.py). Needs the backend on :8000.
const API = "http://localhost:8000";
let token = "";
let convId = "";

test.beforeAll(async ({ request }) => {
  const r = await request.post(`${API}/api/auth/register`, { data: { email: `e2e-hybrid-${Date.now()}-${Math.random().toString(36).slice(2, 8)}@example.com`, password: "E2eHybrid#2026", name: "E2E Hybrid" } });
  token = (await r.json()).access_token;
  const c = await request.post(`${API}/api/conversations`, { headers: { Authorization: `Bearer ${token}` }, data: { title: "Hybrid chat", memory_type: "hybrid" } });
  convId = (await c.json()).id;
});
test.afterAll(async ({ request }) => {
  if (token) await request.delete(`${API}/api/auth/me?confirm=DELETE`, { headers: { Authorization: `Bearer ${token}` } }).catch(() => {});
});

test.beforeEach(async ({ page }) => {
  await page.setViewportSize({ width: 1280, height: 900 });
  await page.addInitScript((t) => localStorage.setItem("cai_token", t), token);
});

test("the welcome screen offers Hybrid as a fifth card and it can be picked with the keyboard", async ({ page }) => {
  await page.goto("/");
  const group = page.locator(".mem-cards");
  await expect(group.getByRole("radio")).toHaveCount(5);
  const hybrid = group.getByRole("radio", { name: /Hybrid/ });
  await expect(hybrid).toContainText("Summary, entities and relationships working together");
  await group.getByRole("radio", { name: /Knowledge graph/ }).click();
  await page.keyboard.press("ArrowRight");
  await expect(hybrid).toHaveAttribute("aria-checked", "true");
  await expect(hybrid).toBeFocused();
  // the card fills the last row on its own
  const [card, first] = await Promise.all([hybrid.boundingBox(), group.getByRole("radio").first().boundingBox()]);
  expect(card.width).toBeGreaterThan(first.width * 1.8);
});

test("a Hybrid chat shows Hybrid in the top bar and uses all three memory tabs", async ({ page }) => {
  await page.goto(`/c/${convId}`);
  await expect(page.getByLabel("Chat title")).toHaveValue("Hybrid chat");
  await expect(page.getByRole("button", { name: /Hybrid/ }).first()).toBeVisible();
  const panel = page.getByRole("tablist", { name: "Memory views" });
  for (const name of [/Entities/, /Graph/, /Summary/]) {
    await expect(panel.getByRole("tab", { name })).toBeVisible();
    await expect(panel.getByRole("tab", { name })).not.toHaveAttribute("aria-describedby", "mp-hint"); // none of them is greyed out
  }
  await expect(panel.getByRole("tab", { name: /Entities/ })).toHaveAttribute("aria-selected", "true"); // it opens on the first
});

test("Hybrid can be chosen from the command palette", async ({ page }) => {
  await page.goto("/");
  await expect(page.getByRole("heading", { level: 2 })).toBeVisible(); // the app is up
  await page.keyboard.press("Control+k");
  const d = page.locator("dialog.palette");
  await expect(d.getByRole("combobox")).toBeFocused();
  await page.keyboard.type("hybrid");
  await expect(d.getByRole("group", { name: "Memory types" }).getByRole("option")).toContainText("Hybrid");
});
