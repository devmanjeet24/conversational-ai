import { expect, test } from "@playwright/test";

// Things a person does, against the real server with nothing mocked in the page (a throw-away database, a fake AI).
const API = "http://localhost:8000";
const PASSWORD = "E2e#Passw0rd";
const newEmail = () => `e2e-real-${Date.now()}-${Math.floor(Math.random() * 1e6)}@example.com`;
let token;
const auth = () => ({ Authorization: `Bearer ${token}` });

test.skip(!!process.env.E2E_REAL_AI, "these answers come from the fake AI");
test.beforeEach(({ page }) => page.setViewportSize({ width: 1280, height: 900 }));

async function signIn(context, request) {
  const reg = await request.post(`${API}/api/auth/register`, { data: { email: newEmail(), password: PASSWORD, name: "Ada" } });
  token = (await reg.json()).access_token;
  await context.addCookies([{ name: "cai_session", value: token, url: API, httpOnly: true, sameSite: "Lax" }]);
  await context.addInitScript(() => localStorage.setItem("cai_session", "1"));
}
const newChat = async (request, title) => (await (await request.post(`${API}/api/conversations`, { headers: auth(), data: { title } })).json()).id;
async function ask(page, chat, text) {
  await page.goto(`/c/${chat}`);
  await page.locator("#message-input").fill(text);
  await page.keyboard.press("Enter");
  await expect(page.locator('[aria-label^="Step 6 of 6"]')).toHaveAttribute("aria-label", /done|did not finish/);
}
const lastAnswer = (page) => page.locator(".m-turn--ai").last();
const submit = (page) => page.locator("form.login__form button[type=submit]");

async function signUpOnScreen(page, email) {
  await page.goto("/");
  await page.getByRole("tab", { name: "Sign up" }).click();
  await page.getByLabel("Name").fill("Ada");
  await page.getByLabel("Email").fill(email);
  await page.getByLabel("Password", { exact: true }).fill(PASSWORD);
  await submit(page).click();
  await expect(page.locator(".sb-user")).toBeVisible();
}
async function logOut(page) {
  await page.locator(".sb-user").click();
  await page.getByRole("menuitem", { name: "Log out" }).click();
  await expect(page.getByRole("tab", { name: "Log in" })).toBeVisible();
}
async function logIn(page, email, password) {
  await page.getByLabel("Email").fill(email);
  await page.getByLabel("Password", { exact: true }).fill(password);
  await submit(page).click();
}

test("sign up, log out, a wrong password says so, the right one opens the app", async ({ page }) => {
  const email = newEmail();
  await signUpOnScreen(page, email);
  await logOut(page);
  await logIn(page, email, "Wrong#Pass1");
  await expect(page.getByText(/incorrect/i)).toBeVisible();
  await logIn(page, email, PASSWORD);
  await expect(page.locator(".sb-user")).toBeVisible();
});

test("signing up twice with one email says the account exists", async ({ page }) => {
  const email = newEmail();
  await signUpOnScreen(page, email);
  await logOut(page);
  await page.getByRole("tab", { name: "Sign up" }).click();
  await logIn(page, email, PASSWORD);
  await expect(page.getByText(/already exists/i)).toBeVisible();
});

test("five wrong passwords lock the login for a while, even for the right password", async ({ page, request }) => {
  const email = newEmail();
  await request.post(`${API}/api/auth/register`, { data: { email, password: PASSWORD, name: "Ada" } });
  for (let i = 0; i < 5; i++) expect((await request.post(`${API}/api/auth/login`, { data: { email, password: "Wrong#Pass1" } })).status()).toBe(401);
  await page.goto("/");
  await logIn(page, email, PASSWORD);
  await expect(page.getByText(/Too many attempts\. Try again in \d+ minute/)).toBeVisible();
});

test("archive a chat, find it under Archived, and bring it back", async ({ page, context, request }) => {
  await signIn(context, request);
  await ask(page, await newChat(request, "River notes"), "Tell me about rivers");
  const row = page.locator(".sb-row", { hasText: "River notes" });
  const menu = async (item) => {
    await row.hover();
    await page.getByRole("button", { name: /More actions for River notes/ }).click();
    await page.getByRole("menuitem", { name: item, exact: true }).click();
  };
  // a row that leaves is folded away (hidden) at once and dropped when its Undo toast has gone
  await menu("Archive");
  await expect(row).toBeHidden();
  await page.getByRole("radio", { name: "Archived" }).click();
  await expect(row).toBeVisible();
  await menu("Unarchive");
  await expect(row).toBeHidden();
  await page.getByRole("radio", { name: "Chats" }).click();
  await expect(row).toBeVisible();
});

test("a fact told in one chat is known in a new one, and is gone once it is forgotten", async ({ page, context, request }) => {
  await signIn(context, request);
  await ask(page, await newChat(request, "One"), "My dog is Bruno");
  await ask(page, await newChat(request, "Two"), "What is my dog called?");
  await expect(lastAnswer(page)).toContainText("Your dog is Bruno.");
  await page.reload();
  await expect(lastAnswer(page)).toContainText("Your dog is Bruno."); // the messages survive a reload
  expect((await request.delete(`${API}/api/me/memory?confirm=DELETE`, { headers: auth() })).ok()).toBe(true);
  await ask(page, await newChat(request, "Three"), "What is my dog called?");
  await expect(lastAnswer(page)).toContainText("I do not know your dog's name.");
});

test("the same file twice in the knowledge base is refused and named", async ({ page, context, request }) => {
  await signIn(context, request);
  await page.goto("/");
  await page.getByRole("button", { name: "Knowledge base" }).click();
  const dialog = page.getByRole("dialog", { name: "Knowledge base" });
  const upload = (name) => dialog.locator('input[type="file"]').setInputFiles({ name, mimeType: "text/plain", buffer: Buffer.from("Skills: Python and Docker") });
  await upload("resume.txt");
  await expect(dialog.getByRole("listitem").filter({ hasText: "resume.txt" }).getByRole("status")).toHaveText("Ready");
  await upload("copy.txt");
  await expect(dialog.getByRole("alert")).toContainText('You already have this file as "resume.txt".');
  await expect(dialog.getByRole("list", { name: "Your documents" }).getByRole("listitem")).toHaveCount(1);
});

test("a question about an attached file is answered from the file", async ({ page, context, request }) => {
  await signIn(context, request);
  await page.goto(`/c/${await newChat(request, "File")}`);
  await page.locator("#attach-input").setInputFiles({ name: "note.txt", mimeType: "text/plain", buffer: Buffer.from("The code word is papaya and nothing else.") });
  await expect(page.getByRole("button", { name: "Remove note.txt" })).toBeVisible();
  await page.locator("#message-input").fill("What does the file say?");
  await page.keyboard.press("Enter");
  await expect(lastAnswer(page)).toContainText("The code word is papaya.");
  await expect(page.getByLabel("Attached files")).toContainText("note.txt");
});

test("deleting the account on the screen really ends it: the login no longer works", async ({ page }) => {
  const email = newEmail();
  await signUpOnScreen(page, email);
  await page.goto("/settings");
  await page.getByRole("button", { name: "Data and privacy" }).or(page.getByRole("tab", { name: "Data and privacy" })).first().click();
  await page.locator("#sp-del-account").fill("DELETE MY ACCOUNT");
  await page.getByRole("button", { name: "Delete account" }).click();
  await expect(page.getByRole("tab", { name: "Log in" })).toBeVisible();
  await logIn(page, email, PASSWORD);
  await expect(page.getByText(/incorrect/i)).toBeVisible();
});
