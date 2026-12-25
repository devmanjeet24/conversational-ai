import AxeBuilder from "@axe-core/playwright";
import { expect, test } from "@playwright/test";

// Knowledge base UI: the dialog (upload, status, delete) and the Sources line under an answer.
// Needs the backend on :8000 (throw-away account). The documents API and the saved messages are mocked in the page, so no AI key,
// no upload to Google and no cost; the server side (indexing, search, isolation) is covered by backend/tests.
const API = "http://localhost:8000";
let token = "";
let convId = "";
const auth = () => ({ Authorization: `Bearer ${token}` });

test.beforeAll(async ({ request }) => {
  try {
    const r = await request.post(`${API}/api/auth/register`, { data: { email: `e2e-kb-${Date.now()}@example.com`, password: "E2eKnow#2026", name: "KB Tester" } });
    token = (await r.json()).access_token || "";
    convId = (await (await request.post(`${API}/api/conversations`, { headers: auth(), data: { persona_id: "general_assistant", memory_type: "buffer", title: "KB chat" } })).json()).id;
  } catch {
    token = "";
  }
});
test.afterAll(async ({ request }) => {
  if (token) await request.delete(`${API}/api/auth/me?confirm=DELETE`, { headers: auth() }).catch(() => {});
});
test.beforeEach(async ({ page }) => {
  test.skip(!token, "backend not reachable on :8000");
  await page.addInitScript((t) => { if (!sessionStorage.getItem("seeded")) { localStorage.setItem("cai_token", t); sessionStorage.setItem("seeded", "1"); } }, token);
  await page.setViewportSize({ width: 1440, height: 900 });
});

const LIMITS = { max_documents: 20, max_file_mb: 10, max_chunks: 500, available: true };
const doc = (id, filename, status = "ready", extra = {}) => ({ id, filename, size_bytes: 2048, status, error: null, chunk_count: status === "ready" ? 3 : 0, created_at: new Date().toISOString(), ...extra });

// A stateful stand-in for /api/documents. A new upload stays "processing" for `readsFor` list requests, then becomes ready.
async function mockDocs(page, { docs = [], readsFor = 2, available = true, uploadError = null } = {}) {
  const state = { docs: [...docs], calls: [], reads: new Map() };
  await page.route("**/api/documents**", async (route) => {
    const req = route.request();
    const url = new URL(req.url());
    const m = url.pathname.match(/^\/api\/documents\/(.+)$/);
    state.calls.push(`${req.method()} ${url.pathname}`);
    if (req.method() === "GET" && !m) {
      state.docs = state.docs.map((d) => {
        if (d.status !== "processing") return d;
        const n = (state.reads.get(d.id) || 0) + 1;
        state.reads.set(d.id, n);
        return n >= readsFor ? { ...d, status: "ready", chunk_count: 4 } : d;
      });
      return route.fulfill({ json: { documents: state.docs, ...LIMITS, available } });
    }
    if (req.method() === "POST" && !m) {
      if (uploadError) return route.fulfill({ status: 422, json: { detail: uploadError } });
      const name = /filename="([^"]+)"/.exec(req.postData() || "")?.[1] || "file.txt";
      const d = doc(`new-${state.docs.length}`, name, "processing");
      state.docs = [d, ...state.docs];
      return route.fulfill({ status: 202, json: d });
    }
    if (req.method() === "POST" && m?.[1].endsWith("/retry")) {
      const id = m[1].replace("/retry", "");
      state.docs = state.docs.map((d) => (d.id === id ? { ...d, status: "processing", error: null, can_retry: false } : d));
      return route.fulfill({ status: 202, json: state.docs.find((d) => d.id === id) });
    }
    if (req.method() === "DELETE" && m) {
      state.docs = state.docs.filter((d) => d.id !== m[1]);
      return route.fulfill({ json: { status: "deleted" } });
    }
    return route.continue();
  });
  return state;
}

const dialog = (page) => page.locator("dialog.kb");
async function openKnowledge(page) {
  await page.goto("/");
  await page.getByRole("button", { name: "Knowledge base" }).click();
  await expect(dialog(page)).toBeVisible();
}

test("the sidebar button opens the knowledge base with an empty state, the limits and the privacy line", async ({ page }) => {
  await mockDocs(page);
  await openKnowledge(page);
  await expect(dialog(page).getByRole("heading", { name: "Knowledge base" })).toBeVisible();
  await expect(dialog(page)).toContainText("up to 10 MB each, up to 20 documents");
  await expect(dialog(page)).toContainText("sent to Google to be indexed");
  await expect(dialog(page)).toContainText("Your documents (0 of 20)");
  await expect(dialog(page)).toContainText("No documents yet");
  await page.keyboard.press("Escape");
  await expect(dialog(page)).toBeHidden();
  await expect(page.getByRole("button", { name: "Knowledge base" })).toBeFocused(); // focus goes back to what opened it
});

test("it also opens from the command palette", async ({ page }) => {
  await mockDocs(page);
  await page.goto("/");
  await page.locator(".sb-search").focus();
  await page.waitForTimeout(300); // the shortcut is listened for just after the first paint
  await page.keyboard.press("Control+k");
  await expect(page.locator("dialog.palette").getByRole("combobox")).toBeFocused();
  await page.keyboard.type("knowledge");
  await page.getByRole("option", { name: /Open knowledge base/ }).click();
  await expect(dialog(page)).toBeVisible();
});

test("an uploaded file shows Reading, then Ready with its pieces, without reloading", async ({ page }) => {
  const state = await mockDocs(page, { readsFor: 2 });
  await openKnowledge(page);
  await dialog(page).locator('input[type="file"]').setInputFiles({ name: "resume.txt", mimeType: "text/plain", buffer: Buffer.from("Python, FastAPI and Docker skills") });
  const row = dialog(page).getByRole("listitem").filter({ hasText: "resume.txt" });
  await expect(row).toBeVisible();
  await expect(row.getByRole("status")).toHaveText("Reading…");
  await expect(row.getByRole("status")).toHaveText("Ready", { timeout: 8000 });
  await expect(row).toContainText("4 pieces");
  await expect(dialog(page)).toContainText("Your documents (1 of 20)");
  expect(state.calls.filter((c) => c === "POST /api/documents")).toHaveLength(1);
});

test("several files are uploaded one after the other", async ({ page }) => {
  const state = await mockDocs(page, { readsFor: 1 });
  await openKnowledge(page);
  await dialog(page).locator('input[type="file"]').setInputFiles([
    { name: "a.txt", mimeType: "text/plain", buffer: Buffer.from("alpha") },
    { name: "b.txt", mimeType: "text/plain", buffer: Buffer.from("beta") },
  ]);
  await expect(dialog(page).getByRole("listitem")).toHaveCount(2);
  expect(state.calls.filter((c) => c === "POST /api/documents")).toHaveLength(2);
});

test("a document that could not be read says why in plain words", async ({ page }) => {
  await mockDocs(page, { docs: [doc("f1", "scan.pdf", "failed", { error: "This PDF has no selectable text (it may be a scan)." })] });
  await openKnowledge(page);
  const row = dialog(page).getByRole("listitem").filter({ hasText: "scan.pdf" });
  await expect(row.getByRole("status")).toHaveText("Failed");
  await expect(row).toContainText("no selectable text");
});

test("Retry appears only when the text was read, and finishes the document without a new upload", async ({ page }) => {
  const state = await mockDocs(page, { readsFor: 2, docs: [
    doc("f1", "notes.txt", "failed", { error: "The embedding service is rate-limited right now. Try again in a minute.", can_retry: true }),
    doc("f2", "scan.pdf", "failed", { error: "This PDF has no selectable text (it may be a scan).", can_retry: false }),
  ] });
  await openKnowledge(page);
  await expect(dialog(page).getByRole("button", { name: "Retry scan.pdf" })).toHaveCount(0);
  await dialog(page).getByRole("button", { name: "Retry notes.txt" }).click();
  const row = dialog(page).getByRole("listitem").filter({ hasText: "notes.txt" });
  await expect(row.getByRole("status")).toHaveText("Ready", { timeout: 8000 });
  await expect(dialog(page).getByRole("button", { name: "Retry notes.txt" })).toHaveCount(0);
  expect(state.calls).toContain("POST /api/documents/f1/retry");
  expect(state.calls).not.toContain("POST /api/documents");
});

test("a refused upload shows the reason and adds no row", async ({ page }) => {
  await mockDocs(page, { uploadError: "Images cannot go in the knowledge base. Upload a PDF or a text file." });
  await openKnowledge(page);
  await dialog(page).locator('input[type="file"]').setInputFiles({ name: "pic.png", mimeType: "image/png", buffer: Buffer.from("x") });
  await expect(dialog(page).getByRole("alert")).toContainText("pic.png: Images cannot go in the knowledge base");
  await expect(dialog(page).getByRole("list", { name: "Your documents" })).toHaveCount(0); // no list at all: still empty
  await expect(dialog(page)).toContainText("No documents yet");
});

test("delete asks first: Cancel keeps the file, Delete removes it", async ({ page }) => {
  const state = await mockDocs(page, { docs: [doc("d1", "notes.txt"), doc("d2", "resume.pdf")] });
  await openKnowledge(page);
  await dialog(page).getByRole("button", { name: "Delete notes.txt" }).click();
  await dialog(page).getByRole("button", { name: "Cancel" }).click();
  await expect(dialog(page).getByRole("listitem")).toHaveCount(2);
  expect(state.calls.some((c) => c.startsWith("DELETE"))).toBe(false);

  await dialog(page).getByRole("button", { name: "Delete notes.txt" }).click();
  await dialog(page).getByRole("button", { name: "Confirm delete notes.txt" }).click();
  await expect(dialog(page).getByRole("listitem")).toHaveCount(1);
  await expect(dialog(page)).not.toContainText("notes.txt");
  expect(state.calls).toContain("DELETE /api/documents/d1");
});

test("at 20 documents the upload is switched off and says why", async ({ page }) => {
  await mockDocs(page, { docs: Array.from({ length: 20 }, (_, i) => doc(`d${i}`, `file${i}.txt`)) });
  await openKnowledge(page);
  await expect(dialog(page)).toContainText("You have 20 documents. Delete one to add another.");
  await expect(dialog(page).getByRole("button", { name: "Choose files" })).toBeDisabled();
});

test("a server without the vector database says the knowledge base is not available", async ({ page }) => {
  await mockDocs(page, { available: false });
  await openKnowledge(page);
  await expect(dialog(page)).toContainText("not available on this server");
  await expect(dialog(page).getByRole("button", { name: "Choose files" })).toHaveCount(0);
});

test("a list that cannot be loaded offers Try again", async ({ page }) => {
  let fail = true;
  await page.route("**/api/documents", (r) => (r.request().method() === "GET" && fail ? r.fulfill({ status: 500, json: { detail: "Request failed (500)" } }) : r.fulfill({ json: { documents: [], ...LIMITS } })));
  await openKnowledge(page);
  await expect(dialog(page).getByRole("alert")).toContainText("Request failed (500)");
  fail = false;
  await dialog(page).getByRole("button", { name: "Try again" }).click();
  await expect(dialog(page)).toContainText("No documents yet");
});

test("the dialog has no accessibility violations (list, failed row, confirm step)", async ({ page }) => {
  await mockDocs(page, { docs: [doc("a", "resume.pdf"), doc("b", "scan.pdf", "failed", { error: "No readable text was found in this file.", can_retry: true }), doc("c", "new.txt", "processing")] });
  await openKnowledge(page);
  await dialog(page).getByRole("button", { name: "Delete resume.pdf" }).click();
  const result = await new AxeBuilder({ page }).include("dialog.kb").analyze();
  expect(result.violations.map((v) => `${v.id}: ${v.nodes.map((n) => n.target).join(" ")}`)).toEqual([]);
});

// ---- Sources under an answer (the saved messages are replaced in the page: the server saves them in backend/tests)
const SOURCES = [
  { document_id: "d1", filename: "resume.pdf", position: 0, snippet: "Skills: Python, FastAPI, PostgreSQL, Docker and React", score: 0.78 },
  { document_id: "d1", filename: "resume.pdf", position: 2, snippet: "Experience: built a chatbot with memory", score: 0.61 },
  { document_id: "d2", filename: "notes.txt", position: 0, snippet: "Interview next week", score: 0.58 },
];

async function mockSavedAnswer(page, sources) {
  await page.route(`**/api/conversations/${convId}`, async (route) => {
    if (route.request().method() !== "GET") return route.continue();
    const real = await (await route.fetch()).json();
    const at = new Date().toISOString();
    const messages = [
      { id: "m1", conversation_id: convId, role: "user", content: "What are my skills?", token_count: 5, created_at: at, attachments: [], feedback: null, sources: null },
      { id: "m2", conversation_id: convId, role: "assistant", content: "You know Python, FastAPI and Docker.", token_count: 9, created_at: at, attachments: [], feedback: null, sources },
    ];
    return route.fulfill({ json: { ...real, messages } });
  });
}

test("an answer built from documents shows its sources, folded until opened", async ({ page }) => {
  await mockSavedAnswer(page, SOURCES);
  await page.goto(`/c/${convId}`);
  const group = page.getByRole("group", { name: "Sources for this reply" });
  const toggle = group.getByRole("button", { name: /Sources \(3\)/ });
  await expect(toggle).toHaveAttribute("aria-expanded", "false");
  await expect(toggle).toContainText("resume.pdf, notes.txt"); // the files, even while folded
  await expect(group.getByRole("listitem")).toHaveCount(0);
  await toggle.focus();
  await page.keyboard.press("Enter");
  await expect(toggle).toHaveAttribute("aria-expanded", "true");
  const items = group.getByRole("listitem");
  await expect(items).toHaveCount(3);
  await expect(items.first()).toContainText("resume.pdf");
  await expect(items.first()).toContainText("part 1");
  await expect(items.first()).toContainText("Skills: Python, FastAPI, PostgreSQL, Docker and React");
  await expect(items.nth(1)).toContainText("part 3");
  await toggle.click();
  await expect(items).toHaveCount(0);
});

test("an answer without sources shows no Sources line", async ({ page }) => {
  await mockSavedAnswer(page, null);
  await page.goto(`/c/${convId}`);
  await expect(page.getByText("You know Python, FastAPI and Docker.")).toBeVisible();
  await expect(page.getByRole("group", { name: "Sources for this reply" })).toHaveCount(0);
});

test("sources never overflow the column when the file name and snippet are very long", async ({ page }) => {
  await mockSavedAnswer(page, [{ document_id: "d", filename: `${"very-long-file-name-".repeat(8)}.pdf`, position: 0, snippet: "x".repeat(160), score: 0.7 }]);
  await page.setViewportSize({ width: 390, height: 800 });
  await page.goto(`/c/${convId}`);
  await page.getByRole("button", { name: /Sources \(1\)/ }).click();
  const overflow = await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
  expect(overflow).toBeLessThanOrEqual(0);
});

// ---- the real server (no mocks): a tiny file is really indexed by Gemini and really deleted. Skipped when the server has no Gemini key.
test("real server: a small file becomes Ready, is listed after a reload, and can be deleted", async ({ page, request }) => {
  test.setTimeout(90000);
  const probe = await request.post(`${API}/api/documents`, { headers: auth(), multipart: { file: { name: "probe.txt", mimeType: "text/plain", buffer: Buffer.from("Probe document about Python, FastAPI and Docker skills.") } } });
  test.skip(probe.status() === 503, "the server has no Gemini key or no vector database");
  expect(probe.status()).toBe(202);
  await request.delete(`${API}/api/documents/${(await probe.json()).id}`, { headers: auth() });

  await page.goto("/");
  await page.getByRole("button", { name: "Knowledge base" }).click();
  await dialog(page).locator('input[type="file"]').setInputFiles({ name: "skills.txt", mimeType: "text/plain", buffer: Buffer.from("Skills: Python, FastAPI, PostgreSQL and Docker. Experience: built a chatbot with memory.") });
  const row = dialog(page).getByRole("listitem").filter({ hasText: "skills.txt" });
  await expect(row.getByRole("status")).toHaveText("Ready", { timeout: 45000 });
  await expect(row).toContainText("1 piece");

  await page.reload();
  await page.getByRole("button", { name: "Knowledge base" }).click();
  await expect(dialog(page).getByRole("listitem").filter({ hasText: "skills.txt" })).toBeVisible();

  await dialog(page).getByRole("button", { name: "Delete skills.txt" }).click();
  await dialog(page).getByRole("button", { name: "Confirm delete skills.txt" }).click();
  await expect(dialog(page)).toContainText("No documents yet");
  const left = await (await request.get(`${API}/api/documents`, { headers: auth() })).json();
  expect(left.documents).toEqual([]);
});
