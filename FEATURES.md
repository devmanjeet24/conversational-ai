# FEATURES.md: features ka record

Ye file batati hai ki app mein kaun kaun se features bane aur wo kaise kaam karte hain. Neeche ke saare features (F1 se F15) Done hain.
Har feature ka text us waqt ka hai jab wo bana tha. Tests ki aaj ki jaankari `TESTING.md` mein hai.
Naya feature isi tareeke se judega.
Koi bhi feature tab hi banega jab Manjeet "haan" bole.

## Kaam karne ka tareeka (har feature ke liye same)

1. **Samjhao:** feature kya hai, kaise kaam karega, kyu zaroori hai. Manjeet ko simple bhasha mein bataya jaata hai.
2. **Permission:** Manjeet "haan" ya "nahi" bolte hain. "Nahi" ka matlab feature skip, aur wo yahin "Skipped" mark ho jaata hai.
3. **Plan:** kaun si files badlengi, kya naya banega, kya test hoga.
4. **Banao.**
5. **Test karo:** automatic tests (backend aur frontend) aur browser mein dekhna.
6. **Commit karo** (ek feature = ek commit, bina Claude signature ke).
7. Phir agla feature.

## Status ka matlab

| Status | Matlab |
|---|---|
| Waiting | Abhi Manjeet se poochna baaki hai |
| Approved | Manjeet ne "haan" bola, kaam shuru hone wala hai |
| In progress | Kaam chal raha hai |
| Done | Bana, test hua, commit hua |
| Skipped | Manjeet ne "nahi" bola |

## Project kya hai (chhota sa)

Ye ek **ChatGPT jaisi chat app** hai, par ek khaas baat ke saath: **AI ko yaad rehta hai**.
Aap AI se baat karte ho, aur wo paanch alag tareeke se yaad rakh sakta hai:

| Memory type | Kaise yaad rakhta hai |
|---|---|
| Buffer | Haal ke messages jaise ke taise yaad rakhta hai |
| Summary | Puraane messages ka chhota summary banata rehta hai |
| Entity | Logon, projects, dates jaise "facts" ki list banata hai |
| Knowledge graph | Facts ko jodta hai ("Alice -> manages -> Project Falcon") aur graph mein dikhata hai |
| Hybrid | Summary, Entity aur Knowledge graph teeno ek saath |

Piche do AI kaam karte hain: **Gemini** jawab likhta hai, aur **Groq** peeche memory nikalne aur summary banane ka kaam karta hai.
Technology: React (frontend), FastAPI (backend), PostgreSQL on Neon (database).

---

## Features

### F1. Chats ke asli links (URLs)
**Status: Done**

- **Kya hai:** Abhi app mein sirf ek hi address hai (`/`). Har chat ka apna address hoga, jaise `/c/abc123`, aur Settings ka `/settings`.
- **Kyu zaroori:** Abhi page reload karte hi khuli hui chat gayab ho jaati hai. Back button kaam nahi karta, aur chat ka link kisi ko bhej nahi sakte. Ye sabse basic cheez hai jo har chat app mein hoti hai.
- **Kaise kaam karega:** Chat kholte hi address badal jaayega. Reload karne par wahi chat khulegi. Back/forward buttons chats ke beech chalenge. Galat chat id par "not found" dikhega.
- **Risk:** Kam. Frontend ka routing badalta hai, backend nahi.
- **Ab kaise kaam karta hai:** `/` welcome screen, `/c/<id>` chat, `/settings` Settings. Reload par wahi screen khulti hai, back/forward chalte hain, aur galat ya doosre ke chat ka link "Chat not found" dikhakar `/` par le jaata hai. Logged-out user chat link kholta hai to login aata hai aur login ke baad wahi chat khulti hai.
- **Test:** `frontend/e2e/routing.spec.js` (11 browser tests) aur `frontend/src/route.test.js` (5 unit tests).

### F2. Messages ke andar search
**Status: Done**

- **Kya hai:** Abhi search sirf chat ke *titles* mein hota hai. Isme aap likhe hue *messages ke andar* bhi dhoondh paoge.
- **Kyu zaroori:** "Wo recipe kis chat mein thi?" jaisi cheez ke liye chat ka title kaafi nahi hota.
- **Kaise kaam karega:** Search box (Ctrl+K) mein likho, to matching messages ka snippet dikhega, aur click karte hi us chat mein wahi message khulega.
- **Kaise test karein:**
  1. Kisi chat mein koi khaas shabd likho (jaise "falcon"), jawab aane do.
  2. `Ctrl+K` (Mac par `Cmd+K`) dabao aur wahi shabd type karo.
  3. "Messages" section mein snippet dikhega, matching shabd highlighted, aur dayein side chat ka naam.
  4. Enter ya click karo: chat khulega, message beech mein scroll hoga aur thodi der halka highlight rahega.
- **Dhyan dene wali baatein:** Sirf aapke apne chats mein search hota hai. Kam se kam 2 akshar chahiye. Ek query mein saare shabd message mein hone chahiye (koi bhi order). `%` aur `_` jaise symbols normal text ki tarah dhundhe jaate hain. Max 20 results (palette mein 8). Bahut zyada messages (lakhon) hone par baad mein trigram index chahiye ho sakta hai.

### F3. Password reset ("Forgot password?")
**Status: Done** (local dev mein link server console mein print hota hai; asli email Resend/SMTP se jaata hai, dekho `backend/.env.example`)

- **Kya hai:** "Password bhool gaye?" ka link, email par reset link, aur sign-up par email confirm karna.
- **Kyu zaroori:** Abhi password bhool gaye to account wapas nahi aa sakta.
- **Kaise kaam karega:** Backend ek time-limited token banayega aur email bhejega.
- **Aapse poochna padega:** Email bhejne ke liye ek email service chahiye (jaise Resend ya Gmail SMTP). Iske bina ye feature nahi ban sakta.
- **Kaise test karein:**
  1. Login page par password ke neeche **Forgot password?** par click karo, email daalo.
  2. Jis terminal mein backend chal raha hai wahan `[email not sent: EMAIL_BACKEND=console]` ke neeche link milega. Use browser mein kholo.
  3. Naya password do (2 baar), **Change password** dabao, phir **Log in**.
  4. Wahi link dobara khologe to "invalid or expired" aayega (link sirf ek baar chalta hai, 30 minute mein expire).
- **Suraksha ke faisle:** Jawab same rehta hai chahe email registered ho ya nahi (koi pata nahi laga sakta kaun registered hai). DB mein token ka sirf hash rehta hai. Naya link maangne par purana cancel. Reset ke baad purane saare login sessions sign-out. Forgot par 5 request/ghanta/address, galat token par 10 / 15 min. Production (DEBUG=False) mein link console mein print nahi hota.
- **Abhi nahi hai:** Asli email bhejna. `backend/app/core/mailer.py` mein SMTP/Resend jodna hoga (tab ye feature asli users ke liye kaam karega).

### F3b. Email verification (sign-up par email confirm)
**Status: Done**

- **Kya hai:** Sign-up ke baad email par confirm link jaata hai. Jab tak link nahi khulta, app band rehta hai aur "Confirm your email." screen dikhti hai (I have confirmed it, Send the email again (30 second ke gap se), Log out). Link doosre device par khulne par bhi chalta hai. Tab par wapas aate hi app khud khul jaata hai.
- **Kab lagta hai:** `REQUIRE_EMAIL_VERIFICATION=auto` (default): sirf tab jab asli email set ho (`EMAIL_BACKEND=resend` ya `smtp`, poori tarah configured). Local dev (console) mein nahi lagta, taaki aap lock na ho jaao. `true` / `false` se zabardasti on/off.
- **Purane accounts:** Column jodte waqt sab purane users automatically verified mark ho gaye (aapka real account bhi), koi lock nahi hua. Google sign-in aur password reset bhi email ko proven maante hain.
- **Suraksha:** Link 24 ghante chalta hai (`VERIFY_TOKEN_HOURS`), ek baar, naya link maangne par purana cancel. DB mein sirf token ka hash. Resend 5/ghanta/account, galat token 10 / 15 min / address. Link ek jaisa jawab deta hai (doosri baar "already confirmed").
- **Dhyaan:** Agar `REQUIRE_EMAIL_VERIFICATION=true` kar do par email deliver nahi hota, to naye users atak jaayenge. Server start par is baare mein warning aati hai.

### F4. Bheja hua message edit karna aur regenerate (simple version)
**Status: Done** (purane versions "1/2, 2/2" wala poora tree nahi banaya, wo Skipped hai)

- **Kya hai:** Apne bheje hue message par Edit dabao, wahi text badlo aur "Save and send" karo. Us message ke baad ki baatein hat jaati hain aur naye sawaal ka jawab aata hai. Regenerate ab sawaal ko dobara jod'ta nahi, purane jawab ki jagah naya jawab rakhta hai.
- **Kyu zaroori:** Typo ya sawaal badalne par poori chat dobara nahi karni padti, aur Regenerate se chat mein sawaal 2 baar nahi dikhta.
- **Memory ka kya hota hai (important):** Jo messages hatte hain unse memory ne jo seekha tha wo wapas liya jaata hai.
  - Knowledge graph: unhi messages se bane triples delete.
  - Entities: har entity us version par wapas jaati hai jo bache hue messages se bana tha. Sirf hatay gaye messages se bani entity delete.
  - Summary: agar summary hatay gaye messages ko cover karti thi to delete (agli baar normal rule se phir ban jaati hai). Purani summary (cut se pehle ki) rehti hai.
  - Limit: jab memory type badla tha tab bani "pre-switch summary" aur entity ke *global* (cross-chat) copies ko ye nahi chhoota.
- **Kaise test karein:**
  1. Kisi chat mein 2-3 sawaal-jawab karo.
  2. Beech ke sawaal ke upar mouse le jao, pencil (Edit) dabao. Text ek box ban jaata hai, Ctrl/Cmd+Enter se bhejo, Esc se cancel.
  3. Us sawaal ke baad ke sab messages hat jaate hain aur naya jawab aata hai.
  4. Aakhri jawab ke neeche Regenerate (ghoomta teer) dabao: sawaal dobara nahi dikhta, sirf jawab badalta hai.
  5. Knowledge graph memory mein ye try karo to Memory panel mein hataye gaye messages ke triples bhi gayab ho jaate hain.
- **Backend:** `DELETE /api/conversations/{id}/messages/from/{message_id}` (sirf apni chat par chalta hai).

### F5. "AI ne kya yaad rakha" har jawab ke saath
**Status: Done** (sirf dekhna aur hatana. Fact ka text edit karna nahi banaya: Memory panel bhi abhi sirf dekhne ke liye hai)

- **Kya hai:** Har jawab ke neeche chhoti chips: `Remembered  Alice leads Falcon x   Acme Corp x`. Ye wo cheezein hain jo memory ne *us se pehle wale aapke message* se seekhi.
- **Kyu zaroori:** Memory is project ka sabse khaas hissa hai, par pehle user ko pata hi nahi chalta tha ki AI ne kya yaad rakha. Ab galat yaad hua ho to turant x se hata sakte ho.
- **Kaise kaam karta hai:** Memory ki har cheez (graph fact, entity version) ko pata hai ki wo kis message se bani. Backend `GET /api/conversations/{id}/memory/learned` se ye list deta hai, isliye reload ke baad bhi chips wapas dikhte hain.
- **Kya dikhta hai:** Knowledge graph chat mein facts ("Alice works at Acme"). Entity chat mein naye entities ("Alice") aur updates ("Alice updated"). Buffer / Summary chat mein kuch nahi nikalta, isliye chips nahi aate. 6 se zyada ho to "+N more".
- **x ke rules:** Fact hamesha hat sakta hai. Naya entity hat sakta hai (poora entity delete hota hai). Ek "updated" tabhi hat sakta hai jab uske upar aur update na ho (tab entity pichle version par wapas jaati hai). Warna x nahi dikhta, kyunki baad ke versions usi par bane hote hain.
- **Kaise test karein:**
  1. Naya chat banao, memory type **Knowledge graph** ya **Entity** chuno.
  2. Likho: *"My manager Alice Johnson leads Project Falcon at Acme Corp."*
  3. Jawab ke neeche **Remembered** chips aate hain. Reload karo, wahi chips wapas aate hain.
  4. Kisi chip ke x par click karo: chip hat jaata hai, "Forgotten" toast aata hai, aur Memory panel (right side) se bhi wo cheez gayab ho jaati hai.
- **Abhi nahi hai:** "Is jawab mein memory ka kaunsa hissa *use hua*" (alag, bada kaam). Chip ka text edit karna.

### F6. Asli "Hybrid" memory
**Status: Done**

- **Kya hai:** Naya memory type **Hybrid**: Summary + Entity + Knowledge graph teeno ek hi chat mein saath chalte hain. Welcome screen par paanchva card, top bar ke memory picker aur Ctrl+K mein bhi milta hai. Persona ka default memory bhi Hybrid ho sakta hai.
- **Kyu zaroori:** Pehle config mein "hybrid" likha tha par bana nahi tha (bug-fix mein hataya tha). Ab lambi chat mein "pehle kya hua" (summary), "kaun kaun hai" (entity) aur "kaun kisse juda hai" (graph) teeno AI ko milte hain.
- **Kaise kaam karta hai:**
  - **Padhna:** Teeno apna block likhte hain. Memory budget (1000 token) mein 30% summary, 35% entity, 35% graph. Jis block ko kam chahiye wo bacha hua hissa dusron ko de deta hai. Phir bhi lamba ho to summary ke sabse purane vakya aur list ki aakhri lines hat jaati hain. Total budget kabhi cross nahi hota.
  - **Likhna:** Ek hi extraction call entity aur graph dono ke liye kaafi hai, isliye Hybrid mein har message par Entity ya Graph jitni hi Groq calls lagti hain. Summary apne normal niyam se (har 5 messages) ban'ti hai.
  - **Failure:** Ek hissa fail ho to baaki chalte hain. Agar facts (entity aur graph dono) store hi na ho paaye to jawab ke baad "memory update nahi hua" ka message aata hai, jaise baaki types mein.
  - F5 ke "Remembered" chips Hybrid chat mein entity aur facts dono dikhate hain.
- **Kaise test karein:**
  1. Naya chat shuru karte waqt **Hybrid** card chuno, ya chat ke top bar se memory type Hybrid karo (sirf naye messages par lagta hai).
  2. 3-4 message likho (jaise item 3 README mein), kam se kam 3 turn.
  3. Memory panel mein Entities, Graph aur Summary teeno bhare hone chahiye (Summary 5 messages ke baad).
  4. Poochho: *"Who leads Project Falcon and what stack does it use?"* Jawab memory ke facts par based hona chahiye.
- **Purani chats:** Kuch nahi badalta. Hybrid sirf naye chat par ya memory switch karne par lagta hai.

### F7. Usage aur kharche ka view, aur limits
**Status: Done**

- **Kya hai:** Settings mein naya **Usage** section: pichhle 24 ghante ke messages ("170 of 200" bar ke saath), is mahine ke messages, tokens aur andaazan kharcha, aur pichhle 14 din ka bar chart. Har account ki roz ki message limit (default 200, `.env` mein `DAILY_MESSAGE_LIMIT`, 0 = koi limit nahi). 80% par ek baar notice, limit poori hone par saaf message ("next one is free in about 3 hours") aur 429.
- **Kyu zaroori:** Gemini aur Groq ki keys aapki hain. Koi bhi user bahut zyada use kare to bill aapko aayega.
- **Kaise kaam karta hai:** Har AI call (chat, memory extraction, summary, intent) ke tokens `usage_events` table mein likhe jaate hain. Provider ne jo count bataya wahi liya jaata hai, na bataye to app khud ginti hai aur "estimate" maani jaati hai. Limit "pichhle 24 ghante" wali hai (raat 12 baje reset nahi), account ki hai (IP ki nahi), aur chat delete karne se wapas nahi milti. Fail hui ya bina jawab wali turn gini nahi jaati.
- **Kharche ka hisaab:** Prices `.env` mein (`GEMINI_PRICE_INPUT_PER_M` etc., dollar per 10 lakh tokens). Ye andaza hai, asli bill provider ke dashboard par.

### F8. File aur image upload
**Status: Done**

- **Kya hai:** Message box mein paperclip se (ya drag-drop, ya image paste karke) ek message ke saath 3 tak file daal sakte ho. Text/code/CSV/JSON/PDF ka text AI padhta hai, images Gemini dekhta hai. File message ke upar chip/thumbnail ki tarah dikhti hai.
- **Limits:** 5 MB har file (`MAX_ATTACHMENT_MB`), 3 files per message. File ka AI ko sirf pehle 8,000 tokens (`ATTACHMENT_MAX_TOKENS`) milte hain, lambi file par chip likhta hai "only the first part is read". Memory (entities/facts) file ke sirf pehle 1,200 tokens se seekhti hai.
- **Kaun si file chalti hai:** Type bytes se pehchana jaata hai, naam ya browser ke daave se nahi. PNG/JPEG/GIF/WebP, PDF (jisme selectable text ho), aur koi bhi saaf UTF-8 text. Word/Excel/zip, scanned PDF, password wali PDF, bina text wali file saaf wajah ke saath mana ho jaati hai.
- **Suraksha:** File ka text "data" ki tarah quote hota hai aur AI ko bola jaata hai ki andar likhe instructions follow na kare (asli Gemini par check kiya: "ignore previous instructions" wali file sirf summarise hui). File apna quote band nahi kar sakti. Sirf owner dekh sakta hai (doosre ko 404). Upload ke bina bheji file 1 ghante mein hat jaati hai, ek waqt par max 10 waiting.
- **Kaise rakhi jaati hai:** Text/PDF ka sirf nikala hua text database mein rehta hai; image ke bytes rehte hain (taaki dobara dikh sake). Chat, message ya account delete karne par files bhi delete.
- **Edit/Regenerate:** Replace hone wale sawaal ki files wapas "waiting" ho jaati hain aur naye sawaal ke saath phir jaati hain.
- **Jo nahi hai:** File AI ko sirf usi turn mein poori milti hai jab attach hui. Agle turns mein AI ko bas yaad rehta hai "[Attached earlier: naam]" aur jo memory ne seekha. Scanned PDF ka OCR nahi hai. Word/Excel abhi nahi.

### F9. Thumbs up/down server par save karna
**Status: Done**

- **Kya hai:** 👍/👎 ab database mein save hota hai (`messages.feedback`), to har device par dikhta hai aur browser data saaf karne par nahi jaata. Dobara dabane par wapas hat jaata hai. Sirf replies ko rate kiya ja sakta hai; export mein bhi thumb aata hai.
- **Purane votes:** Jo vote pehle browser mein (localStorage) the, wo reply pehli baar dikhte hi server par chale jaate hain (agar server par pehle se vote na ho), aur browser wali copy hat jaati hai.
- **Bharosa:** Tez-tez click karne par requests ek ke baad ek jaati hain (order nahi bigadta). Server na le paye to thumb wapas palat jaata hai aur "Could not save your rating" dikhta hai. Reply abhi save ho rahi ho to thumb thodi der inactive rehta hai.
- **Abhi nahi hai:** Aap (owner) ke liye ek alag "sab thumbs ka report" page nahi bana. Data ab database mein hai, to baad mein ban sakta hai.

### F10. Chat ka read-only share link
**Status: Done**

- **Kya hai:** Chat ke topbar mein **Share** dabao, **Create link**, aur ek link (`/s/<lamba random token>`) milta hai. Jiske paas link hai wo bina login ke chat padh sakta hai, likh nahi sakta. **Stop sharing** se link turant band ho jaata hai (naya link banega to alag token, purana kabhi wapas nahi chalta).
- **Kya dikhta hai:** Sirf sawaal aur jawab (jawab formatted), chat ka title, persona ka naam, files ke sirf naam. **Nahi dikhta:** memory (entities/graph/summary), file ke andar ka text, images, thumbs, tokens, aapka naam/email. Naye messages usi link par dikhte rehte hain.
- **Suraksha:** Token 192 random bit (guess nahi ho sakta), galat link par 30 koshish / 15 min / address ke baad rok (429). Galat aur band link ka jawab bilkul ek jaisa (404). Page par `noindex` aur `no-referrer` (token search engine ya Referer mein na jaye), server `Cache-Control: no-store`. Chat delete karne par link bhi khatam. Link sirf owner dekh/badal sakta hai.
- **Dhyaan:** Link password jaisa hai. Jiske paas hai wo padh sakta hai, aur jab tak aap band na karo chalta rahega.

### F11. Voice input aur jawab sunna
**Status: Done**

- **Kya hai:** Message box mein mic button: dabao, bolo, text live box mein aata hai (jo pehle se likha tha uske baad). Dobara dabao to ruk jaata hai aur text rehta hai. Har jawab ke neeche speaker button **Read aloud**: jawab bolke sunata hai, code ki jagah "Code block" bolta hai, dobara dabane par ruk jaata hai. Ek waqt par ek hi jawab bolta hai.
- **Kaise:** Browser ke apne speech tools (Web Speech API), hamare server ka koi kharcha ya audio upload nahi. Jahan browser support nahi karta wahan button dikhta hi nahi (Chrome/Edge/Safari mein chalta hai, Firefox mein bolke likhna nahi).
- **Chhoti baatein:** Hindi (Devanagari) jawab Hindi voice se padhe jaate hain, baaki browser ki language se. Lambe jawab tukdon mein bole jaate hain (Chrome lambi awaaz beech mein rok deta hai). Bolte waqt type karo ya Enter dabao to mic band ho jaata hai aur baaki sunaai deta shabd box mein nahi girta. Mic blocked ho to saaf likha aata hai kya karna hai.
- **Privacy:** Chrome bolke likhne ke liye aapki awaaz Google ke server par bhejta hai (browser karta hai, hamara app nahi). Sunte waqt ye line box ke upar dikhti hai. Read aloud poori tarah computer par hota hai.
- **Limit:** Boli hui bhasha browser ki language hai (`navigator.language`); alag bhasha chunne ka setting abhi nahi hai.

### F12. Memory aur graph ka export
**Status: Done**

- **Kya hai:** Topbar ke Export menu mein ek naya hissa "What the memory learned": **Memory (JSON)** (summary + entities unke versions ke saath + facts), **Entities (CSV)** aur **Facts (CSV)** (Excel/Sheets mein khulte hain). Naya server route `GET /api/conversations/{id}/memory/export` (sirf us chat ki memory, dusre ka nahi).
- **Safety:** CSV mein jo cell `=`, `+`, `-`, `@` se shuru ho use aage `'` laga dete hain, taaki Excel use formula ki tarah chala na de (AI ne baatcheet se jo likha wo kuch bhi ho sakta hai). Hindi naam sahi dikhein isliye file UTF-8 BOM ke saath.
- **Khaali memory:** Agar chat ki memory mein kuch nahi hai to khaali file nahi banti, "Nothing to export yet" toast aata hai.

### F13. Backend ke liye automatic checks (CI) aur PWA
**Status: Done**

- **CI:** `.github/workflows/ci.yml`. GitHub par har push aur pull request par: backend (pytest, fake AI, migrations asli PostgreSQL par, koi secret ya kharcha nahi), frontend (vitest + production build), Docker check aur vulnerability report. Saaf (fresh) environment mein pehle se check kiya hai: wahi tests pass hote hain. Browser (e2e) tests `main` ke pull request par ya haath se chalte hain (nakli AI, `scripts/test.sh e2e`). Deploy: `DEPLOY.md`.
- **PWA (install):** Manifest mein id, language, categories aur **maskable icon** (`icon-maskable-512.png`, Android ke gol/rounded icon mein logo kat'ta nahi) joda. Chrome/Edge/Android mein ab "Install app" aata hai, app alag window mein khulti hai.
- **Service worker (`public/sw.js`):** Bahut chhota. Sirf ek kaam: internet na ho to page ki jagah "You are offline" screen (`offline.html`) dikhana. Wo **kuch aur cache nahi karta** (na chats, na API jawab, na app ki files), isliye purana ya kisi aur ka data kabhi nahi dikh sakta aur nayi version deploy hote hi mil jaati hai. Sirf production build mein register hota hai.
- **Tests:** `e2e/pwa.spec.js` (3): manifest aur har icon maujood, worker sirf offline page cache karta hai, internet band karne par offline screen. Baaki e2e tests mein service worker band rakha gaya hai (`serviceWorkers: "block"`).
- **Dhyaan:** CI har push par apne aap chalta hai.

### F14. Login token ko zyada surakshit jagah rakhna
**Status: Done**

- **Kya hai:** Login ab server ki set ki hui **httpOnly cookie** (`cai_session`) mein hai. Page ka JavaScript use padh nahi sakta, to koi XSS bug mile tab bhi token chori nahi hoga. Page sirf ek bekaar sa hint (`cai_session=1`) rakhta hai ki "login hua tha". Browser mein `localStorage` mein ab koi token nahi.
- **Purane log:** Jinke browser mein purana `cai_token` pada hai, unka token ek baar `POST /api/auth/session` se cookie mein badal jaata hai aur localStorage se hat jaata hai. Dobara login nahi karna. Expired token ho to bas logout.
- **CSRF se bachaav:** Sirf cookie se kuch badalne (POST/PATCH/PUT/DELETE) ke liye header `X-Requested-With: cai` zaroori hai (doosri website ka form ya link wo header nahi laga sakta). Header wale Bearer token ko ye zaroori nahi, to API clients aur backend tests waise hi chalte hain.
- **Naye routes:** `POST /api/auth/session`, `POST /api/auth/logout` (cookie saaf karta hai). Account delete par bhi cookie saaf.
- **Config:** `COOKIE_SAMESITE` (lax default, alag domain par none + https) aur `COOKIE_SECURE` (auto). CORS ab credentials allow karta hai, par sirf naam wale origins ke liye, `*` ke liye nahi.
- **Dhyaan:** Local mein site `http://localhost:5173` se kholo, `127.0.0.1` se nahi (alag site maana jaata hai, cookie nahi jaati). Production mein site aur API ek hi domain par rakhna sabse safe hai (README).
- **Tests:** `backend/tests/test_cookie_auth.py` (14) aur `e2e/cookie.spec.js` (5).

### F15. Pehla jawab tez karna
**Status: Done**

- **Naapa (asli Groq/Gemini):** "ye kis type ka message hai" wala call ~0.4 s leta tha (Gemini ka pehla token ~0.5 s mein aata hai), aur Groq atak jaaye to pura jawab **25 second** ruk sakta tha.
- **Ab:** (1) Sirf chhota greeting/thanks/ok/"kaise ho bhai"/"नमस्ते" jaisa message (max 6 shabd, sab chit-chat ke) bina kisi AI call ke seedha `small_talk` maana jaata hai. (2) Baaki messages par helper model ko sirf `INTENT_TIMEOUT_SECONDS` (default 2 s) milte hain, warna saade rules lag jaate hain. (3) Rules mein bug theek kiya: pehle "this" mein "hi" aur "whole" mein "who" mil jaata tha, ab poore shabd dekhte hain.
- **Kya nahi badla:** Intent sirf jawab ke tone ka ishara hai (response directive). Misaal ke liye "hi, what is my deadline?" chit-chat nahi maana jaata, wo helper model ke paas jaata hai.
- **Tests:** `backend/tests/test_intent.py` (38): chit-chat par helper call nahi hota, slow helper par deadline ke baad rules, galat jawab par rules, end-to-end stream.

---

## Ho chuka (bug fixes, features nahi)

Ye pehle ho chuke hain aur sab ka test aur commit hai: chat list ki speed, khaali aur bade messages, 500 errors, memory type validation, login rate limit, CORS, error leak, SQLite fallback, graph ordering, account delete ki speed, `/styleguide` production se hataya, mobile touch size (44px), table aur tabs ka scroll hint, e2e tests ka cleanup.
