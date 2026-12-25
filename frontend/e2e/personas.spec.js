import { expect, test } from "@playwright/test";
import AxeBuilder from "@axe-core/playwright";

// Settings > Personas against the real backend (a throw-away database).
const API = "http://localhost:8000";
let token;
const auth = () => ({ Authorization: `Bearer ${token}` });

test.beforeEach(async ({ context, request }) => {
  const reg = await request.post(`${API}/api/auth/register`, { data: { email: `e2e-persona-${Date.now()}-${Math.floor(Math.random() * 1e6)}@example.com`, password: "E2e#Passw0rd", name: "Ada" } });
  token = (await reg.json()).access_token;
  await context.addCookies([{ name: "cai_session", value: token, url: API, httpOnly: true, sameSite: "Lax" }]);
  await context.addInitScript(() => localStorage.setItem("cai_session", "1"));
});

async function openPersonas(page) {
  await page.goto("/settings");
  await page.getByRole("button", { name: "Personas" }).or(page.getByRole("tab", { name: "Personas" })).first().click();
  await expect(page.getByRole("list", { name: "Personas" }).getByRole("listitem")).toHaveCount(5);
}
const rows = (page) => page.getByRole("list", { name: "Personas" }).getByRole("listitem");

test("create a persona, then delete it with a confirm", async ({ page }) => {
  await openPersonas(page);
  await expect(page.getByRole("button", { name: /^Delete / })).toHaveCount(0); // built-in ones have no delete
  await page.getByRole("button", { name: "New persona" }).click();
  await page.getByRole("button", { name: "Create persona" }).click();
  await expect(page.getByText("Give the persona a name.")).toBeVisible();
  await expect(page.getByLabel("Name")).toBeFocused();
  await page.getByLabel("Name").fill("Chef");
  await page.getByLabel("Description").fill("Cooks with what you have");
  await page.getByLabel("Instructions").fill("Answer like a chef.");
  await page.getByRole("button", { name: "Create persona" }).click();
  await expect(rows(page)).toHaveCount(6);
  await expect(rows(page).filter({ hasText: "Chef" })).toContainText("Hybrid");
  await page.getByRole("button", { name: "Delete Chef" }).click();
  await page.getByRole("button", { name: "Cancel" }).click();
  await expect(rows(page)).toHaveCount(6);
  await page.getByRole("button", { name: "Delete Chef" }).click();
  await page.getByRole("button", { name: "Confirm delete Chef" }).click();
  await expect(rows(page)).toHaveCount(5);
});

test("a persona that a chat uses is not deleted, and the screen says how many chats", async ({ page, request }) => {
  const id = `p_${Date.now()}`;
  await request.post(`${API}/api/personas`, { headers: auth(), data: { id, name: "Coach", system_prompt: "Coach me.", personality: "" } });
  await request.post(`${API}/api/conversations`, { headers: auth(), data: { persona_id: id, title: "With coach" } });
  await page.goto("/settings");
  await page.getByRole("button", { name: "Personas" }).or(page.getByRole("tab", { name: "Personas" })).first().click();
  await page.getByRole("button", { name: "Delete Coach" }).click();
  await page.getByRole("button", { name: "Confirm delete Coach" }).click();
  await expect(page.getByRole("alert").filter({ hasText: "used by 1 chat" })).toBeVisible();
  await expect(rows(page).filter({ hasText: "Coach" })).toHaveCount(1);
});

test("deleting the default persona makes General Assistant the default again", async ({ page, request }) => {
  const id = `p_${Date.now()}`;
  await request.post(`${API}/api/personas`, { headers: auth(), data: { id, name: "Poet", system_prompt: "Rhyme.", personality: "" } });
  await page.goto("/settings");
  await page.getByRole("button", { name: "Memory defaults" }).or(page.getByRole("tab", { name: "Memory defaults" })).first().click();
  await page.getByLabel("Default persona").selectOption(id);
  await page.getByRole("button", { name: "Personas" }).or(page.getByRole("tab", { name: "Personas" })).first().click();
  await page.getByRole("button", { name: "Delete Poet" }).click();
  await page.getByRole("button", { name: "Confirm delete Poet" }).click();
  await expect(rows(page).filter({ hasText: "Poet" })).toHaveCount(0);
  await page.getByRole("button", { name: "Memory defaults" }).or(page.getByRole("tab", { name: "Memory defaults" })).first().click();
  await expect(page.getByLabel("Default persona")).toHaveValue("general_assistant");
});

test("on a phone the form fits, and the section has no accessibility violations", async ({ page }) => {
  await page.setViewportSize({ width: 360, height: 780 });
  await openPersonas(page);
  await page.getByRole("button", { name: "New persona" }).click();
  expect(await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth)).toBeLessThanOrEqual(0);
  const result = await new AxeBuilder({ page }).include(".sp-section").analyze();
  expect(result.violations.map((v) => v.id)).toEqual([]);
});
