# Backend Guide

This document explains how the backend in `backend/app/` works: how the app starts, how data is stored, how routers are organised, how a chat message travels through the system, and how the "agents" (the LLM-powered parts) work.

It describes the code as it is today. Where something is a known limitation, it is marked **Note**.

---

## 1. Big picture

- **Framework:** FastAPI (Python), served by uvicorn.
- **Database:** PostgreSQL (Neon) through SQLAlchemy. A local SQLite file is used only as a development fallback (see 3.1).
- **Two LLMs, two jobs:**
  - **Gemini** (`GEMINI_MODEL`, default `gemini-2.5-flash`) writes the chat replies and streams them.
  - **Groq** (`GROQ_MODEL`, default `openai/gpt-oss-20b`) does the quiet work: intent classification, summaries, and entity / fact extraction. If there is no Groq key, Gemini is used for this work too.
- **Memory:** five strategies (buffer, summary, entity, knowledge graph, hybrid) decide what the model "remembers" about a chat.
- **Streaming:** replies reach the browser as Server-Sent Events (SSE).
- **Auth:** email + password, or Google sign-in. The login is a JWT, sent as an httpOnly cookie (website) or a `Bearer` header (API clients).

```
Browser (React)
   |  HTTPS, cookie "cai_session" 
FastAPI app (main.py)
   |-- routers/   one file per area (auth, conversations, messages, memory, ...)
   |-- core/      config, database, security, rate limits, usage, attachments, mailer, token budget
   |-- chains/    the "pipeline" that prepares and runs one chat turn
   |-- memory/    the five memory strategies + rewind + "learned" list
   |-- llm/       the only place that talks to Gemini and Groq
   |-- models/    SQLAlchemy tables (db_models.py) and API shapes (schemas.py)
   v
PostgreSQL            Gemini API          Groq API
```

---

## 2. Folder map

| Path | What it holds |
|---|---|
| `main.py` | Creates the app, CORS, registers routers, `/` and `/health`, startup (create tables, seed personas) |
| `core/config.py` | `Settings`: every setting, read from environment variables / `backend/.env` |
| `core/database.py` | Engine, `SessionLocal`, `get_db`, `init_db`, the startup column-adder |
| `core/security.py` | Password hashing, JWT, cookie, `get_current_user`, `get_verified_user`, `require_conversation_access` |
| `core/rate_limit.py` | In-memory failure limiters (login, register, reset, verify, share links) |
| `core/usage.py` | Per-call usage rows, cost data, the daily message limit |
| `core/context_manager.py` | Token counting (tiktoken) and "smart middle truncation" |
| `core/attachments.py` | Reads uploaded files (type from bytes, PDF text, plain text, images) |
| `core/mailer.py` | Sends verification / reset emails (console, Resend, SMTP, or in-memory for tests) |
| `routers/` | HTTP endpoints, one module per area |
| `chains/router.py` | Intent directives and system-prompt assembly |
| `chains/sequential.py` | The chat pipeline: prepare context, route intent, format messages, start the stream, save the turn |
| `memory/` | `base`, `buffer`, `summary`, `entity`, `knowledge_graph`, `hybrid`, `manager`, `rewind`, `learned` |
| `llm/client.py` | `LLMClient`: streaming chat, extraction, summarising, intent classification |
| `data/personas.json` | The built-in personas |
| `models/db_models.py` | Database tables |
| `models/schemas.py` | Pydantic request / response models |
| `../tests/` | Pytest suite (auth, streaming, memory, search, share, usage, attachments, ...) |

---

## 3. How data is stored

### 3.1 Connection and startup (`core/database.py`)

1. `get_engine()` reads `DATABASE_URL`.
2. A `sqlite...` URL is used as given (the tests do this).
3. A `postgresql://` URL is rewritten to the `psycopg2` driver, created with `pool_pre_ping=True` and a 3 second connect timeout, and tested once.
4. If Postgres is unreachable: with `DEBUG=true` the app falls back to `./conversational_ai.db` (SQLite); with `DEBUG=false` it raises an error and refuses to start, so production never silently uses a throw-away file.
5. `SessionLocal` is the session factory. The `get_db()` dependency gives each request one session and closes it afterwards.
6. On startup `init_db()` runs `Base.metadata.create_all()` and then `_add_missing_columns()`.

**Schema changes:** there is no migration tool. `create_all` never alters an existing table, so columns added after the first release are listed in `_ADDED_COLUMNS` and added with `ALTER TABLE` at startup if missing. **Note:** this works for adding columns only, not for renaming, dropping or changing types.

All primary keys are UUID strings (`generate_uuid`) except `entities`, `entity_history` and `kg_triples`, which use integer ids. Timestamps are UTC.

### 3.2 Tables (`models/db_models.py`)

**Accounts**

| Table | Purpose | Key columns |
|---|---|---|
| `users` | An account | `email` (unique), `password_hash` (null for Google-only), `google_sub`, `avatar_url` / `avatar_data`, `token_version`, `email_verified_at` |
| `auth_tokens` | One-time tokens for password reset and email verification | `user_id`, `token_hash` (unique; only the hash is stored), `kind`, expiry |
| `usage_events` | One row per AI call and per answered message | `user_id`, `conversation_id`, `kind` (chat / extract / about_user / summary / intent / message), `provider`, `model`, `input_tokens`, `output_tokens`, `estimated`. Indexed on `(user_id, created_at)` |

**Chat**

| Table | Purpose | Key columns |
|---|---|---|
| `conversations` | One chat | `user_id`, `persona_id`, `title`, `memory_type`, `pre_switch_summary`, pinned / archived flags, `share_token` (unique), `shared_at`, `updated_at` |
| `messages` | One user or assistant message | `conversation_id`, `role`, `content`, `token_count`, `has_entity_definition`, `feedback` (up / down), `created_at` |
| `attachments` | A file or image sent with a message | `user_id`, `message_id` (null until the message is sent), `filename`, `kind` (text / image), `mime`, `extracted_text`, `data` (bytes) |
| `personas` | Built-in and user-made personas | `name`, `system_prompt`, `temperature`, `default_memory`, `owner_id` (null = built-in) |

**Memory**

| Table | Purpose | Key columns |
|---|---|---|
| `conversation_summaries` | The running summary (one row per chat) | `conversation_id` (unique), `summary_text`, `last_summarized_message_id` |
| `entities` | People, projects, tools, dates... with a description | `conversation_id`, `user_id`, `name`, `entity_type`, `description`, `message_count`, `is_global`, `last_updated` |
| `entity_history` | Every version of an entity's description | `entity_id`, `version`, `description_snapshot`, `source_message_id` |
| `kg_triples` | Knowledge-graph facts (subject, predicate, object) | `conversation_id`, `subject`, `predicate`, `object`, `source_message_id` |
| `user_facts` | **"About you"**: stable facts about the person, read in every chat of theirs (see 9.5) | `user_id`, `key`, `value`, `text`, `status` (`active` / `earlier`), `replaced_by`, `source_message_id`. Indexed on `(user_id, status)` |

### 3.3 Relationships and deletion

- Almost every foreign key uses `ON DELETE CASCADE`: deleting a user removes their chats, messages, attachments, usage rows and memory; deleting a chat removes its messages, summary, entities and triples.
- `source_message_id` on `entity_history` and `kg_triples` uses `ON DELETE SET NULL`.
- Every memory row remembers **which user message it came from**. This is what makes the "Remembered: ..." list, "forget this one", and **rewind** possible (see section 7).
- A user's data is separated by `user_id` / ownership checks (section 5.2). Global entities (`is_global`) are scoped to their owner, not shared between users.

### 3.4 Schemas (`models/schemas.py`)

Pydantic models define and validate every request body and response. Routers declare `response_model=...` so only the listed fields leave the server (for example, `password_hash` is never returned).

---

## 4. Configuration (`core/config.py`)

`Settings` reads environment variables, loaded from `backend/.env`. Groups:

- **Server / DB:** `HOST`, `PORT`, `DEBUG`, `DATABASE_URL`.
- **LLMs:** `GEMINI_API_KEY`, `GEMINI_MODEL`, `GROQ_API_KEY`, `GROQ_MODEL`, price-per-million-token values used for the cost estimate.
- **Auth:** `JWT_SECRET_KEY`, `JWT_EXPIRE_MINUTES` (default 7 days), `GOOGLE_CLIENT_ID`, `COOKIE_SAMESITE`, `COOKIE_SECURE`.
- **Email:** `EMAIL_BACKEND` (`console` / `resend` / `smtp` / `memory`), `EMAIL_FROM`, SMTP and Resend settings, `FRONTEND_URL` (used inside email links), token lifetimes.
- **Verification:** `REQUIRE_EMAIL_VERIFICATION` = `auto` (required only when a real email backend is set), `true` or `false`.
- **Limits:** `DAILY_MESSAGE_LIMIT` (200 per 24 hours per user), register / forgot / resend rate limits (off while `DEBUG`), attachment size (5 MB), files per message (3), `ATTACHMENT_MAX_TOKENS` (8,000 the AI reads), `ATTACHMENT_MEMORY_TOKENS` (1,200 the memory may learn from).
- **CORS:** `CORS_ORIGINS` (comma-separated). `*` disables credentials.
- **Token budget:** `TOTAL_TOKEN_BUDGET` 4,000 = system 500 + memory 1,000 + recent messages 1,500 + generation 1,000.
- **Other:** `INTENT_TIMEOUT_SECONDS` (2), `DEFAULT_SUMMARY_INTERVAL` (5).

If `JWT_SECRET_KEY` is empty, a random per-process key is used and all logins reset on restart (a warning is logged).

---

## 5. How routers are managed

### 5.1 Registration (`main.py` and `routers/__init__.py`)

Each module in `routers/` exposes one `router = APIRouter(prefix=..., tags=[...])`. `routers/__init__.py` re-exports them (`auth_router`, `conversations_router`, ...), and `main.py` includes them:

```python
app.include_router(auth_router)      # public: sign-up, login, reset, Google
app.include_router(shared_router)    # public on purpose: a share link lets anyone read that one chat

_verified = [Depends(get_verified_user)]   # login + (where required) verified email
app.include_router(conversations_router, dependencies=_verified)
app.include_router(messages_router,      dependencies=_verified)
app.include_router(memory_router,        dependencies=_verified)
app.include_router(personas_router,      dependencies=_verified)
app.include_router(search_router,        dependencies=_verified)
app.include_router(usage_router,         dependencies=_verified)
app.include_router(attachments_router,   dependencies=_verified)
```

The rule: **everything except auth and shared links needs a logged-in user, and a verified email where the server asks for one.** This is attached once at registration, so individual routes cannot forget it.

### 5.2 Per-chat ownership

Routes under `/api/conversations/{conversation_id}/...` (messages and memory routers, and most conversation routes) add the dependency `require_conversation_access`. It loads the conversation with `id == conversation_id AND user_id == current user`. If not found it returns **404** (not 403), so another user's chat ids are never revealed.

### 5.3 Endpoint reference

**Auth** (`/api/auth`)
`POST /register`, `POST /login`, `POST /google`, `POST /session`, `POST /logout`, `POST /forgot-password`, `POST /reset-password`, `POST /verify-email`, `POST /resend-verification`, `GET /me`, `PATCH /me`, `PUT|DELETE /me/avatar`, `DELETE /me` (delete account).

**Conversations** (`/api/conversations`)
`GET ""` (list), `POST ""` (create; reuses an open empty chat), `GET|PATCH|DELETE /{id}`, `POST /{id}/pin`, `POST /{id}/archive`, `GET|POST|DELETE /{id}/share`, `GET /{id}/export`. A `PATCH` that changes the memory type calls `memory_manager.switch_memory_type`.

**Messages** (`/api/conversations/{id}/messages`)
`POST` (send, returns an SSE stream), `GET` (list), `DELETE` (clear all), `DELETE /from/{message_id}` (rewind), `PUT /{message_id}/feedback` (thumbs up/down on a reply).

**Memory** (`/api/conversations/{id}/memory`)
`GET /export`, `GET|POST /entities`, `DELETE /entities/{id}`, `GET /learned`, `DELETE /learned/entity/{history_id}`, `GET|POST /graph`, `DELETE /graph/{triple_id}`, `GET /summary`, `POST /summary/regenerate`, `GET /buffer`, `GET /tokens`.

**About you** (`/api/me/memory`): `GET ""` (all of the signed-in person's facts, active and earlier), `DELETE /{id}` (forget one), `DELETE ""?confirm=DELETE` (forget all). Not tied to a chat.

**Personas** (`/api/personas`): `GET ""`, `GET /{id}`, `POST ""`, `DELETE /{id}` (own personas only).
**Search** (`/api/search`): `GET ""` searches message text across the user's chats and returns snippets.
**Usage** (`/api/usage`): `GET ""` returns usage and cost estimates and the daily-limit state.
**Attachments** (`/api/attachments`): `POST ""` upload, `GET /{id}/content`, `DELETE /{id}`.
**Shared** (`/api/shared/{token}`): public read-only view of a shared chat.
**System:** `GET /` (API info), `GET /health` (database ping), `/docs` and `/redoc` (OpenAPI).

---

## 6. Authentication and security (`core/security.py`, `routers/auth.py`)

- **Passwords:** bcrypt. bcrypt only uses the first 72 bytes; the code truncates explicitly.
- **JWT:** HS256, claims `sub` (user id), `tv` (token version), `iat`, `exp`.
- **Session transport:** the website uses the httpOnly cookie `cai_session`; API clients send `Authorization: Bearer <token>`. `Secure` is on unless `DEBUG`; `SameSite` comes from `COOKIE_SAMESITE`.
- **CSRF:** cookie-authenticated requests that change data must carry the header `X-Requested-With` (a browser will not add it to a cross-site form or link). Bearer-token requests skip this check because another website cannot set that header.
- **Revoking sessions:** a password reset increases `users.token_version`. Any token carrying an older `tv` is rejected, so old sessions die.
- **Email verification:** a new account gets a link by email; `get_verified_user` blocks the main API until `email_verified_at` is set (when verification is required). Accounts that existed before the feature were marked verified.
- **Tokens for email links** (reset, verify) are random; only their hash is stored in `auth_tokens`.
- **Rate limits** (`core/rate_limit.py`): sliding-window failure counters kept in process memory: 5 wrong passwords per address+email per 15 minutes; limits on register, forgot-password, reset, verify, resend, and unknown share links. **Note:** these reset on restart and do not work across several servers.
- **Uploads:** the file type is decided from the bytes, not the name or the browser's claim; file names are cleaned; size and count are capped.
- **Errors:** provider errors are logged on the server only. The client receives a generic message.

---

## 7. The chat turn, step by step

This is the core of the app. It starts at `POST /api/conversations/{id}/messages` (`routers/messages.py`).

### 7.1 Before streaming

1. Auth, verification and chat ownership are checked (dependencies).
2. **Daily limit:** `limit_status` counts `message` rows in `usage_events` in the last 24 hours. At the limit it returns **429** with `Retry-After`.
3. `_load_files` checks the attachment ids: they must be the user's own and not yet attached to a message (max 3).
4. The route returns a `StreamingResponse` (`text/event-stream`) driven by `stream_chat_turn`.

### 7.2 The stream (`stream_chat_turn`)

The browser receives JSON events, one per `data:` line:

| Event | Meaning |
|---|---|
| `stage` | A "How I answered" step: `message`, `context`, `lookup`, `reason`, `stream`, `remember` (with a short plain-language detail) |
| `metadata` | Intent, memory type, truncation flag, and the token audit (for the budget bar) |
| `token` | One piece of the reply text |
| `error` | A generic error message (the real error is only in the log) |
| `done` | The turn is saved; carries the new message ids and what the memory learned |

Order of work:

1. **Message** stage: tokens received.
2. **Chain** (`execute_sequential_chain`) runs as an asyncio task, so its steps can be reported while it works (section 8).
3. **Metadata** event.
4. **Stream** the tokens from Gemini. The first token also emits the `reason` stage.
5. **Save the turn** (`post_turn_update`): writes the user message and the assistant message (with token counts), links the attachments to the user message, then asks the memory manager to update memory.
6. **Remember** stage and the `done` event.

Edge cases handled:
- **Stop button / closed tab:** `save_partial_turn` stores the user message and whatever part of the reply was produced (if any text exists) and counts it toward the daily limit. Memory is **not** updated for a cut-short turn. If nothing was said, nothing is saved and the client gets its text back.
- **Provider error before any token:** Gemini streaming retries once (1.5 s pause). After tokens have started, errors are raised, never stored as a reply.
- **Memory failure after a good reply:** the reply stays saved; `done` carries an error text and the `remember` stage is marked as failed.

### 7.3 Other message operations

- **Rewind** (`DELETE .../messages/from/{message_id}`, `memory/rewind.py`): used by "edit message" and "regenerate". It deletes that message and everything after it **and** undoes what memory learned from them: triples from removed messages are deleted; each entity keeps only versions from kept messages (its text reverts, and entities learned only from removed messages are deleted); the summary is deleted (it is rebuilt as the chat grows). Memory is cleaned before the messages are removed, because the memory rows point at them.
- **Clear** deletes all messages and their attachments but keeps persona and memory settings.
- **Feedback** sets `messages.feedback` on assistant messages only.

---

## 8. The agents (LLM-powered parts)

The project has no autonomous tool-using agent. It uses **specialised LLM roles**, each with one narrow job, all behind `llm/client.py` (`LLMClient`, one shared instance `llm_client`).

| Role | Model | Where | What it does |
|---|---|---|---|
| **Chat model** | Gemini | `astream_chat` | Writes the reply, streamed token by token, with the persona's temperature |
| **Intent classifier** | Groq (or rules) | `classify_intent` | Labels the message `factual_recall`, `analysis`, `instruction` or `small_talk` |
| **Extractor** | Groq (or rules) | `extract_entities_and_triples` | Reads only the person's own message and turns it into entities and (subject, predicate, object) triples as JSON (the assistant's reply is never given to it) |
| **Summariser** | Groq | `summarize_conversation` | Folds messages into one running summary paragraph |

### 8.1 The pipeline (`chains/sequential.py`)

`execute_sequential_chain` does the preparation and returns `(token_stream, metadata)`:

1. **Context** (`prepare_chain_context`): load the chat, its persona (system prompt and temperature, default "helpful partner" and 0.7), all messages in order, apply smart middle truncation to the recent-messages budget (1,500 tokens), and ask the memory manager for the memory block.
2. **Lookup / intent** (`route_intent`): see 8.2.
3. **System prompt** (`assemble_system_prompt` in `chains/router.py`): persona prompt + the directive for the intent + the memory block, joined with blank lines. The directives are: ground the answer in memory for factual recall, structured trade-offs for analysis, step-by-step for instruction, short and warm for small talk.
4. **Token audit** (`calculate_token_breakdown`): tokens used by system prompt, memory, and recent messages against the 4,000 budget, with a warning at 80%.
5. **Format messages:** `SystemMessage`, then history as `HumanMessage` / `AIMessage` (earlier attachments appear only as "[Attached earlier: name]"), then the new message. The new message includes text-file contents as quoted data and images as base64 for Gemini.
6. **Start the Gemini stream** with the persona's temperature.

### 8.2 Intent routing (cheap first, model second)

1. `quick_intent`: if the message is only a short greeting / thanks (English, Hinglish, Hindi script), answer `small_talk` with **no model call**.
2. Otherwise ask Groq, with a short deadline (`INTENT_TIMEOUT_SECONDS`, 2 s), and accept the first valid category found in its reply.
3. If Groq is slow, fails or answers nonsense, `rule_intent` uses whole-word rules.

The reply never waits long for classification.

### 8.3 Extraction and fallbacks

- Extraction asks Groq for JSON (`response_format=json_object`), strips code fences, and parses it. Timeout 25 s.
- If the utility LLM is missing or fails, `_heuristic_extraction` returns up to 3 capitalised words as "concept" entities and no triples.
- Summaries have a 25 s timeout; on failure `summarize_conversation` returns `None` and the caller keeps the summary it already has (the old placeholder sentence is gone). The turn's Remember step then reports the failure.
- The fact extractor reads **only the person's own message** (never the assistant's reply), is told the person's name so "I / my / mera" mean them, and labels every entity and triple `scope: "user"` or `"chat"`. A separate, smaller call (`extract_about_user`, usage kind `about_user`, 20 s timeout) lists stable personal facts for "About you"; without a helper model, simple rules in `_heuristic_about_user` handle sentences like "my name is ...", "my dog is ...", "I live in ...".
- With no Gemini key the app streams a built-in "development preview" message instead, so the UI still works.

### 8.4 Usage accounting

`set_usage_context(user_id, conversation_id)` stores who the current request is for in a `ContextVar`. Every LLM call then calls `record_usage(...)` itself, opening its own short session, with provider token counts when available, otherwise counted locally and flagged `estimated`. Tracking never raises. A finished chat message adds one `message` row, which the daily limit counts. The Usage page reads these rows.

---

## 9. Memory strategies (`memory/`)

All strategies extend `BaseMemory` with two methods:

- `get_memory_context(conversation_id, current_query, db) -> str`: text added to the system prompt.
- `update_memory(conversation_id, user_message, assistant_message, source_message_id, db) -> dict`: runs after each saved turn.

`MemoryManager` (`memory/manager.py`) holds one instance of each, picks the one named by `conversation.memory_type` (unknown values fall back to Buffer), and prepends `conversation.pre_switch_summary` when present.

| Strategy | Reads (prompt) | Writes (after a turn) |
|---|---|---|
| **Buffer** | Nothing extra except a notice when middle messages were pruned (the recent messages themselves come from the pipeline) | Nothing |
| **Summary** | `[CONVERSATION SUMMARY SO FAR]` from `conversation_summaries` | Once the chat has 5 or more messages, asks Groq to rewrite the summary from the full history and saves it |
| **Entity** | Entities whose name appears in the query (also the owner's global entities); if none match, the 3 most recently updated | Extracts entities; a new name is inserted (version 1), an existing name gets the new fact appended and a new `entity_history` row; the source message is flagged `has_entity_definition` so truncation protects it |
| **Knowledge graph** | Triples whose subject or object appears in the query; if none match, the 5 newest | Extracts triples, drops trivial ones (e.g. "user", "hello"), skips duplicates (case-insensitive), stores new ones |
| **Hybrid** | Summary + entity + graph blocks, sharing the 1,000-token memory budget (30% / 35% / 35%; unused share goes to blocks that need more; too-long blocks are shortened, the summary losing its oldest lines first) | One extraction call feeds both entity and graph; the summary follows its usual rule; a failed part is rolled back and reported without blocking the others |

### 9.1 Switching memory type

`PATCH /conversations/{id}` with a new `memory_type` calls `switch_memory_type`: it summarises the whole chat once with Groq, stores that in `conversation.pre_switch_summary`, then changes the type. The old summary text stays in every later prompt, so nothing is lost on a switch. If no new summary can be made, the switch still happens, the old recap is kept, and the result carries `summary_failed: true`.

### 9.2 Smart middle truncation (`core/context_manager.py`)

When the chat is over the recent-messages budget (1,500 tokens) and has more than 5 messages: keep the **first 2** messages and **last 3**, never remove messages flagged `has_entity_definition`, and delete the oldest unprotected middle messages until it fits. Tokens are counted with tiktoken (`cl100k_base`), falling back to length / 4. Only the **prompt** is truncated; stored messages are never deleted by this.

### 9.3 "Learned" list (`memory/learned.py`)

Because each triple and entity version stores its `source_message_id`, `learned_items` builds the flat list shown under each reply ("Remembered: ..."), marking items `new` or `updated`. The user can remove a single fact or entity version through `/memory/learned` and `/memory/graph` routes.

### 9.4 Memory inspection API (`routers/memory.py`)

Lets the frontend show and edit memory: list / add / delete entities and triples by hand, the graph for the visualiser, the summary (and force-regenerate), the buffer view with the truncation applied, the token usage numbers, and a clean JSON export of one chat's memory.

### 9.5 "About you": user-level memory (`core/user_memory.py`, `routers/user_memory.py`)

Facts that belong to the **person**, not to one chat (name, home city, pets, tastes). They live in `user_facts` and are read in **every** chat, whatever its memory type.

- **Learning.** After each turn `MemoryManager.update` runs `_learn_about_user` first. It only runs when the typed message looks personal (`looks_personal`: I, my, me, mera, main, mujhe ...; attached-file text is never used for this), so other messages cost no extra model call. The helper gets the message (as quoted data) plus the person's current facts, and returns `{key, value, text, op}` items.
- **Changes and corrections.** The same `key` means "replace": the old row becomes `status = "earlier"` with `replaced_by` pointing at the new one; a different key is a different fact; `op: "remove"` takes a fact back ("I no longer have a dog"); the same value again only refreshes the row. Earlier facts are shown in the panel but never sent to the AI.
- **Scope.** In Entity / Graph / Hybrid chats the full extractor labels each item `user` or `chat`. When the About-you call ran for that message, items labelled `user` are not stored again in the chat (`without_user_scope`); if it did not run, nothing is dropped.
- **Limits.** At most 100 active facts per person (a replacement still fits when full), 10 facts per message. One prompt gets at most 12 facts and about 250 tokens, newest first, as one `[ABOUT THE USER]` block marked as data, not instructions. Each stored line is cleaned to one short plain line (no brackets, quotes, new lines).
- **Privacy.** Shared links return only the messages; both exports and every per-chat memory route filter by `conversation_id`, and `user_facts` has none, so these facts cannot appear there (tests check this). Deleting the account deletes them. Every `/api/me/memory` route works on the signed-in person's rows only.
- **Known limits.** Two things with the same key (for example two dogs) share one slot: the newer value replaces the older. A fact the person only says to the AI inside a chat is still part of that chat's transcript, and is shared or exported with it.

---

## 10. Personas (`routers/personas.py`, `data/personas.json`)

- Five built-ins are seeded at startup if missing: **General Assistant** (buffer, 0.7), **Code Helper** (entity, 0.2), **Creative Writer** (knowledge graph, 0.8), **Business Analyst** (summary, 0.4), **Study Buddy** (knowledge graph, 0.5).
- Each persona has a system prompt, an avatar, a temperature and a default memory type. The default memory type is applied when a new chat is created from that persona.
- Users can create their own personas (`owner_id` set) and delete only their own. Built-ins cannot be deleted.
- The persona changes the **style** of the reply; the memory type changes **how it remembers**. They are independent.

---

## 11. Other features

- **Attachments** (`core/attachments.py`, `routers/attachments.py`): upload first (`POST /api/attachments`), then reference the id in a message. PNG / JPEG / GIF / WebP are kept as bytes and shown to Gemini. PDFs have their text extracted (max 200 pages; scanned or password-protected PDFs are refused with a clear message). Other clean text files are decoded as text. Word, Excel, zip and programs are refused. The AI reads at most `ATTACHMENT_MAX_TOKENS`; memory learns from a smaller excerpt (`ATTACHMENT_MEMORY_TOKENS`).
- **Search** (`routers/search.py`): case-insensitive match on message content across the user's chats, up to 6 words, `%` and `_` escaped so they match literally, with a short snippet around the first match.
- **Sharing:** `POST /share` creates a random `share_token`; `GET /api/shared/{token}` returns a read-only view without login; `DELETE /share` revokes it. Wrong tokens are rate limited.
- **Export:** a chat can be exported with its memory.
- **Pin / archive / rename / delete** chats; opening "New chat" reuses an existing empty chat instead of creating many.
- **Account deletion:** `DELETE /api/auth/me` removes the user and, through cascades, all their data.
- **Email** (`core/mailer.py`): sends verification and reset emails using the configured backend. With `console` and `DEBUG` on, the message and link are printed in the server log.

---

## 12. Testing

`backend/tests/` uses pytest (`pytest.ini`, `conftest.py` sets up a SQLite test database and the in-memory email backend). Areas covered include auth and cookies, password reset, email verification, sign-up races, security, validation, streaming, hybrid memory, learned items, rewind, intent routing, search, sharing, attachments, usage, feedback, memory export and the smoke test. The frontend has Playwright end-to-end tests in `frontend/e2e/`.

---

## 13. Known limitations

These are design gaps in the current code, not bugs fixed here:

- Database calls are synchronous inside async handlers, so a slow query blocks the event loop.
- Summary memory re-summarises the whole chat on every turn once the chat reaches 5 messages (`last_summarized_message_id` is saved but not used).
- Entity and graph lookup is substring matching with a "latest items" fallback; there is no semantic search.
- Memory updates run while the user waits (a personal message adds the extra "About you" call). The user message itself is saved *before* the model is called, so a crash keeps it; a turn that fails before any reply keeps nothing.
- Rate limits and the daily-limit check are in-process / not atomic, so they do not hold across several servers or parallel requests.
- Only `memory_budget` for Hybrid is enforced; Summary, Entity and Graph blocks, system prompt and attachments are not trimmed to their budgets, and the generation budget is not sent to Gemini as a max output.
- Attachments are stored in the database; schema changes use a startup column-adder instead of migrations; dependencies are unpinned.
- `/health` always returns HTTP 200, even when the database check fails.
