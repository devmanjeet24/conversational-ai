# Interview cheat sheet

For each part: one line to open with, a 30-second answer, and the questions that usually follow. Every answer describes the code as it is.

## The whole project

**One line:** "It is a chat app that remembers: every message goes through six visible steps, and each step reports what it really did."

**30 seconds:** "The backend is FastAPI with PostgreSQL. A message is saved first. Then the server gathers the chat's memory and searches the person's documents. Gemini writes the answer and may ask for a tool. The answer streams to a React page over Server-Sent Events, and at the end the memory is updated. I wrote the pipeline and the tool loop by hand, so I can explain every step."

| They may ask | Short answer |
|---|---|
| Why two model providers? | Gemini writes answers, calls tools and makes embeddings. Groq does small helper jobs where speed matters. Without a Groq key, Gemini does those too. |
| Why no LangGraph or LangChain chains? | The flow is a straight line with one small loop. Plain Python is easier to read, test and debug. I use LangChain only for message types and model wrappers. I would look at LangGraph for branching flows that must pause and resume. |

## Phase 1: Remember

**One line:** "There are five memory strategies, and memory learns facts only from what the person wrote, never from the model's own words."

**30 seconds:** "Buffer keeps recent messages. Summary keeps a running summary. Entity keeps people, projects and dates with their history. Knowledge Graph keeps subject, predicate, object facts. Hybrid uses the last three with one shared budget. Stable facts about the person live in a separate 'About you' memory that every chat can read. If one part fails to update, the screen names that part."

| They may ask | Short answer |
|---|---|
| Why not learn from the model's answers? | A guess would become a saved fact, and the model would later trust it. The summary does cover both sides of the chat. |
| What happens when a message is edited? | Every memory row knows its source message, so memory learned from removed messages is taken back too. |
| Why does the end of a reply wait? | The memory update finishes before the turn is marked done. That is how the Remember step can report the truth. |
| What if the server stops mid-answer? | The message was saved before the model was called, so it is still there. |

## Phase 2: Lookup (RAG)

**One line:** "It finds pieces of your own documents by meaning, and says so when nothing relevant was found."

**30 seconds:** "On upload, the text is cut into pieces of about 500 tokens with an 80-token overlap. The pieces are saved, then turned into 768-number vectors by Gemini and stored with pgvector. A question becomes a vector too. The database returns the closest pieces of that person only. At most four, scoring at least 0.55, go into the prompt as quoted data, and the sources appear under the answer."

| They may ask | Short answer |
|---|---|
| Why overlap? | A sentence cut at a border is still whole in one of the two pieces. |
| Why a threshold? | A nearest-neighbour search always returns something. The threshold turns "least bad" into "nothing relevant". |
| How did you choose 0.55? | From a few small samples. It is a starting point, and I have a read-only script to tune it on real documents. |
| How do you keep users apart? | The owner is a condition inside the SQL query, not a filter afterwards, and tests check it. |
| Why pgvector and not a vector database? | The data is small and already in PostgreSQL: one database, one backup, normal joins. |
| What about prompt injection in a document? | Pieces are quoted and labelled as data, and the markers are stripped from the text. That lowers the risk; no prompt can remove it fully. |

## Phase 3: Reason (tool calling)

**One line:** "The model only asks for a tool; my server decides, checks and runs it."

**30 seconds:** "There are four tools: calculator, date and time, memory search and document search. The model sends a name and arguments. The server validates them, runs the tool with a time limit, and gives back a quoted result. The loop allows three calls and 25 seconds per message, then the model must answer. The page shows 'Using calculator…' live."

| They may ask | Short answer |
|---|---|
| Can the model read another person's data? | No tool takes a user id. The server fills it in, and unknown arguments are refused. |
| Is the calculator safe? | It parses the expression into a syntax tree and allows only numbers and arithmetic, with size limits. It never uses `eval`. |
| Is this an agent? | It is a small, bounded tool loop. It does not plan or run on its own. |

## Phase 4: Stream

**One line:** "Answers stream over Server-Sent Events, because the data flows only one way."

**30 seconds:** "The browser sends one normal POST request and the server keeps the response open, sending small JSON events: stage, metadata, tool, token, done. The Stop button closes the request, and the server keeps the part that was already written."

| They may ask | Short answer |
|---|---|
| Why not WebSocket? | It is for two-way traffic. Here it would add connection handling and give nothing back. |
| Why not the browser's `EventSource`? | It can only send GET requests. I read the POST response as a stream instead. |
| What if the model fails? | Before the first word there is one retry. After that the person sees a plain error, and the real one goes only to the log. |

## Phase 5: Honesty and quality

**One line:** "I checked every claim against the code, and turned the gaps into fixes, tests or written limitations."

**30 seconds:** "I removed unused dependencies and wrong wording, fixed the health check and a double-counted token audit, and split the tests into unit, integration and browser runs on throw-away databases. I replaced ALTER statements at startup with Alembic. Before marking the live database as migrated, I compared it with the baseline and found three missing foreign keys and one index that should have been unique. A second migration repaired them without losing a row."

| They may ask | Short answer |
|---|---|
| Tell me about a bug you are proud of finding. | With more than 200 chats the sidebar was empty, but only on a fast server. Our slow database had hidden it. The list counted its own spacers as the height of a label. |
| How do you handle flaky tests? | I measure the cause before changing anything. One was a shortcut pressed before the page was listening: 27 of 90 runs, the same 27 that failed. |
| How does the server treat an old schema? | On PostgreSQL it refuses to start and names the command to run. It never changes the schema itself. |
| Can you roll back a migration? | The repair can be undone without losing rows. Going below the baseline is refused while there is data. |

## Five hardest questions

1. **Will it work for 10,000 users?** "Not as it is. Database calls are synchronous inside async handlers, rate limits live in one server's memory, and documents are indexed inside the web process. I know the fixes and their order."
2. **How good are the answers?** "I have not measured that. My tests prove the code around the model. Next I would build a small set of questions with known answers and score retrieval first."
3. **What did you write yourself, and what does a library do?** "The pipeline, memory strategies, chunking, retrieval rules and tool loop are written for this project. The models, the vector index and the web framework are not."
4. **Is the 4,000-token budget strict?** "No. History is trimmed to 1,500 tokens where possible and Hybrid memory to its share. Other blocks are counted but not cut, and document pieces have a separate limit."
5. **What is the weakest part?** "Entity and graph memory are searched by matching words, not meaning. I already have embeddings for documents, so using them there is the natural next step."

## Honest limitations

**Memory and model**
- The Send button waits until the memory update has finished.
- After five messages, Summary memory summarises the whole chat again on every turn.
- Entity and graph memory match words, not meaning.
- "About you" keeps one value for each kind of fact, so two dogs share one place.
- Persona temperature has no effect with the current Gemini model.
- Not every part of the prompt is cut to its token budget.

**Documents**
- The 0.55 threshold has not been measured on real documents. Hinglish questions score lower against English text.
- Scanned PDFs and images are not read, and tables may lose their layout.
- The original file is not kept.
- Four pieces may not be enough for a broad question.
- Indexing runs in the web process, so a restart interrupts it. Retry works if the text was already saved.

**Server**
- Synchronous database calls can block other requests.
- Rate limits reset on restart and do not work across several servers. Parallel requests can slip slightly past the daily limit.
- Attachments are stored in the database.
- `requirements.txt` has minimum versions. The Docker image and CI use the exact ones in `requirements.lock`.
- Not deployed yet. The Docker setup has not run on a real Docker until the CI "docker" job is green.

**Tests**
- Answer quality, heavy load, the Google sign-in window and real email delivery are not tested.
- The PostgreSQL search query is tested by hand, not in CI. The browser tests run in CI only for `main`, and do not block yet.

## What I would fix first

1. **Move slow work out of the web process.** A job queue for document indexing, and database calls that do not block the event loop.
2. **Share the rate limits.** Keep them in Redis or PostgreSQL, and make the daily limit atomic.
3. **Measure quality and lock versions.** A small evaluation set for retrieval, exact dependency versions, and PostgreSQL tests in CI.
