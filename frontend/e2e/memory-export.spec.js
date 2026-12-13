import { expect, test } from "@playwright/test";
import fs from "node:fs";

// Export > What the memory learned: Memory (JSON), Entities (CSV), Facts (CSV). The facts and entities are added through the real memory
// API (no AI needed); the file is the real download. The server's export is covered by backend/tests/test_memory_export.py.
const API = "http://localhost:8000";
let token = "";
let fullId = "";
let emptyId = "";
const auth = () => ({ Authorization: `Bearer ${token}` });

test.beforeAll(async ({ request }) => {
  const r = await request.post(`${API}/api/auth/register`, { data: { email: `e2e-memx-${Date.now()}-${Math.random().toString(36).slice(2, 8)}@example.com`, password: "E2eMemx#2026", name: "E2E Memx" } });
  token = (await r.json()).access_token;
  const mk = async (title) => (await (await request.post(`${API}/api/conversations`, { headers: auth(), data: { title, memory_type: "hybrid" } })).json()).id;
  fullId = await mk("Memory chat");
  emptyId = await mk("Empty chat");
  await request.post(`${API}/api/conversations/${fullId}/memory/entities`, { headers: auth(), data: { name: "Priya", entity_type: "person", description: "Works at Acme, in Pune", is_global: false } });
  await request.post(`${API}/api/conversations/${fullId}/memory/graph`, { headers: auth(), data: { subject: "Priya", predicate: "works_at", object: "Acme" } });
  await request.post(`${API}/api/conversations/${fullId}/memory/graph`, { headers: auth(), data: { subject: "=HYPERLINK(\"http://evil.example\")", predicate: "is", object: "a \"trick\"" } });
});
test.afterAll(async ({ request }) => {
  if (token) await request.delete(`${API}/api/auth/me?confirm=DELETE`, { headers: auth() }).catch(() => {});
});

test.beforeEach(async ({ page }) => {
  await page.setViewportSize({ width: 1280, height: 800 });
  await page.addInitScript((t) => localStorage.setItem("cai_token", t), token);
});

async function openExport(page, id, title) {
  await page.goto(`/c/${id}`);
  await expect(page.getByLabel("Chat title")).toHaveValue(title);
  await page.getByRole("button", { name: "Export chat" }).click();
  return page.getByRole("menu", { name: "Export" });
}
const save = async (page, menu, item) => {
  const [dl] = await Promise.all([page.waitForEvent("download"), menu.getByRole("menuitem", { name: item }).click()]);
  return { name: dl.suggestedFilename(), text: fs.readFileSync(await dl.path(), "utf8") };
};

test("the Export menu has a section for what the memory learned", async ({ page }) => {
  const menu = await openExport(page, fullId, "Memory chat");
  await expect(menu).toContainText("What the memory learned");
  for (const name of ["Markdown", "JSON", "Plain text", "Memory (JSON)", "Entities (CSV)", "Facts (CSV)"]) await expect(menu.getByRole("menuitem", { name, exact: true })).toBeVisible();
});

test("Facts (CSV): a header, one row per fact, and a formula cannot run when opened in a spreadsheet", async ({ page }) => {
  const menu = await openExport(page, fullId, "Memory chat");
  const { name, text } = await save(page, menu, "Facts (CSV)");
  expect(name).toBe("Memory_chat.facts.csv");
  expect(text.startsWith("﻿subject,relation,object,learned_at\r\n")).toBe(true);
  const rows = text.trim().split("\r\n");
  expect(rows).toHaveLength(3);
  expect(rows[1]).toMatch(/^Priya,works_at,Acme,20\d\d-/);
  expect(rows[2].startsWith(`"'=HYPERLINK(""http://evil.example"")",is,"a ""trick""",`)).toBe(true); // starts with ' and is quoted
  await expect(page.locator(".toast")).toContainText("Exported Memory_chat.facts.csv");
});

test("Entities (CSV) and Memory (JSON)", async ({ page }) => {
  const menu = await openExport(page, fullId, "Memory chat");
  const csv = await save(page, menu, "Entities (CSV)");
  expect(csv.text.split("\r\n")[0]).toBe("﻿name,type,description,mentions,versions,last_updated");
  expect(csv.text).toContain('Priya,person,"Works at Acme, in Pune"');
  await page.getByRole("button", { name: "Export chat" }).click();
  const json = await save(page, page.getByRole("menu", { name: "Export" }), "Memory (JSON)");
  expect(json.name).toBe("Memory_chat.memory.json");
  const d = JSON.parse(json.text);
  expect(d.entities.map((e) => e.name)).toEqual(["Priya"]);
  expect(d.facts).toHaveLength(2);
  expect(d.chat.title).toBe("Memory chat");
});

test("a chat with nothing in its memory says so instead of saving an empty file", async ({ page }) => {
  const menu = await openExport(page, emptyId, "Empty chat");
  let downloaded = false;
  page.on("download", () => (downloaded = true));
  await menu.getByRole("menuitem", { name: "Facts (CSV)" }).click();
  await expect(page.locator(".toast", { hasText: "Nothing to export yet" })).toContainText("no facts");
  expect(downloaded).toBe(false);
});
