import { expect, test } from "@playwright/test";

// Files and images in a message. Uploads go to the REAL backend (so its checks run); the chat itself is a small in-test server
// like edit.spec.js. The real prompt building, limits, ownership and clean-up are covered by backend/tests/test_attachments.py.
const API = "http://localhost:8000";
const PNG = Buffer.from("iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==", "base64");
let token = "";
let convId = "";
let msgs;
let sent;
let uploaded;
let rewindIds;
let n;
const at = () => new Date(Date.now() - 600000 + n * 1000).toISOString();
const add = (role, content, attachments = []) => msgs.push({ id: `srv-${++n}`, conversation_id: convId, role, content, token_count: 3, created_at: at(), attachments });

test.beforeAll(async ({ request }) => {
  const r = await request.post(`${API}/api/auth/register`, { data: { email: `e2e-attach-${Date.now()}-${Math.random().toString(36).slice(2, 8)}@example.com`, password: "E2eAttach#2026", name: "E2E Attach" } });
  token = (await r.json()).access_token;
  const c = await request.post(`${API}/api/conversations`, { headers: { Authorization: `Bearer ${token}` }, data: { title: "Attach chat" } });
  convId = (await c.json()).id;
});
test.afterAll(async ({ request }) => {
  if (token) await request.delete(`${API}/api/auth/me?confirm=DELETE`, { headers: { Authorization: `Bearer ${token}` } }).catch(() => {});
});

test.beforeEach(async ({ page }) => {
  n = 0;
  msgs = [];
  sent = [];
  uploaded = {};
  rewindIds = [];
  await page.setViewportSize({ width: 1280, height: 800 });
  await page.addInitScript((t) => localStorage.setItem("cai_token", t), token);
  page.on("response", async (res) => {
    if (res.url().endsWith("/api/attachments") && res.request().method() === "POST" && res.ok()) {
      const a = await res.json().catch(() => null);
      if (a) uploaded[a.id] = a;
    }
  });
  await page.route(`**/api/conversations/${convId}`, async (route) => {
    if (route.request().method() !== "GET") return route.continue();
    const res = await route.fetch().catch(() => null);
    if (!res) return;
    await route.fulfill({ response: res, json: { ...(await res.json()), messages: msgs } });
  });
  await page.route(`**/api/conversations/${convId}/messages/from/*`, async (route) => {
    const id = route.request().url().split("/").pop();
    const i = msgs.findIndex((m) => m.id === id);
    const had = msgs[i]?.attachments?.map((a) => a.id) || [];
    msgs.splice(i);
    await route.fulfill({ json: { deleted_messages: 2, attachment_ids: had } });
  });
  await page.route(`**/api/conversations/${convId}/messages`, async (route) => {
    if (route.request().method() !== "POST") return route.continue();
    const body = route.request().postDataJSON();
    sent.push(body);
    add("user", body.content, body.attachment_ids.map((id) => uploaded[id]).filter(Boolean));
    add("assistant", "Got it.");
    const ev = (o) => `data: ${JSON.stringify(o)}\n\n`;
    await route.fulfill({ status: 200, headers: { "content-type": "text/event-stream" }, body: ev({ type: "metadata", data: {} }) + ev({ type: "token", token: "Got it." }) + ev({ type: "done", data: {} }) });
  });
  await page.goto(`/c/${convId}`);
  await expect(page.getByLabel("Chat title")).toHaveValue("Attach chat");
});

// The chat is mocked, so files "sent" in a test never link to a real message: remove them so the account's waiting-uploads cap is not reached
test.afterEach(async ({ request }) => {
  for (const id of Object.keys(uploaded)) await request.delete(`${API}/api/attachments/${id}`, { headers: { Authorization: `Bearer ${token}` } }).catch(() => {});
});

const pick = (page, files) => page.locator("#attach-input").setInputFiles(files);
const text = (name, body) => ({ name, mimeType: "text/plain", buffer: Buffer.from(body) });
const chip = (page, name) => page.locator(".cmp__file", { hasText: name });

test("pick a file: it uploads, shows its size, and can be removed", async ({ page }) => {
  await pick(page, text("notes.txt", "Falcon launches in March."));
  await expect(chip(page, "notes.txt")).toContainText("25 B");
  await expect(chip(page, "notes.txt")).toHaveAttribute("data-status", "ready");
  await page.getByRole("button", { name: "Remove notes.txt" }).click();
  await expect(page.locator(".cmp__file")).toHaveCount(0);
});

test("sending with a file: the question and the file's id go to the server, and the file shows with the message", async ({ page }) => {
  await pick(page, text("notes.txt", "Falcon launches in March."));
  await expect(chip(page, "notes.txt")).toHaveAttribute("data-status", "ready");
  await page.locator("#message-input").fill("when does it launch?");
  await page.keyboard.press("Enter");
  await expect(page.locator(".m-turn--ai").last()).toContainText("Got it.");
  expect(sent).toHaveLength(1);
  expect(sent[0].content).toBe("when does it launch?");
  expect(sent[0].attachment_ids).toHaveLength(1);
  await expect(page.locator(".cmp__file")).toHaveCount(0); // the picked files are cleared
  await expect(page.locator(".m-turn--user .m-att--file")).toContainText("notes.txt");
});

test("a file alone is enough: the question is filled in", async ({ page }) => {
  await pick(page, text("a.txt", "hello"));
  await expect(chip(page, "a.txt")).toHaveAttribute("data-status", "ready");
  const send = page.getByRole("button", { name: "Send message" });
  await expect(send).toBeEnabled();
  await send.click();
  await expect(page.locator(".m-turn--ai").last()).toContainText("Got it.");
  expect(sent[0].content).toBe("Please look at the attached file.");
});

test("send waits while a file is still uploading", async ({ page }) => {
  let release;
  const gate = new Promise((r) => (release = r));
  await page.route("**/api/attachments", async (route) => {
    if (route.request().method() === "POST") await gate;
    await route.continue();
  });
  await pick(page, text("slow.txt", "hello"));
  await expect(chip(page, "slow.txt")).toContainText("Uploading");
  await page.locator("#message-input").fill("go");
  await expect(page.getByRole("button", { name: "Send message" })).toBeDisabled();
  release();
  await expect(chip(page, "slow.txt")).toHaveAttribute("data-status", "ready");
  await expect(page.getByRole("button", { name: "Send message" })).toBeEnabled();
});

test("a file the server cannot use shows why, and cannot be sent alone", async ({ page }) => {
  await pick(page, { name: "report.docx", mimeType: "application/zip", buffer: Buffer.concat([Buffer.from("PK\x03\x04"), Buffer.alloc(60)]) });
  const c = chip(page, "report.docx");
  await expect(c).toHaveAttribute("data-status", "error");
  await expect(c).toContainText("not supported");
  await expect(page.getByRole("button", { name: "Send message" })).toBeDisabled();
  await page.getByRole("button", { name: "Remove report.docx" }).click();
  await expect(page.locator(".cmp__file")).toHaveCount(0);
});

test("limits: three files per message, 5 MB each (checked before uploading)", async ({ page }) => {
  await pick(page, [text("1.txt", "a"), text("2.txt", "b"), text("3.txt", "c"), text("4.txt", "d")]);
  await expect(page.locator(".cmp__file")).toHaveCount(3);
  await expect(page.getByRole("alert").filter({ hasText: "At most 3 files per message" })).toBeVisible();
  await expect(page.getByRole("button", { name: "Attach files" })).toBeDisabled();
  await page.getByRole("button", { name: "Remove 1.txt" }).click();
  await expect(page.getByRole("button", { name: "Attach files" })).toBeEnabled();
  let hit = false;
  await page.route("**/api/attachments", (route) => ((hit = true), route.continue()));
  await pick(page, { name: "huge.txt", mimeType: "text/plain", buffer: Buffer.alloc(5 * 1024 * 1024 + 1, 97) });
  await expect(page.getByRole("alert").filter({ hasText: '"huge.txt" is larger than 5 MB' })).toBeVisible();
  expect(hit).toBe(false);
});

test("drop a file on the message box, and paste a picture", async ({ page }) => {
  const box = page.locator(".cmp__box");
  await box.evaluate((el) => {
    const dt = new DataTransfer();
    dt.items.add(new File(["dropped words"], "dropped.txt", { type: "text/plain" }));
    el.dispatchEvent(new DragEvent("dragover", { dataTransfer: dt, bubbles: true, cancelable: true }));
    el.dispatchEvent(new DragEvent("drop", { dataTransfer: dt, bubbles: true, cancelable: true }));
  });
  await expect(chip(page, "dropped.txt")).toHaveAttribute("data-status", "ready");
  await page.locator("#message-input").evaluate((el, b64) => {
    const bin = Uint8Array.from(atob(b64), (c) => c.charCodeAt(0));
    const dt = new DataTransfer();
    dt.items.add(new File([bin], "pasted.png", { type: "image/png" }));
    el.dispatchEvent(new ClipboardEvent("paste", { clipboardData: dt, bubbles: true, cancelable: true }));
  }, PNG.toString("base64"));
  await expect(chip(page, "pasted.png")).toHaveAttribute("data-status", "ready");
  await expect(chip(page, "pasted.png").locator("img")).toBeVisible(); // a picture gets a small preview
});

test("an image is shown with its message, fetched with the login", async ({ page }) => {
  await pick(page, { name: "dot.png", mimeType: "image/png", buffer: PNG });
  await expect(chip(page, "dot.png")).toHaveAttribute("data-status", "ready");
  await page.locator("#message-input").fill("what colour?");
  await page.keyboard.press("Enter");
  const img = page.locator(".m-turn--user .m-att--image img");
  await expect(img).toBeVisible();
  expect(await img.evaluate((el) => el.naturalWidth)).toBe(1);
});

test("Regenerate sends the same files again", async ({ page }) => {
  await pick(page, text("notes.txt", "Falcon launches in March."));
  await expect(chip(page, "notes.txt")).toHaveAttribute("data-status", "ready");
  await page.locator("#message-input").fill("when?");
  await page.keyboard.press("Enter");
  await expect(page.locator(".m-turn--ai").last()).toContainText("Got it.");
  const firstIds = sent[0].attachment_ids;
  await page.locator(".m-turn--ai").last().getByRole("button", { name: "Regenerate reply" }).click();
  await expect.poll(() => sent.length).toBe(2);
  expect(sent[1].attachment_ids).toEqual(firstIds);
  expect(sent[1].content).toBe("when?");
  await expect(page.locator(".m-turn--user .m-att--file")).toHaveCount(1);
});

test("a long file says only the first part is read", async ({ page }) => {
  await pick(page, text("long.txt", "lorem ipsum dolor sit amet ".repeat(4000)));
  await expect(chip(page, "long.txt")).toContainText("only the first part is read");
});

test("phone: the chips fit the screen", async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await pick(page, [text("a-very-long-file-name-that-keeps-going-and-going-for-a-while.txt", "x"), text("b.txt", "y")]);
  await expect(page.locator(".cmp__file")).toHaveCount(2);
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true);
  for (const f of await page.locator(".cmp__file").all()) {
    const box = await f.boundingBox();
    expect(box.x + box.width).toBeLessThanOrEqual(390);
  }
});
