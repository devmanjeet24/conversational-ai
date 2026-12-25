import { expect, test } from "@playwright/test";

// The six steps in the real app: real server and database, nothing mocked in the page. Only the AI is fake (backend/tests/e2e_server.py);
// a "[fail ...]" word in the message breaks one step there. What each step leaves on the server: backend/tests/test_six_steps.py.
const API = "http://localhost:8000";
let token;
const auth = () => ({ Authorization: `Bearer ${token}` });
const DOC = "What is the Falcon project budget? The budget is 84000.";

test.skip(!!process.env.E2E_REAL_AI, "these answers come from the fake AI");

test.beforeEach(async ({ page, context, request }) => {
  await page.setViewportSize({ width: 1280, height: 900 });
  const reg = await request.post(`${API}/api/auth/register`, { data: { email: `e2e-six-${Date.now()}-${Math.floor(Math.random() * 1e6)}@example.com`, password: "E2e#Passw0rd", name: "Ada" } });
  token = (await reg.json()).access_token;
  await context.addCookies([{ name: "cai_session", value: token, url: API, httpOnly: true, sameSite: "Lax" }]);
  await context.addInitScript(() => localStorage.setItem("cai_session", "1"));
});

const newChat = async (request, title) => (await (await request.post(`${API}/api/conversations`, { headers: auth(), data: { title } })).json()).id;
const saved = async (request, id) => (await request.get(`${API}/api/conversations/${id}/messages`, { headers: auth() })).json();
const step = (page, n) => page.locator(`[aria-label^="Step ${n} of 6"]`);
const alert = (page) => page.getByRole("alert").filter({ hasText: "The reply did not arrive" });

async function addDocument(request) {
  const r = await request.post(`${API}/api/documents`, { headers: auth(), multipart: { file: { name: "budget.txt", mimeType: "text/plain", buffer: Buffer.from(DOC) } } });
  expect(r.status()).toBe(202);
  await expect.poll(async () => (await (await request.get(`${API}/api/documents`, { headers: auth() })).json()).documents[0].status).toBe("ready");
}

async function ask(page, chat, text) {
  await page.goto(`/c/${chat}`);
  await page.locator("#message-input").fill(text);
  await page.keyboard.press("Enter");
}

test("one real chat turn: all six steps do their work, in order, and the page says what each one did", async ({ page, request }) => {
  await addDocument(request);
  await ask(page, await newChat(request, "First"), "My dog is Bruno");
  await expect(step(page, 6)).toHaveAttribute("aria-label", /Remember: done/);

  const chat = await newChat(request, "Second");
  const answered = page.waitForResponse((r) => r.request().method() === "POST" && r.url().endsWith(`/${chat}/messages`));
  await ask(page, chat, "What is my dog's name, and what is 12.5% of 84000 for the Falcon project budget? My cat is Mia.");
  await expect(step(page, 6)).toHaveAttribute("aria-label", /done|did not finish/);

  await test.step("1 Message: received and saved", async () => {
    await expect(step(page, 1)).toHaveAttribute("aria-label", /Message: done\. \d+ tokens received/);
    expect((await saved(request, chat))[0]).toMatchObject({ role: "user", content: expect.stringContaining("Falcon") });
  });
  await test.step("2 Context: the fact from the other chat is in the answer", async () => {
    await expect(step(page, 2)).toHaveAttribute("aria-label", /Context: done\. Hybrid memory/);
    await expect(page.locator(".m-turn--ai").last()).toContainText("Your dog is Bruno.");
  });
  await test.step("3 Lookup: found the document, and the answer lists it", async () => {
    await expect(step(page, 3)).toHaveAttribute("aria-label", /Lookup: done\. Found 1 chunk from budget\.txt/);
    await expect(page.getByLabel("Sources for this reply")).toContainText("Sources (1)");
  });
  await test.step("4 Reason: the calculator really ran", async () => {
    await expect(step(page, 4)).toHaveAttribute("aria-label", /Reason: done\. .*Used: calculator/);
    await expect(page.locator(".m-turn--ai").last()).toContainText("= 10500");
    await expect(page.getByLabel("Tools used for this reply")).toContainText("calculator");
  });
  await test.step("5 Stream: the answer came in pieces, and the same text is saved", async () => {
    await expect(step(page, 5)).toHaveAttribute("aria-label", /Stream: done\. \d+ words streamed/);
    expect((await saved(request, chat))[1].content).toContain("Your dog is Bruno.");
  });
  await test.step("6 Remember: the new fact is in About you", async () => {
    await expect(step(page, 6)).toHaveAttribute("aria-label", /Remember: done\. .*1 fact about you saved/i);
    const facts = await (await request.get(`${API}/api/me/memory`, { headers: auth() })).text();
    expect(facts).toContain("Mia");
  });
  await test.step("the order on the wire", async () => {
    const events = (await (await answered).text()).split("\n\n").filter((l) => l.startsWith("data:")).map((l) => JSON.parse(l.slice(5)));
    expect(events.filter((e) => e.type === "stage").map((e) => e.name)).toEqual(["message", "context", "lookup", "reason", "stream", "remember"]);
    expect(events.filter((e) => e.type === "token").length).toBeGreaterThan(1);
    expect(events.at(-1).type).toBe("done");
  });
});

// A step that ends the turn: honest text, the question stays with Retry, nothing is saved.
for (const [name, word, text] of [
  ["1 Message", "[fail message]", "The assistant could not answer right now."],
  ["2 Context", "[fail context]", "Could not prepare the answer (Context step)."],
  ["4 Reason (the model)", "[fail model]", "The assistant could not answer right now."],
  ["5 Stream (cut in the middle)", "[fail midway]", "The assistant could not answer right now."],
]) {
  test(`${name} fails: the page says so, keeps the text with Retry, and nothing is saved`, async ({ page, request }) => {
    const chat = await newChat(request, "Failing");
    await ask(page, chat, `Tell me about rivers ${word}`);
    await expect(alert(page)).toContainText(text);
    await expect(alert(page).getByRole("button", { name: "Retry" })).toBeVisible();
    await expect(page.locator(".m-turn--user").filter({ hasText: "Tell me about rivers" })).toHaveCount(1);
    await expect(page.locator(".m-turn--ai")).toHaveCount(0);
    expect(await saved(request, chat)).toEqual([]);
  });
}

test("3 Lookup fails: the step is red and says so, and the answer still comes", async ({ page, request }) => {
  await addDocument(request);
  const chat = await newChat(request, "Lookup");
  await ask(page, chat, "Tell me about the Falcon project [fail lookup]");
  await expect(step(page, 3)).toHaveAttribute("aria-label", /Lookup: did not finish\. Document search failed: The embedding service is busy/);
  await expect(page.locator(".m-turn--ai").last()).toContainText("You asked:");
  await expect(alert(page)).toHaveCount(0);
});

test("4 Reason with a failed tool: the step is red and names the tool, and the answer still comes", async ({ page, request }) => {
  await ask(page, await newChat(request, "Tool"), "Please divide this [fail tool]");
  await expect(step(page, 4)).toHaveAttribute("aria-label", /Reason: did not finish\. .*calculator \(failed\)/);
  await expect(page.locator(".m-turn--ai").last()).toContainText("The tool said:");
});

test("6 Remember fails: the step is red and says so, and the answer is kept after a reload", async ({ page, request }) => {
  await ask(page, await newChat(request, "Remember"), "My cat is Mia [fail remember]");
  await expect(step(page, 6)).toHaveAttribute("aria-label", /Remember: did not finish\. Memory could not be updated this time/);
  await page.reload();
  await expect(page.locator(".m-turn--ai").last()).toContainText("You asked:");
});
