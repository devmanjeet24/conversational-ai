# Testing guide

Browser mein haath se test karne ke steps: [MANUAL_TESTING.md](MANUAL_TESTING.md).

Saare tests ek command se, project ki root se:

```bash
scripts/test.sh unit          # chhote hisse, akele
scripts/test.sh integration   # poora backend API
scripts/test.sh e2e           # asli browser mein poori app
scripts/test.sh all           # teeno, isi order mein; pehli galti par ruk jata hai
```

**Pass ka matlab:** `failed` 0 ho aur command ka exit code 0 ho. Backend mein 1 skip normal hai (neeche "Postgres test").

## Teen tarah ke tests

| Stage | Kya jaanchta hai | Kahan hai | AI | Database |
|---|---|---|---|---|
| **Unit** | Ek function ya class, API ke bina | `backend/tests/` (marker `unit`), `frontend/src/**/*.test.js` | Nakli | Zaroorat ho to temporary SQLite |
| **Integration** | Request se database tak poora backend | `backend/tests/` (marker `integration`) | Nakli | Temporary SQLite |
| **E2E** | Browser mein click karke poori app | `frontend/e2e/` | Nakli (`backend/tests/e2e_server.py`) | Temporary SQLite |

Backend ke test par marker **khud** lagta hai (`backend/tests/conftest.py`): test API ya signed-in user maange to `integration`, warna `unit`. Isliye ek hi file mein dono ho sakte hain, aur files alag folders mein baantne ki zaroorat nahi.

## 6 steps: kaun sa test kya sabit karta hai

`test_six_steps.py` ek asli chat turn chalata hai: asli database, asli document, asli calculator. Sirf AI nakli hai. `six-steps.spec.js` wahi browser mein dikhata hai.

| Step | Kaam hua, iska saboot (`backend/tests/test_six_steps.py`) | Fail ho to screen par (`frontend/e2e/six-steps.spec.js`) |
|---|---|---|
| Message | `test_step_1...`: AI se poochne se pehle sawaal database mein hai | `The assistant could not answer right now...`, text aur Retry, kuch save nahi |
| Context | `test_step_2...`: doosri chat ka fact prompt mein hai | `Could not prepare the answer (Context step)...`, text aur Retry, kuch save nahi |
| Lookup | `test_step_3...`: document ka tukda prompt mein, Sources save | Step laal: `Document search failed...`. Jawab phir bhi aata hai |
| Reason | `test_step_4...`: calculator sach mein chala, nateeja AI ko mila | AI fail: `The assistant could not answer right now...`. Tool fail: step laal, `calculator (failed)` |
| Stream | `test_step_5...`: jawab tukdon mein aaya, wahi text save hua | `The assistant could not answer right now...`, aadha jawab save nahi |
| Remember | `test_step_6...`: naya fact database mein aaya | Step laal: `Memory could not be updated this time`. Jawab save rehta hai |

Order: `test_the_steps_finish_in_order_each_one_once_and_all_succeed`. Browser mein: "one real chat turn: all six steps do their work, in order".

**Browser mein khud fail karke dekhna:** nakli AI wale server par message mein `[fail context]`, `[fail lookup]`, `[fail model]`, `[fail midway]`, `[fail tool]` ya `[fail remember]` likho (list `e2e_server.py` mein).

## Feature ke hisaab se: kaun sa test kahan hai

Backend ke naam `backend/tests/test_<naam>.py` hain, E2E ke `frontend/e2e/<naam>.spec.js`.

| Feature | Unit | Integration | E2E |
|---|---|---|---|
| **Auth** (login, cookie, reset, email) | `rate_limit`, `mailer`, `email_verification` (thoda); frontend `passwordStrength` | `security`, `cookie_auth`, `password_reset`, `email_verification`, `signup_race`, `delete_account` | `login`, `cookie`, `recover`, `verify`, `real-server` (sign up, galat password, lock, account delete) |
| **Personas** | frontend `personaForm` | `personas`, `persona_screen`, `validation` | `personas`, `topbar`, `settings` |
| **Context aur token budget** | `truncation`, `phase5_fixes`, `intent` | `phase5_fixes` | `composer` (token meter) |
| **Memory strategies** | `hybrid`, `summary_safe`, `extractor_user_only`; frontend `memory/helpers` | `memory_strategies` (paanchon), `hybrid`, `summary_safe`, `learned`, `rewind`, `graph_order`, `memory_export` | `memory`, `hybrid`, `learned`, `edit`, `memory-export` |
| **About you / Remember** | `user_memory`, `profile` | `user_memory`, `profile`, `stream` | `about-you`, `remember`, `real-server` (do chats) |
| **Documents aur RAG (Lookup)** | `rag_chunking`, `rag_embeddings`, `rag_db`, `rag_retrieval`, `rag_prompt`, `rag_lookup_finish` | `rag_documents`, `rag_retrieval`, `rag_prompt`, `rag_lookup_finish`, `rag_postgres` (opt-in) | `knowledge`, `real-server` (duplicate file) |
| **Tools (Reason)** | `tools`; frontend `pipeline/steps` | `tool_loop`, `tools` | `tools` |
| **Streaming aur messages** | `stream`, `intent`, `e2e_server`; frontend `pipeline/steps`, `api.stream` | `six_steps`, `stream`, `stream_failures`, `messages_validation`, `feedback` | `messages`, `composer`, `edit`, `six-steps`, `context-failure`, `tools` (live "Using ..." line) |
| **Sharing** | - | `share` | `share` |
| **Attachments** | - | `attachments` | `attach`, `real-server` |
| **Limits aur usage** | `rate_limit` | `usage`, `security` | `usage` |
| **Database migrations** | `migrations` | - | - |
| **Portfolio card** (code sample asli hai) | `portfolio_card` | - | - |
| **Health** | - | `phase5_fixes`, `smoke` | script chalu hote hi `/health` dekhti hai |
| **Chat list, search, export** | frontend `grouping`, `exportChat` | `conversation_list`, `pin_archive`, `search`, `memory_export` | `sidebar`, `search`, `newchat`, `routing`, `real-server` (archive) |
| **Dikhna aur chalna** (theme, keyboard, phone, voice) | frontend `resolve`, `route`, `speech`, `welcome/helpers` | - | `theme`, `visual`, `motion`, `keyboard`, `shell`, `quality`, `scrollhint`, `welcome`, `voice`, `pwa` |

## Jo tests se pakka nahi hota

- **Migrations PostgreSQL par:** bina `TEST_PG_URL` ke sirf SQLite wala hissa chalta hai (neeche dekho). CI mein PostgreSQL hota hai, isliye wahan poora chalta hai.
- **pgvector ki asli query:** SQLite par search Python mein hoti hai. PostgreSQL wali query sirf opt-in Postgres test dekhta hai.
- **AI ke jawab kitne achhe hain:** nakli AI se sirf ye pata chalta hai ki hamara code sahi hai. Threshold 0.55 bhi asli documents par naapa nahi gaya.
- **Google sign-in ka asli popup** aur asli email ka pahunchna.
- **Bahut saare log ek saath** (load test) nahi hai.

## Kaam ki baatein

- Ek hi test: `cd backend && ../.venv/bin/python -m pytest -q tests/test_tools.py`, ya `scripts/test.sh e2e e2e/tools.spec.js`.
- **Ports:** E2E ko 8000 aur 4173 khaali chahiye. Kuch chal raha ho to script use band nahi karti, bata kar ruk jaati hai.
- **AI ka kharcha:** koi nahi, sab nakli AI par chalta hai. Asli Gemini se ek chat dekhni ho (thoda kharcha): `E2E_REAL_AI=1 scripts/test.sh e2e e2e/tools.spec.js`. Bina iske wo ek test skip hota hai.
- **Postgres test** `backend/.env` wale asli database mein ek temporary schema banata aur hataata hai, isliye khud nahi chalta: `cd backend && RUN_PG_TESTS=1 ../.venv/bin/python -m pytest -q tests/test_rag_postgres.py`.
- **Migration tests PostgreSQL par:** isi computer par pgvector wala khaali PostgreSQL chahiye. Test wahan apne temporary databases banata aur hataata hai, aur kisi doosre computer ka address leta hi nahi: `TEST_PG_URL=postgresql://user@127.0.0.1:5544/postgres scripts/test.sh unit`.
- **Design badla ho** to screenshots naye banao: `scripts/test.sh e2e e2e/visual.spec.js --update-snapshots`, aur har badli tasveer dekho.
- **GitHub CI** har push par backend ke saare tests, frontend ke unit tests, build aur Docker check chalata hai. E2E `main` ke pull request par ya haath se chalta hai, aur abhi rokta nahi ([DEPLOY.md](DEPLOY.md)). Screenshot tests sirf Mac par.
