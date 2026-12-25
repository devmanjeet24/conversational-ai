# Conversational AI with Memory

Ek ChatGPT jaisi chat app jisme **AI ko yaad rehta hai**. Aap baat karte ho, aur AI paanch tareeke se yaad rakh sakta hai:

| Memory | Kaam |
|---|---|
| Buffer | Haal ke messages jaise ke taise |
| Summary | Puraane messages ka chalta hua summary |
| Entity | Logon, projects, dates ki facts list |
| Knowledge graph | Facts ke beech ke rishte, graph mein dikhte hain |
| Hybrid | Summary + Entity + Knowledge graph teeno ek saath (memory ka budget teeno mein bant'ta hai) |

- **Gemini** jawab likhta hai. **Groq** peeche summary aur memory nikalne ka kaam karta hai.
- **Documents (RAG):** PDF ya text file upload karo (sidebar, **Knowledge base**). Sawaal ka matlab milakar uske tukde dhoondhe jaate hain (pgvector), aur jawab ke neeche **Sources** dikhte hain.
- **Tools:** zaroorat ho to AI calculator, date aur time, memory search ya document search maangta hai. Chalata hamara server hai, ek message mein zyada se zyada 3.
- **Streaming:** jawab tukdon mein aata hai, Server-Sent Events (SSE) se. Saath mein har step dikhta hai: Message, Context, Lookup, Reason, Stream, Remember.
- Har chat ka hisaab **4,000 token ke budget** par dikhta hai. Purani baat-cheet ka hissa 1,500 token hai: usse badhe to beech ke messages hataye jaate hain, shuru aur aakhir ke nahi. Baaki hisse gine jaate hain, par sab kaate nahi jaate.
- **Personas:** alag alag AI personalities (General Assistant, Code Helper, Business Analyst...).

## Kaunsa persona aur memory kab chunein

Chat ke upar (topbar) do dropdown hain. Dono alag kaam karte hain:

| Dropdown | Kya tay karta hai | Example |
|---|---|---|
| **Persona** (pehla, jaise "Study Buddy") | AI **kaise bolega** (andaaz) | Code Helper technical, Creative Writer kahani jaisa |
| **Memory** (doosra, jaise "Knowledge graph") | AI **kaise yaad rakhega** | Buffer: haal ki baatein. Entity: logon aur projects ki list |

Dono ek dusre se alag hain. Persona badalne se yaad rakhne ka tareeka nahi badalta, aur memory badalne se andaaz nahi badalta.

**Left sidebar** me New chat ke paas ka `v` dropdown sirf **agle naye chat** ke liye hai. **Topbar** ke dropdown **jo chat khuli hai** uske liye hain. Naya persona ya memory **agle message** se lagu hota hai.

### Persona: kab kaunsa

| Persona | Kab chuno | Shuruaati memory |
|---|---|---|
| General Assistant | Roz ki baat-cheet, aam sawaal | Hybrid |
| Code Helper | Code likhna, bug dhundhna | Entity |
| Creative Writer | Kahani, kavita, ideas | Knowledge graph |
| Business Analyst | Plan, metrics, deadlines, meeting ka saar | Summary |
| Study Buddy | Padhai, concepts samajhna | Knowledge graph |

"Shuruaati memory" ka matlab: us persona se naya chat banane par memory apne aap wahi chuni jaati hai. Chat me kabhi bhi badal sakte ho.

**Temperature** (rachnatmakta ka number) har persona me `backend/app/data/personas.json` mein likha hai, par abhi ke model `gemini-3.5-flash-lite` par **iska koi asar nahi hota**: ye model apni setting khud rakhta hai. Isliye personas ka farak sirf unke nirdesh (prompt) se aata hai.

### Memory: kab kaunsi

| Memory | Kab chuno | Isme kya bharta hai |
|---|---|---|
| Buffer | Chhoti, seedhi baat-cheet | Bas haal ke messages |
| Summary | Bahut lambi chat | Purani baat ka chhota saar (Summary tab) |
| Entity | Bahut saare naam, log, projects, tools | Cheezon ki list (Entities tab) |
| Knowledge graph | Rishte samajhne hain ("kaun kiska manager hai") | Dots aur lines ka naksha (Graph tab) |
| Hybrid | Lambi chat jisme sab kuch chahiye | Teeno tab bharte hain |

Right side ka Memory panel wahi tab bharta hai jo memory type use karta hai. Entity chat me Graph tab khali rehta hai, aur ye normal hai.

**Pehli baar try karne wale ke liye sabse aasan:** persona **General Assistant**, memory **Hybrid**. Likho `My manager Alice leads Project Falcon at Acme.` Phir poocho `Who leads Project Falcon?` AI "Alice" bolega.

## Folders

| Folder | Kya hai |
|---|---|
| `frontend/` | React + Vite app (jo browser mein dikhti hai) |
| `backend/` | FastAPI server (login, chats, memory, AI calls) |
| `MANUAL_TESTING.md` | [Haath se test karne ki guide](MANUAL_TESTING.md): kya type karna hai aur kya dikhna chahiye |
| `TESTING.md`, `scripts/test.sh` | Testing ki guide, aur saare tests ki ek command |
| `DEPLOY.md` | [Docker, CI/CD aur deploy](DEPLOY.md): steps, settings ke naam, rollback |
| `docker-compose.yml`, `render.yaml` | Poori app Docker mein; Render ki settings |
| `backend/migrations/` | Database ke versioned badlav (Alembic) |
| `backend/tests/` | Backend ke automatic tests |
| `frontend/e2e/` | Browser tests (Playwright) |
| `DESIGN.md` | Design ke saare rules (colours, sizes, animations) |
| `FEATURES.md` | Aage banne wale features ki list |
| `PORTFOLIO_CARD.md`, `INTERVIEW.md` | Portfolio card ka text, aur interview ki tayyari |

## Pehli baar setup

1. **Backend keys:** `backend/.env.example` ko copy karke `backend/.env` banao aur ye bharo: `DATABASE_URL` (Postgres/Neon), `GEMINI_API_KEY`, `GROQ_API_KEY`, `JWT_SECRET_KEY` (koi lamba random text), `CORS_ORIGINS`.
2. **Backend packages:**
   ```bash
   python3 -m venv .venv
   .venv/bin/pip install -r backend/requirements.txt -r backend/requirements-dev.txt
   ```
3. **Database ki tables** (PostgreSQL par `pgvector` extension chahiye, Neon mein hota hai):
   ```bash
   .venv/bin/alembic -c backend/alembic.ini upgrade head
   ```
   Har baar jab naya code koi migration laaye, ye command dobara chalao. Server khud schema nahi badalta: database peeche ho to start hone se mana karta hai aur yahi command batata hai. (SQLite par migrations khud chalti hain.)
4. **Frontend:**
   ```bash
   cd frontend
   cp .env.example .env.local     # VITE_API_URL=http://localhost:8000
   npm install
   ```

## Chalane ka tareeka

Do terminals kholo.

```bash
# Terminal 1: backend (project ke root folder se)
.venv/bin/python -m uvicorn backend.app.main:app --port 8000

# Terminal 2: frontend
cd frontend && npm run dev
```

- App: http://localhost:5173
- API ke docs: http://localhost:8000/docs
- Backend ko pehli baar start hone mein 15 se 20 second lag sakte hain (database se connect hota hai).

### Docker se (ek command)

Docker Desktop chahiye. Isme apna alag database hai, Neon nahi chhuta.

```bash
cp .env.docker.example .env.docker     # Gemini aur Groq ki key daalo
docker compose up --build              # http://localhost:8080
```

Band karna: `docker compose down`. Poori jaankari: [DEPLOY.md](DEPLOY.md).

## Test kaise karein

Ek hi command, project ki root se (poori jaankari aur "kis feature ka test kahan hai" [TESTING.md](TESTING.md) mein):

```bash
scripts/test.sh unit          # sabse tez
scripts/test.sh integration   # backend API
scripts/test.sh e2e           # asli browser
scripts/test.sh all           # teeno, isi order mein
```

**Aapka asli database kabhi nahi chhuta:** har stage apna temporary database banata hai. Browser tests ke liye port 8000 aur 4173 khaali rakho, script apna backend khud chalati aur band karti hai.

Agar design jaan-boojhkar badla ho aur screenshot tests fail hon, to: `scripts/test.sh e2e e2e/visual.spec.js --update-snapshots`.

### 4. Production build check

```bash
cd frontend && npm run build
```

### 5. Haath se dekhna (5 minute ka checklist)

1. http://localhost:5173 kholo, **Sign up** karo (naya email, 8+ character password).
2. **Galat password** se 5 baar login try karo. Chhathi baar "Too many attempts" aana chahiye.
3. Welcome screen par **Knowledge graph** memory chuno, likho: *"My manager Alice leads Project Falcon at Acme."* Jawab aana chahiye.
4. Right side **Memory panel** kholo: Graph tab mein Alice, Project Falcon, Acme dikhne chahiye.
5. Dobara poocho: *"Who leads Project Falcon?"* AI ko "Alice" yaad hona chahiye.
6. **Sirf spaces** (`   `) bhejne ki koshish karo. Send nahi hona chahiye.
7. Ek chat ke aage `...` se **Rename**, **Pin**, **Archive**, **Delete** try karo (delete ke baad "Undo" aata hai).
8. **Ctrl+K** dabao, chat ka naam ya kisi message ka shabd dhoondho ("Messages" section mein snippet aayega, click par wahi message khulega). **Ctrl+,** dabao, Settings khulni chahiye.
9. Browser ko **phone size** par karo (DevTools mein 390px): sidebar drawer ban jaana chahiye, buttons aaram se dab jaane chahiye.
10. **Dark mode** dabao (Settings, Appearance), sab padhne layak rehna chahiye.
11. Logout karke login page par **Forgot password?** dabao, email daalo. Backend wale terminal mein reset link print hoga. Use kholo, naya password do, phir naye password se login karo (link dobara kholne par "invalid or expired" aana chahiye).
12. Kisi purane sawaal par **Edit** (pencil) dabao, text badlo, **Save and send**. Uske baad ke messages hat jaate hain aur naya jawab aata hai. Aakhri jawab par **Regenerate** dabao: sawaal dobara nahi dikhna chahiye.
13. **Knowledge graph** memory wali chat mein fact likho (jaise item 3). Jawab ke neeche **Remembered** chips aate hain. Kisi chip ke **x** se wo yaad hata do, Memory panel se bhi gayab ho jaana chahiye.
14. Naya chat shuru karte waqt message box ke Memory chip se **Hybrid** chuno. Kuch facts likho, phir Memory panel mein teeno tabs (Entities, Graph, Summary) bhare dikhne chahiye, aur kisi tab par "Not used by..." nahi aana chahiye.
15. Settings, **Usage** kholo: "Messages in the last 24 hours" bar, is mahine ka total aur 14 din ka chart dikhna chahiye. Limit test karne ke liye backend ke `.env` mein `DAILY_MESSAGE_LIMIT=2` rakho, server restart karo, 3 messages bhejo: teesra "all 2 messages allowed in 24 hours" ke saath rukna chahiye.
16. Email verification: abhi local mein band hai (console email). Dekhne ke liye `backend/.env` mein `REQUIRE_EMAIL_VERIFICATION=true` rakho, server restart karo, naya account banao: "Confirm your email." screen aayegi aur link backend ke terminal mein print hoga (DEBUG mein). Link kholo: "Email confirmed." aur app khul jaata hai. Test ke baad wapas `auto` kar do.
17. Message box ke paperclip se ek `.txt` ya PDF chuno (ya file drag karo, ya screenshot paste karo). Chip "Uploading..." se size par badalta hai. "is file ke hisaab se ... batao" pucho: jawab file ke andar se aana chahiye. Ek `.docx` chuno: chip laal hoga aur wajah likhi hogi ("not supported").
18. Kisi reply par 👍 dabao, page reload karo (ya doosre browser mein usi account se login karo): thumb waisa hi daba hona chahiye.
19. Chat ke topbar mein **Share** dabao, **Create link**, link copy karo aur private/incognito window mein kholo: chat dikhna chahiye par likhne ki jagah nahi. Wapas **Stop sharing** dabao aur incognito page reload karo: "This link does not work."
20. Chrome mein message box ka mic dabao (browser permission do), kuch bolo: text live aana chahiye. Kisi jawab ke neeche speaker dabao: wo bolke sunayega, dobara dabao to ruk jaayega.
21. Topbar mein Export dabao: neeche 'What the memory learned' mein Memory (JSON), Entities (CSV), Facts (CSV). CSV ko Excel/Sheets mein kholo. Bina memory wali chat mein 'Nothing to export yet' aana chahiye.
22. Chrome mein production build kholo (`npm run build && npm run preview`): address bar mein 'Install' ka icon aana chahiye. Install karke app alag window mein kholo. Internet band karke page reload karo: 'You are offline' screen aani chahiye. (CI: code GitHub par push karne par Actions tab mein 'CI' chalta dikhega.)
23. Login karo, phir browser DevTools > Application > Local Storage mein dekho: koi token nahi dikhna chahiye. Cookies mein `cai_session` HttpOnly tick ke saath dikhegi. Console mein `document.cookie` likho: usme `cai_session` nahi aana chahiye. Log out karo: cookie hat jaani chahiye.
24. Chat mein sirf 'hi' ya 'thanks' bhejo, phir ek lamba sawaal: dono ke jawab ka pehla shabd jaldi aana chahiye (backend log mein 'intent' ka alag call sirf lambe sawaal par dikhega).
    (Asli email bhejne ke liye `backend/.env` mein `EMAIL_BACKEND=resend` ya `smtp` aur uski settings daalo. Naam `backend/.env.example` mein likhe hain. Render par `FRONTEND_URL` mein apni Vercel site ka address dena, warna email ka link localhost par jayega.)

## Aam dikkatein

| Dikkat | Wajah aur hal |
|---|---|
| Backend start hi nahi ho raha | `backend/.env` mein `DATABASE_URL` galat ya Neon so raha hai. Dobara try karo |
| Backend kehta hai "Run: alembic ... upgrade head" | Database purane version par hai. Wahi command chalao |
| Frontend mein "Network error" | Backend chalu nahi hai, ya `CORS_ORIGINS` mein frontend ka address nahi hai |
| Login par "Too many attempts" | 5 galat password ke baad 15 minute ka lock. Server restart karne se khul jaata hai |
| AI jawab nahi de raha | `GEMINI_API_KEY` galat ya quota khatam |
| Browser tests "Executable doesn't exist" | `npx playwright install chromium` chalao |

## Known limitations

- App abhi kahin deploy nahi hai. Docker files Mac par bina Docker ke likhi gayi hain; unka pehla asli test GitHub CI ka **docker** job hai.
- Render ka free plan 15 minute khaali rehne par so jaata hai; agli request mein kareeb ek minute lagta hai.
- Ek hi server ke liye bana hai: rate limits memory mein rehti hain aur restart par reset hoti hain.
- Jawab kitne achhe hain, ye naapa nahi gaya. Tests nakli AI par chalte hain.
- Baaki list: [INTERVIEW.md](INTERVIEW.md), "Honest limitations".

## Production ke liye dhyaan

- Naya code chalane se **pehle** `alembic -c backend/alembic.ini upgrade head` chalao (pehle backup), warna server start nahi hoga.
- `DEBUG=False` rakho. Tab database na mile to app seedha band ho jaati hai (chupchaap SQLite par nahi jaati), aur sign-up par per-address limit lagti hai.
- `CORS_ORIGINS` mein sirf apni site ka address daalo, `*` nahi (login cookie `*` ke saath kaam nahi karti).
- Login ab httpOnly cookie hai. Site aur API alag domain par hon to `COOKIE_SAMESITE=none` (https zaroori); behtar hai ki API ko site ke apne domain ke neeche chalao (jaise Vercel rewrite `/api`), taaki browser cookie na roke. Local mein site `http://localhost:5173` se kholo (`127.0.0.1` se nahi).
- `JWT_SECRET_KEY` zaroor set karo, warna har restart par sabhi log logout ho jaate hain.
