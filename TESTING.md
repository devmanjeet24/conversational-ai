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
| **E2E** | Browser mein click karke poori app | `frontend/e2e/` | Zyadatar nakli jawab, 2 tests mein asli | Temporary SQLite |

Backend ke test par marker **khud** lagta hai (`backend/tests/conftest.py`): test API ya signed-in user maange to `integration`, warna `unit`. Isliye ek hi file mein dono ho sakte hain, aur files alag folders mein baantne ki zaroorat nahi.

## Feature ke hisaab se: kaun sa test kahan hai

Backend ke naam `backend/tests/test_<naam>.py` hain, E2E ke `frontend/e2e/<naam>.spec.js`.

| Feature | Unit | Integration | E2E |
|---|---|---|---|
| **Auth** (login, cookie, reset, email) | `rate_limit`, `mailer`, `email_verification` (thoda); frontend `passwordStrength` | `security`, `cookie_auth`, `password_reset`, `email_verification`, `signup_race`, `delete_account` | `login`, `cookie`, `recover`, `verify` |
| **Personas** | - | `personas`, `validation` | `topbar`, `settings` |
| **Context aur token budget** | `truncation`, `phase5_fixes`, `intent` | `phase5_fixes` | `composer` (token meter) |
| **Memory strategies** | `hybrid`, `summary_safe`, `extractor_user_only`; frontend `memory/helpers` | `hybrid`, `summary_safe`, `learned`, `rewind`, `graph_order`, `memory_export` | `memory`, `hybrid`, `learned`, `edit`, `memory-export` |
| **About you / Remember** | `user_memory`, `profile` | `user_memory`, `profile`, `stream` | `about-you`, `remember` |
| **Documents aur RAG (Lookup)** | `rag_chunking`, `rag_embeddings`, `rag_db`, `rag_retrieval`, `rag_prompt`, `rag_lookup_finish` | `rag_documents`, `rag_retrieval`, `rag_prompt`, `rag_lookup_finish`, `rag_postgres` (opt-in) | `knowledge` |
| **Tools (Reason)** | `tools`; frontend `pipeline/steps` | `tool_loop`, `tools` | `tools` |
| **Streaming aur messages** | `stream`, `intent`; frontend `pipeline/steps` | `stream`, `messages_validation`, `feedback` | `messages`, `composer`, `edit`, `tools` (live events, ek asli AI chat) |
| **Sharing** | - | `share` | `share` |
| **Attachments** | - | `attachments` | `attach` |
| **Limits aur usage** | `rate_limit` | `usage`, `security` | `usage` |
| **Database migrations** | `migrations` | - | - |
| **Portfolio card** (code sample asli hai) | `portfolio_card` | - | - |
| **Health** | - | `phase5_fixes`, `smoke` | script chalu hote hi `/health` dekhti hai |
| **Chat list, search, export** | frontend `grouping`, `exportChat` | `conversation_list`, `pin_archive`, `search`, `memory_export` | `sidebar`, `search`, `newchat`, `routing` |
| **Dikhna aur chalna** (theme, keyboard, phone, voice) | frontend `resolve`, `route`, `speech`, `welcome/helpers` | - | `theme`, `visual`, `motion`, `keyboard`, `shell`, `quality`, `scrollhint`, `welcome`, `voice`, `pwa` |

## Jo tests se pakka nahi hota

- **Migrations PostgreSQL par:** bina `TEST_PG_URL` ke sirf SQLite wala hissa chalta hai (neeche dekho). CI mein bhi yahi.
- **pgvector ki asli query:** SQLite par search Python mein hoti hai. PostgreSQL wali query sirf opt-in Postgres test dekhta hai.
- **AI ke jawab kitne achhe hain:** nakli AI se sirf ye pata chalta hai ki hamara code sahi hai. Threshold 0.55 bhi asli documents par naapa nahi gaya.
- **Google sign-in ka asli popup** aur asli email ka pahunchna.
- **Archive** ka browser test nahi hai, sirf API ka.
- **Bahut saare log ek saath** (load test) nahi hai.

## Kaam ki baatein

- Ek hi test: `cd backend && ../.venv/bin/python -m pytest -q tests/test_tools.py`, ya `scripts/test.sh e2e e2e/tools.spec.js`.
- **Ports:** E2E ko 8000 aur 4173 khaali chahiye. Kuch chal raha ho to script use band nahi karti, bata kar ruk jaati hai.
- **AI ka kharcha:** E2E mein 2 tests asli Gemini use karte hain (ek chhoti file index karna, ek chat). Chat wala chhodna ho: `E2E_REAL_AI= scripts/test.sh e2e`.
- **Postgres test** `backend/.env` wale asli database mein ek temporary schema banata aur hataata hai, isliye khud nahi chalta: `cd backend && RUN_PG_TESTS=1 ../.venv/bin/python -m pytest -q tests/test_rag_postgres.py`.
- **Migration tests PostgreSQL par:** isi computer par pgvector wala khaali PostgreSQL chahiye. Test wahan apne temporary databases banata aur hataata hai, aur kisi doosre computer ka address leta hi nahi: `TEST_PG_URL=postgresql://user@127.0.0.1:5544/postgres scripts/test.sh unit`.
- **Design badla ho** to screenshots naye banao: `scripts/test.sh e2e e2e/visual.spec.js --update-snapshots`, aur har badli tasveer dekho.
- **GitHub CI** har push par backend ke saare tests, frontend ke unit tests aur build chalata hai. E2E wahan nahi chalta.
