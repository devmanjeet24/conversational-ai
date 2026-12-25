# Manual testing guide

How to test the app by hand in the browser, and what you should see. Text in **bold** is a button or label on the screen. Text in `code` is something you type, run, or a message the app shows.

## 0. Before you start

**Which database?** A normal start uses the database in `backend/.env` (your real one). Everything you create while testing is saved there, so use a test account.

**Practice mode (optional):** to keep your real database clean, start the backend with a throw-away file instead. The AI keys still come from `backend/.env`.

```bash
DATABASE_URL="sqlite:////tmp/cai-manual.db" REQUIRE_EMAIL_VERIFICATION=false .venv/bin/python -m uvicorn backend.app.main:app --port 8000
```

## 1. Start the app

Terminal 1, from the project root:

```bash
REQUIRE_EMAIL_VERIFICATION=false .venv/bin/python -m uvicorn backend.app.main:app --port 8000
```

Wait for `Application startup complete.` Then check http://localhost:8000/health. You should see `"status":"online"` and `"database":"healthy"`.

Terminal 2:

```bash
cd frontend && npm run dev
```

Open http://localhost:5173. *(`localhost` hi kholo, `127.0.0.1` nahi, warna login cookie nahi chalegi.)*

If the backend says `Run: alembic -c backend/alembic.ini upgrade head`, the database is behind the code. Take a backup, then run that command.

## 2. Account: register, login, logout

| Do this | You should see |
|---|---|
| Click **Sign up**, fill **Name**, **Email** (for example `test1@example.com`) and a password of 8+ characters, click **Create account** | The home screen |
| Open the account menu at the bottom of the sidebar, click **Log out** | The login page |
| **Log in** with a wrong password | `Incorrect email or password.` |
| Try the wrong password 6 times | `Too many attempts. Try again in ... minute(s).` *(Backend restart karne se lock khul jata hai.)* |
| Log in with the right password, then reload the page | You stay logged in |

### Password reset and email verification

Locally no email is sent: the link is printed in Terminal 1. Restart the backend like this:

```bash
EMAIL_BACKEND=console DEBUG=True REQUIRE_EMAIL_VERIFICATION=true .venv/bin/python -m uvicorn backend.app.main:app --port 8000
```

| Do this | You should see |
|---|---|
| Register a new account | `Confirm your email.` and a link in Terminal 1 |
| Click **I have confirmed it** before opening the link | It tells you the email is not confirmed yet |
| Open the link from Terminal 1 | `Email confirmed.` and the app opens |
| Log out, click **Forgot password?**, enter the email, click **Send reset link** | `Check your email.` and a link in Terminal 1 |
| Open the link, type the new password twice, click **Change password** | `Password updated.` |
| Open the same link again and try to change the password | `This reset link is invalid or has expired. Please ask for a new one.` |

Restart the backend the normal way (section 1) before you continue.

**Google sign-in** works only if `GOOGLE_CLIENT_ID` (backend) and `VITE_GOOGLE_CLIENT_ID` (frontend) are set. Otherwise the **Continue with Google** button is disabled.

## 3. The 6 steps of one answer

Above each new reply you see **Message, Context, Lookup, Reason, Stream, Remember**. Click a finished step to read what it did. If you do not see them, turn on **Settings** > **Appearance** > **Show how I answer**. *(Steps sirf sabse naye reply ke upar dikhte hain; reload ke baad nahi.)*

Start a **New chat** with memory **Hybrid**.

| Step | Type this | Click the step and expect |
|---|---|---|
| MESSAGE | `Explain what an API is in two lines.` | `... tokens received` |
| CONTEXT | (same reply) | `Hybrid memory: ... recent message(s) read, ...` |
| LOOKUP | (same reply, no documents yet) | `No documents uploaded, so nothing to search` |
| REASON | `What is 12.5% of 84000?` | Answer 10,500. Step says `Used: calculator`. Under the reply: **Tools** calculator |
| REASON | `What day is it today?` | Today's date. Step says `Used: get_current_datetime`. **Tools** date and time |
| STREAM | `Write a short paragraph about the monsoon.` | Text appears piece by piece, then `... words streamed` |
| REMEMBER | the two-chat test below | `... about you saved` |

**When something fails:** the page never stays silent. `The reply did not arrive` appears with the reason, your text stays, and **Retry** sends it again. If the reason names a step, for example `Could not prepare the answer (Context step). Please try again.`, that step failed before the AI was asked, and nothing was saved. `Your answer could not be saved.` means the AI answered but the database did not keep it. *(Asli app mein Context ko haath se fail karna mushkil hai. Dekhna ho to section 10 ka nakli server.)*

The model decides whether to use a tool. If it answers without one, add `Use the calculator.` to the message.

### LOOKUP with your resume

1. In the sidebar open **Knowledge base**, click **Choose files**, pick your resume (a PDF with selectable text).
2. Wait for **Reading…** to become **Ready**.
3. In a new chat type: `What work experience is listed in my resume?`
4. Expect: Lookup says `Found ... chunks from <your file>`, the answer comes from your resume, and **Sources** appears under it. Click **Sources** to read the pieces used.
5. Type: `What is the boiling point of water?` Expect `No relevant document found` and no **Sources**. *(Threshold ki wajah se kabhi kabhi koi tukda phir bhi aa sakta hai.)*

### REMEMBER with two chats

1. Chat 1: `My dog's name is Bruno.` Wait until the Remember step finishes. It should mention a fact about you.
2. Open the memory panel (**Show memory**, top right) > **About you**. The dog's name is listed.
3. **New chat**: `What is my dog's name?` Expect "Bruno".
4. In **About you**, forget that fact, start another new chat and ask again. The AI should not know it.

If you already told this account about Bruno, Remember may say `This turn is saved. Nothing new to remember`. Use another name or a new account.

## 4. Knowledge base: duplicate, retry, delete

**Duplicate:** upload the same resume again. Expect `You already have this file as "..."` and no second row.

**Retry** (needs a failed document, so break indexing on purpose):

1. Stop the backend. Start it with a model name that does not exist:
   ```bash
   EMBED_MODEL=no-such-model REQUIRE_EMAIL_VERIFICATION=false .venv/bin/python -m uvicorn backend.app.main:app --port 8000
   ```
2. Upload a **new** small `.txt` file. It becomes **Failed** with a reason and a **Retry** button.
3. Stop the backend, start it the normal way, click **Retry**. It becomes **Ready** without uploading again.

**Delete:** click the delete icon on a row, **Cancel** keeps the file, **Delete** removes it.

## 5. Memory types

Pick the type from the chip in the message box, or from the top bar. A change applies from your next message. Open the memory panel to look.

For each type start a new chat and send these three:

1. `My manager Alice leads Project Falcon at Acme.`
2. `We use React and PostgreSQL. The deadline is 30 March.`
3. `Who leads Project Falcon?` (expect Alice)

| Type | What to check in the panel |
|---|---|
| **Buffer** | **Buffer** tab lists your recent messages word for word |
| **Summary** | **Summary** tab has a short recap once the chat has 5 or more messages (your third message is enough) |
| **Entity** | **Entities** tab lists Alice, Project Falcon, Acme and others |
| **Knowledge graph** | **Graph** tab shows connected dots; **List** shows the same as lines of text |
| **Hybrid** | **Summary**, **Entities** and **Graph** all fill up |

Under a reply, **Remembered** chips show what was saved; the small x on a chip takes it back.

## 6. Personas

Change the persona in the top bar. Ask `How do I learn something new?` with **Code Helper** and then **Study Buddy**: the style should differ. Built-in personas: General Assistant, Code Helper, Creative Writer, Business Analyst, Study Buddy.

### Your own persona

Open **Settings** > **Personas**.

| Do this | You should see |
|---|---|
| Look at the built-in personas | No delete button on them |
| Click **New persona**, then **Create persona** with an empty form | `Give the persona a name.` and `Write how this persona should answer.` |
| Name `Pirate`, Instructions `Answer every question like a pirate.`, click **Create persona** | `Persona created`, and it is in the list |
| Start a chat, pick **Pirate** in the top bar, ask `What is an API?` | A pirate's answer |
| Back in **Personas**, click the delete icon of Pirate, then **Delete** | `This persona is used by 1 chat.` and it stays. Archived and empty chats count too |
| Switch that chat to another persona, delete again | `Persona deleted` |
| Make a persona the default (**Memory defaults** > **Default persona**), then delete it | The default is General Assistant again |

A persona cannot be edited: delete it and create a new one.

## 7. Chats

| Feature | Do this | You should see |
|---|---|---|
| New chat | Press **New chat** twice on an empty chat | Only one empty chat |
| Rename | `...` next to the chat > **Rename**, type, Enter | New title |
| Pin | `...` > **Pin** | It moves to the pinned group |
| Archive | `...` > **Archive** | It leaves the list. Under **Archived** you can **Unarchive** it |
| Delete | `...` > **Delete** | `Chat deleted` with **Undo** for a few seconds |
| Search | `Cmd+K` (or `Ctrl+K`), type `Falcon` | Matching chats and messages; clicking opens that place |
| Share | **Share** > **Create link**, open the link in a private window | The chat, read only, without login |
| Stop sharing | **Stop sharing**, reload the private window | `This link does not work.` |
| Export | **Export** > **Markdown**, **JSON** or **Plain text** | A downloaded file |
| Memory export | **Export** > **Memory (JSON)**, **Entities (CSV)**, **Facts (CSV)** | A file, or `Nothing to export yet` |
| Edit | Edit icon on your message, change it, **Save and send** | Later messages are replaced |
| Regenerate | Regenerate icon on the last reply | A new reply; your question is not repeated |
| Reload | Reload the page inside a chat | The same chat with all messages |

## 8. Attachments

In a chat click **Attach files** and pick a `.txt` or PDF, then ask `What does this file say?` The answer uses the file. A `.docx` is refused with `This file type is not supported...`. Limits: 3 files per message, 5 MB each.

## 9. Usage and the daily limit

1. Stop the backend and start it with a small limit:
   ```bash
   DAILY_MESSAGE_LIMIT=2 REQUIRE_EMAIL_VERIFICATION=false .venv/bin/python -m uvicorn backend.app.main:app --port 8000
   ```
2. Register a **new** account (old messages count too). Send 3 messages.
3. The third is refused: `You have used all 2 messages allowed in 24 hours. The next one is free in ...`
4. **Settings** > **Usage** shows `Messages in the last 24 hours`, tokens and estimated cost.
5. Restart the backend the normal way.

**Delete account** (last test, with a test account): **Settings** > **Data and privacy** > **Delete account**, type `DELETE MY ACCOUNT`. You are signed out and cannot log in again.

## 10. Automated tests

Run from the project root:

```bash
scripts/test.sh unit          # small pieces, a few seconds
scripts/test.sh integration   # the whole backend API, about 2 to 3 minutes
scripts/test.sh e2e           # a real browser
scripts/test.sh all           # all three, stops at the first failure
```

- **Pass** means `0 failed` and exit code 0 (`echo $?`). One skipped backend test per stage is normal.
- `unit` and `integration` use temporary databases and a fake AI. They can run while the app is running.
- `e2e` needs ports **8000 and 4173 free**, so stop your backend first. It starts its own backend on a temporary database with a fake AI, so it costs nothing. One test is skipped: it needs the real AI (`E2E_REAL_AI=1`).

**See failures on purpose:** stop your backend and start the fake-AI one:

```bash
DATABASE_URL="sqlite:////tmp/cai-fake.db" DEBUG=True REQUIRE_EMAIL_VERIFICATION=false .venv/bin/python -m backend.tests.e2e_server
```

Then send `Hello [fail context]`. Other words: `[fail lookup]`, `[fail model]`, `[fail midway]`, `[fail tool]`, `[fail remember]`.

## 11. Troubleshooting

| Problem | What to do |
|---|---|
| `address already in use` or "Port 8000 is in use" | `lsof -nP -iTCP:8000 -sTCP:LISTEN` shows who has it. Stop that program (`kill <PID>`) only if it is yours |
| Neon is down or slow to wake | With `DEBUG=True` the backend **silently** uses a local file, `conversational_ai.db`, and your chats seem to be gone. Look for `falling back to a local SQLite database` in Terminal 1. Wait, then restart. Delete that file if you do not want it |
| `The AI could not answer: ...` | Look at Terminal 1. Often the Gemini quota is used up or the key is wrong. Wait and press **Retry** |
| `The embedding service is rate-limited right now.` | Wait a minute, then **Retry** on the document |
| A change in the code has no effect | The backend does not reload by itself. Stop it (Ctrl+C) and start it again |
| `Run: alembic -c backend/alembic.ini upgrade head` | Back up, run that command, start again |
| Login does not stick | Use `http://localhost:5173`, and check `CORS_ORIGINS` in `backend/.env` contains it |
| Browser tests: `Executable doesn't exist` | `cd frontend && npx playwright install chromium` |
